#!/usr/bin/env python3
"""Draws the network this computer is on in NetViz (the "My network" page).

Only scan a network you own or may look at.

It reads and asks, it changes nothing: ping, the computer's own address table, mDNS, SSDP, NetBIOS, reverse DNS
and the web page of each device. The result goes to the NetViz tab you copied the command from, locked with a code
that only that tab knows, so the server passing it on cannot read it. If that tab is closed, a new one opens with
the result in the part of the address after "#", which a browser never sends to a server.

A scan alone cannot know which access point or socket a device hangs on. The device in the middle knows, so this
asks for its password here. The password goes only to that device and is not saved. It can read:
  * Netgear, Orbi            * FRITZ!Box with its repeaters and powerline
  * ASUS AiMesh, ZenWiFi     * TP-Link Deco, Omada   * Linksys Velop
  * OpenWrt                  * MikroTik              * Keenetic
  * Huawei                   * Xiaomi                * Synology
  * Ruckus Unleashed         * devolo powerline      * UniFi (access points, PoE switches, gateways)
  * Managed switches of any maker, with SNMP:  --snmp COMMUNITY

eero boxes tell nothing at home, only eero's servers know. If you have eero, this asks first, signs in there with a
code eero sends you, reads your network once and signs out. Press Enter and nothing is sent to eero.
"""
import argparse
import base64
import concurrent.futures as futures
import csv
import functools
import getpass
import gzip
import hashlib
import hmac
import html
import ipaddress
import json
import os
import platform
import re
import secrets
import socket
import ssl
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import xml.etree.ElementTree as ET

SITE = "https://netviz.woofi-developments.at/my-network"
WINDOWS = platform.system() == "Windows"
MAC_OS = platform.system() == "Darwin"
MAX_SUBNETS = 8
MAX_DEVICES = 500
NOTES = []


def note(text):
    if text not in NOTES:
        NOTES.append(text)


def run(*command, timeout=20):
    try:
        return subprocess.run(command, capture_output=True, text=True, errors="replace", timeout=timeout).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ""


def norm_mac(mac):
    parts = re.split("[:-]", mac or "")
    if len(parts) != 6:
        return None
    mac = ":".join(p.zfill(2) for p in parts).lower()
    return None if mac in ("00:00:00:00:00:00", "ff:ff:ff:ff:ff:ff") or mac.startswith("01:00:5e") else mac


def private(ip):
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return address.version == 4 and address.is_private and not address.is_loopback and not address.is_link_local


# ---------------------------------------------------------------- this computer

def gateway_and_interface():
    if WINDOWS:
        found = re.search(r"^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+([\d.]+)", run("route", "print", "-4"), re.M)
        return (found.group(1) if found else None), None
    if MAC_OS:
        out = run("route", "-n", "get", "default")
        gateway = re.search(r"gateway:\s*([\d.]+)", out)
        interface = re.search(r"interface:\s*(\S+)", out)
    else:
        out = run("ip", "-4", "route", "show", "default")
        gateway = re.search(r"via\s+([\d.]+)", out)
        interface = re.search(r"dev\s+(\S+)", out)
    return (gateway.group(1) if gateway else None), (interface.group(1) if interface else None)


def own_address(towards):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect((towards, 9))  # no packet is sent: this only picks the adapter
        return s.getsockname()[0]


def own_link(interface):
    if not WINDOWS and not MAC_OS and interface:
        return "wifi" if os.path.isdir(f"/sys/class/net/{interface}/wireless") else "wired"
    return None


def own_mac(interface):
    if MAC_OS and interface:
        found = re.search(r"ether ([0-9a-f:]{17})", run("ifconfig", interface))
        return norm_mac(found.group(1)) if found else None
    if not WINDOWS and interface and os.path.exists(f"/sys/class/net/{interface}/address"):
        with open(f"/sys/class/net/{interface}/address") as f:
            return norm_mac(f.read().strip())
    return None


def own_access_point(interface, me):
    """(on Wi-Fi, hardware address of the radio, band). No password needed: it is our own connection."""
    address = r"([0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5})"
    if WINDOWS:
        out = run("netsh", "wlan", "show", "interfaces")
        found, name = re.search(r"BSSID\s*:\s*" + address, out), re.search(r"^\s*Name\s*:\s*(.+?)\s*$", out, re.M)
        # A PC can be on a cable and on Wi-Fi at once. Only the adapter with our address counts.
        if not found or not name or me not in run("netsh", "interface", "ip", "show", "addresses", name.group(1)):
            return False, None, None
        return True, norm_mac(found.group(1)), bands(out)
    if MAC_OS or not interface or own_link(interface) != "wifi":
        return False, None, None  # macOS hides it from programs
    out = run("iw", "dev", interface, "link")
    found, frequency = re.search("Connected to " + address, out), re.search(r"freq: (\d+)", out)
    if not found:
        for line in run("nmcli", "-t", "-f", "IN-USE,BSSID,FREQ", "device", "wifi", "list", "ifname", interface, "--rescan", "no").splitlines():
            if line.startswith("*:"):
                line = line.replace("\\:", ":")
                found, frequency = re.search(address, line), re.search(r"(\d{4}) MHz", line)
    if not found:
        found = re.search(address, run("iwgetid", interface, "-a", "-r"))
    size = int(frequency.group(1)) if frequency else 0
    band = "2.4GHz" if 2000 < size < 3000 else "5GHz" if 4900 < size < 5925 else "6GHz" if size >= 5925 else None
    return True, norm_mac(found.group(1)) if found else None, band


def ping(ip, ttl=None):
    if WINDOWS:
        command = ["ping", "-n", "1", "-w", "700"] + (["-i", str(ttl)] if ttl else [])
    elif MAC_OS:
        command = ["ping", "-c", "1", "-t", "1"] + (["-m", str(ttl)] if ttl else [])
    else:
        command = ["ping", "-c", "1", "-W", "1"] + (["-t", str(ttl)] if ttl else [])
    return run(*command, ip, timeout=5)


def neighbours():
    """ip -> mac, from the computer's own address table."""
    out = run("arp", "-a") if WINDOWS else run("arp", "-an") if MAC_OS else run("ip", "-4", "neigh")
    table = {}
    for line in out.splitlines():
        ip = re.search(r"(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])", line)
        mac = re.search(r"(?<![0-9A-Fa-f:-])((?:[0-9A-Fa-f]{1,2}[:-]){5}[0-9A-Fa-f]{1,2})", line)
        if ip and mac and norm_mac(mac.group(1)) and private(ip.group(1)):
            table[ip.group(1)] = norm_mac(mac.group(1))
    return table


def upstream_routers(gateway):
    """Private routers above the gateway (a router behind a router), nearest first."""
    hops = []
    for ttl in (2, 3, 4):
        found = re.findall(r"(?:[Ff]rom|[Aa]ntwort von|Reply from)\s+([\d.]+)", ping("1.1.1.1", ttl))
        hop = found[0] if found else None
        if not hop or not private(hop):
            break
        if hop != gateway and hop not in hops:
            hops.append(hop)
    return hops


def sweep(subnet):
    with futures.ThreadPoolExecutor(64) as pool:
        list(pool.map(ping, [str(ip) for ip in subnet.hosts()]))


# ---------------------------------------------------------------- names and types

def dns_name(data, offset, depth=0):
    labels = []
    while offset < len(data):
        length = data[offset]
        if length == 0:
            return ".".join(labels), offset + 1
        if length & 0xC0 == 0xC0:
            if depth > 8:
                break
            rest, _ = dns_name(data, ((length & 0x3F) << 8) | data[offset + 1], depth + 1)
            return ".".join(labels + [rest]), offset + 2
        labels.append(data[offset + 1:offset + 1 + length].decode("utf-8", "replace"))
        offset += 1 + length
    return ".".join(labels), offset


def dns_records(data):
    records = []
    _, _, questions, answers, authority, extra = struct.unpack(">6H", data[:12])
    offset = 12
    for _ in range(questions):
        _, offset = dns_name(data, offset)
        offset += 4
    for _ in range(answers + authority + extra):
        name, offset = dns_name(data, offset)
        kind, _, _, size = struct.unpack(">HHIH", data[offset:offset + 10])
        offset += 10
        if kind == 12:
            records.append(("PTR", name, dns_name(data, offset)[0]))
        elif kind == 33:
            records.append(("SRV", name, (dns_name(data, offset + 6)[0], struct.unpack(">H", data[offset + 4:offset + 6])[0])))
        elif kind == 16:
            end, at, pairs = offset + size, offset, {}
            while at < end:
                text = data[at + 1:at + 1 + data[at]].decode("utf-8", "replace")
                key, _, value = text.partition("=")
                pairs[key.lower()] = value
                at += 1 + data[at]
            records.append(("TXT", name, pairs))
        offset += size
    return records


MDNS_SERVICES = [
    "_services._dns-sd._udp", "_hue._tcp", "_ipp._tcp", "_printer._tcp", "_airplay._tcp", "_raop._tcp",
    "_googlecast._tcp", "_spotify-connect._tcp", "_hap._tcp", "_smb._tcp", "_workstation._tcp", "_ssh._tcp",
    "_amzn-wplay._tcp", "_androidtvremote2._tcp", "_companion-link._tcp", "_sonos._tcp", "_http._tcp",
    "_afpovertcp._tcp", "_nfs._tcp", "_device-info._tcp", "_esphomelib._tcp", "_shelly._tcp",
    "_dvl-plcnetapi._tcp", "_dvl-deviceapi._tcp",
]


def mdns(ips, seconds=4):
    """ip -> {name, services, txt, ports}. Devices answer about themselves."""
    found = {}
    names = [s + ".local" for s in MDNS_SERVICES] + [".".join(reversed(ip.split("."))) + ".in-addr.arpa" for ip in ips]
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(0.3)
        for name in names:
            question = b"".join(bytes([len(p)]) + p.encode() for p in name.split(".")) + b"\0"
            packet = struct.pack(">6H", 0, 0, 1, 0, 0, 0) + question + struct.pack(">HH", 12, 0x8001)
            try:
                s.sendto(packet, ("224.0.0.251", 5353))
            except OSError:
                return found
            time.sleep(0.003)
        deadline = time.time() + seconds
        while time.time() < deadline:
            try:
                data, (ip, _) = s.recvfrom(9000)
                records = dns_records(data)
            except (socket.timeout, OSError, struct.error, IndexError):
                continue
            entry = found.setdefault(ip, {"name": None, "services": set(), "txt": {}, "ports": {}})
            for kind, name, value in records:
                service = re.search(r"(_[\w-]+)\._(?:tcp|udp)\.local$", name)
                if service and service.group(1) != "_dns-sd":
                    entry["services"].add(service.group(1))
                if kind == "PTR" and name.endswith(".in-addr.arpa"):
                    entry["name"] = value.replace(".local", "")
                elif kind == "SRV":
                    if value[0].endswith(".local"):
                        entry["name"] = entry["name"] or value[0][:-6]
                    if service:
                        entry["ports"].setdefault(service.group(1), {"txt": {}})["port"] = value[1]
                elif kind == "TXT":
                    if service and service.group(1).startswith("_dvl-"):
                        entry["ports"].setdefault(service.group(1), {"port": 80})["txt"] = value
                    entry["txt"].update(value)
    return found


def upnp_description(url):
    """What a UPnP device says about itself."""
    body = http_get(url)[1]
    fields = {}
    for tag in ("roomName", "friendlyName", "manufacturer", "modelName", "modelDescription", "deviceType"):
        value = re.search(rf"<{tag}>([^<]*)</{tag}>", body)
        if value:
            fields[tag] = value.group(1).strip()
    # The hardware address the device calls its own, where it says one. Sonos puts it in the serial number as well.
    own = re.search(r"<(?:MACAddress|serialNum|serialNumber)>\s*((?:[0-9A-Fa-f]{2}[:-]?){5}[0-9A-Fa-f]{2})(?![0-9A-Za-z])", body)
    if own:
        fields["mac"] = norm_mac(":".join(re.findall(r"[0-9A-Fa-f]{2}", own.group(1))))
    return fields


def ssdp(seconds=3):
    """ip -> description of UPnP devices."""
    locations = {}
    message = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\n"
               "ST: ssdp:all\r\n\r\n").encode()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(0.5)
        deadline = time.time() + seconds
        sent, next_send = 0, 0.0
        while time.time() < deadline:
            # The question travels as single packets that Wi-Fi loses easily, so it is asked three times.
            if sent < 3 and time.time() >= next_send:
                try:
                    s.sendto(message, ("239.255.255.250", 1900))
                except OSError:
                    return {}
                sent, next_send = sent + 1, time.time() + seconds / 4
            try:
                data, (ip, _) = s.recvfrom(4000)
            except (socket.timeout, OSError):
                continue
            url = re.search(r"(?im)^location:\s*(http://\S+)", data.decode("latin1"))
            # Only fetch from the device that answered, never from an address it points elsewhere to.
            if url and re.match(rf"http://{re.escape(ip)}[:/]", url.group(1)):
                locations.setdefault(ip, url.group(1))
    found = {}
    for ip, url in locations.items():
        fields = upnp_description(url)
        if fields:
            found[ip] = fields
    return found


def netbios(ip):
    query = struct.pack(">6H", 0x4E56, 0, 1, 0, 0, 0) + b"\x20CKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\0\0\x21\0\x01"
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(0.8)
        try:
            s.sendto(query, (ip, 137))
            data = s.recv(2000)
            for i in range(data[56]):
                entry = data[57 + i * 18:75 + i * 18]
                if entry[15] == 0 and not entry[16] & 0x80:
                    return entry[:15].decode("ascii", "replace").strip()
        except (OSError, IndexError):
            pass
    return None


UNVERIFIED = ssl._create_unverified_context()  # routers on a home network use self-signed certificates


def http_get(url, timeout=3):
    """(headers, body); empty when nothing answers."""
    try:
        with urllib.request.urlopen(url, timeout=timeout, context=UNVERIFIED) as r:
            return r.headers, r.read(20000).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.headers, ""
    except Exception:  # a device can answer with anything at all
        return {}, ""


def web_page(ip):
    headers, body = http_get(f"http://{ip}/")
    title = re.search(r"<title[^>]*>(.*?)</title>", body, re.S | re.I)
    netgear = {}
    if headers:
        text = http_get(f"http://{ip}/currentsetting.htm")[1]
        if "Model=" in text:
            netgear = dict(line.split("=", 1) for line in text.splitlines() if "=" in line)
    return {
        "title": " ".join(title.group(1).split())[:60] if title else "",
        "server": headers.get("Server", "") if headers else "",
        "realm": headers.get("WWW-Authenticate", "") if headers else "",
        "netgear": netgear,
        "body": body[:3000],
        "hue": hue_config(ip) if "hue" in (title.group(1).lower() if title else "") else None,
    }


def hue_config(ip):
    """A Hue bridge tells its name and model to anyone on the network."""
    try:
        data = json.loads(http_get(f"http://{ip}/api/0/config")[1])
        return {"name": str(data["name"]), "model": f"Hue bridge {data.get('modelid', '')}".strip()}
    except (ValueError, KeyError, TypeError):
        return None


def reverse_dns(ip):
    try:
        return socket.gethostbyaddr(ip)[0].split(".")[0]
    except OSError:
        return None


def vendor_table():
    """MAC prefix -> maker. The list is downloaded whole, so no address of yours leaves the computer."""
    for path in ("/usr/share/nmap/nmap-mac-prefixes", "/usr/local/share/nmap/nmap-mac-prefixes",
                 r"C:\Program Files (x86)\Nmap\nmap-mac-prefixes"):
        if os.path.exists(path):
            with open(path, encoding="utf-8", errors="replace") as f:
                return dict(line.rstrip("\n").split(" ", 1) for line in f if re.match(r"[0-9A-F]{6} ", line))
    cache = os.path.join(tempfile.gettempdir(), "netviz-oui.csv")
    try:
        if not os.path.exists(cache):
            request = urllib.request.Request("https://standards-oui.ieee.org/oui/oui.csv", headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(request, timeout=15) as r, open(cache, "wb") as f:
                f.write(r.read())
        with open(cache, encoding="utf-8", errors="replace") as f:
            return {row[1]: row[2] for row in csv.reader(f) if len(row) > 2}
    except OSError:
        note("Makers of devices are unknown: the public list could not be loaded.")
        return {}


# What a device says about itself, first match wins. Names of makers that build several kinds come before the
# general words: a Sonos soundbar also offers AirPlay, which would make it a TV.
KIND_RULES = [
    ("powerline", r"powerline|powerlan|\bdlan\b|devolo|homeplug|\btl-w?pa\d|\bpla\d{4}|\bmagic [12]\b"),
    ("repeater", r"repeater|extender|\bre\d{3}x?\b"),
    ("mesh_satellite", r"satellite|mesh ?(node|point|unit)|\brbs\d|eero ?beacon|google ?point|nest ?point"),
    ("mesh_router", r"mesh|\bdeco\b|\borbi\b|\brb[rke]\d{3}|zenwifi|velop|\beero\b|google ?wifi|nest ?wifi|amplifi"),
    ("hub", r"\bhue\b|_hue|tradfri|homey|smartthings|home ?assistant|bridge v\d"),
    ("printer", r"_ipp|_printer|printer|laserjet|deskjet|officejet|brother|epson|canon.*(mg|ts|lbp)|kyocera"),
    ("camera", r"camera|ipcam|hikvision|dahua|reolink|\baxis\b|\bcam\b|doorbell"),
    ("console", r"playstation|\bps[45]\b|xbox|nintendo|switch-?console|steamdeck|steam deck"),
    ("speaker", r"_sonos|sonos|homepod|denon|yamaha|loudspeaker|\becho\b"),
    ("nas", r"\bnas\b|synology|diskstation|qnap|truenas|_afpovertcp|_nfs"),
    ("tv", r"_googlecast|_airplay|_androidtv|_amzn-wplay|\btv\b|television|bravia|roku|chromecast|fire ?tv|webos|tizen|mediarenderer|_raop"),
    ("speaker", r"_spotify|amazon technolog|speaker"),
    ("phone", r"\bphone\b|iphone|ipad|android|galaxy|pixel|oneplus|xiaomi|redmi|huawei.*p\d|_companion-link"),
    ("l3switch", r"layer ?3|multilayer|l3 ?switch|catalyst|nexus|icx|qfx|aruba ?\d{4}"),
    ("switch", r"\bswitch\b|\busw\b|\bgs\d{3}|tl-sg|procurve|powerconnect"),
    ("ap", r"access ?point|\bap\b|\buap\b|unifi|aruba|\bwap\d"),
    ("vm", r"vmware|virtualbox|qemu|hyper-v|proxmox|microsoft corporation.*virtual"),
    ("server", r"server|raspberry|_ssh"),
    ("laptop", r"laptop|notebook|macbook|thinkpad"),
    ("pc", r"_workstation|_smb|desktop|windows|\bpc\b|micro-star|gigabyte|asustek"),
    ("iot", r"dreame|cleaner|smart_controller|silicon lab|espressif|tuya|shelly|esphome|sonoff|meross|_hap|tp-link smart|roborock|dyson"),
]
NODES = ("router", "mesh_router", "mesh_satellite", "repeater", "ap", "powerline", "switch", "l3switch")


def kind_of(*texts):
    haystack = " ".join(t for t in texts if t).lower()
    return next((kind for kind, rule in KIND_RULES if re.search(rule, haystack)), "unknown")


# ---------------------------------------------------------------- what a router or controller tells us
#
# Every maker answers in its own format. Each reader below turns that into the same view:
#   nodes:   the router, satellites, repeaters, access points, switches and powerline adapters of that system
#            {mac, macs, ip, name, model, kind, base, parent, port, link, band, backhaul}
#   clients: everything else {mac, ip, name, model, type, at, port, link, band, poe}
#   names:   {mac: name} for devices whose place it does not know (optional)
#   tables:  [(ip, {ports: {mac: port}, poe})] what its sockets see, in the format of snmp_read() (optional)
# "parent" and "at" are the hardware address of the node it hangs on, or "base". apply_view() is the only place that
# puts devices somewhere, so a new maker needs a reader and nothing else.

class Refused(Exception):
    """The password (or user name) was wrong."""
    headers, body = {}, b""


class Unreadable(Exception):
    """It let us in, or we never got that far, but the answer was not what this reader knows."""


def bands(text):
    """"5GHz+6GHz" stays both: newer phones use two at once."""
    found = []
    for band in re.findall(r"(2\.4|5|6) ?ghz", str(text or "").lower()):
        if band + "GHz" not in found:
            found.append(band + "GHz")
    return "+".join(found) or None


def near_box(boxes, mac):
    """The node a radio belongs to: its radios use addresses next to its own, so the middle four bytes stay.
    boxes is {key: [macs]}. Two nodes equally near: nobody can tell, so none."""
    if not mac:
        return None
    exact = [key for key, macs in boxes.items() if mac in macs]
    if exact:
        return exact[0]
    near = {}
    for key, macs in boxes.items():
        steps = [abs(int(m[-2:], 16) - int(mac[-2:], 16)) for m in macs if m and m.split(":")[1:5] == mac.split(":")[1:5]]
        if steps:
            near[key] = min(steps)
    best = sorted(near, key=near.get)
    return None if not best or (len(best) > 1 and near[best[0]] == near[best[1]]) else best[0]


def find_device(devices, mac=None, ip=None):
    """By hardware address first: a router can list a device under an address it no longer has."""
    return (next((k for k, d in devices.items() if mac and d.get("mac") == mac), None)
            or next((k for k, d in devices.items() if mac and mac in d.get("macs", ())), None)
            or next((k for k, d in devices.items() if ip and d.get("ip") == ip and not (mac and d.get("mac"))), None))


def describe(device, entry):
    """Names and types from the router fill gaps. What the device said about itself is better and stays."""
    name = entry.get("name")
    if name and name.lower() not in ("<unknown>", "unknown", "--", "---", "n/a", "*") and norm_mac(name) is None:
        if device.get("weak", True):
            device.update(name=name, weak=False)
    model = entry.get("model")
    if model and model.strip("-") and not device.get("model"):
        device["model"] = model
    if device.get("kind") in (None, "unknown") or device.get("weak_kind"):
        kind = kind_of(name, model, entry.get("type"))
        if kind not in ("unknown", *NODES):
            device.update(kind=kind, weak_kind=False)
    device.setdefault("kind", "unknown")


def apply_view(devices, view, root, gateway):
    """Puts the devices of one view where its maker says they are. Returns the root, which the view may correct."""
    keys, boxes = [], {}
    for node in view["nodes"]:
        macs = [m for m in [node.get("mac"), *node.get("macs", [])] if m]
        # A reader that gives no hardware address talked to that address itself, so the address is certain.
        asked = None if node.get("mac") else find_device(devices, None, node.get("ip"))
        key = asked or next((k for k in (find_device(devices, m) for m in macs) if k), None) or find_device(devices, None, node.get("ip"))
        key = key or node.get("mac") or node.get("ip")
        if not key:
            continue
        device = devices.setdefault(key, {"id": key, "ip": node.get("ip"), "mac": node.get("mac"), "guess": True})
        own = [m for m in [device.get("mac"), *macs] if m]
        boxes[key] = own
        device["macs"] = sorted({*device.get("macs", ()), *own})
        one_box(devices, key, (root, gateway))
        keys.append((key, node))
        device["model"] = node.get("model") or device.get("model")
        # The name of a node is one the owner chose in the app ("Upstairs").
        if node.get("name"):
            device.update(name=node["name"], weak=False)
        if key != gateway:
            device["kind"] = node["kind"]
    base = next((key for key, node in keys if node.get("base")), None)
    # A router with no nodes of its own that is not the gateway only works as an access point: it is the middle of nothing.
    alone = bool(base) and base not in (root, gateway) and len(keys) == 1 and keys[0][1]["kind"] == "router"
    if alone:
        devices[base]["kind"] = "ap"
    if base and base != root and not alone:
        old, root = root, base
        if base != gateway:
            devices[base].update(parent=gateway, link="wired", guess=False)
        for key, device in devices.items():
            if device.get("parent") == old and device.get("guess") and key not in (base, gateway):
                device["parent"] = base
    if base and base == root and base != gateway:
        # A mesh router behind the provider's box: nothing else can sit between what we know.
        devices[base].update(kind="mesh_router", parent=devices[base].get("parent") or gateway)
    for key, node in keys:
        if key in (gateway, base):
            continue
        device, above = devices[key], node.get("parent")
        others = {k: m for k, m in boxes.items() if k != key}
        parent = base if above == "base" else near_box(others, above) or find_device(devices, above) if above else None
        if above and not parent:  # it uses the radio of another maker's access point
            parent = near_box({k: [d["mac"]] for k, d in devices.items() if k != key and d.get("mac") and d.get("kind") in NODES}, above)
        if parent in below(devices, key) or seen_closer(devices, device, parent, node.get("link")):
            continue
        if parent:
            device.update(parent=parent, guess=False)
        elif not device.get("parent"):
            device.update(parent=root, guess=True)
        for field in ("link", "band", "backhaul", "port", "poe"):
            if node.get(field) is not None:
                device[field] = node[field]

    for entry in view["clients"]:
        key = find_device(devices, entry.get("mac"), entry.get("ip")) or entry.get("mac")
        if not key or key == gateway or (key in boxes):
            continue
        device = devices.setdefault(key, {"id": key, "ip": entry.get("ip"), "mac": entry.get("mac"), "guess": True})
        describe(device, entry)
        parent = base if entry.get("at") == "base" else near_box({k: m for k, m in boxes.items() if k != key}, entry.get("at"))
        if view.get("nested") and device.get("guess") is False and (device.get("link") == "wifi" or device.get("parent") not in (root, gateway, None)):
            continue  # a mesh system already saw it closer by
        if key == root or parent in below(devices, key):
            continue
        wired = entry.get("link") == "wired"
        # Behind another router the base lists devices on its own sockets and on that router's the same way.
        unsure = parent is None or (wired and parent == base and base != gateway)
        if unsure and wired and parent:
            note("Your mesh router is connected behind another router. It cannot tell whether a device on a cable is plugged into itself or into that router, so those have a question mark.")
        if seen_closer(devices, device, None if unsure else parent, entry.get("link")):
            continue
        device.update(parent=parent or device.get("parent") or root, guess=unsure)
        for field in ("link", "band", "port", "poe"):
            if entry.get(field) is not None:
                device[field] = entry[field]
        if wired:
            device.pop("band", None)
    for mac, name in view.get("names", {}).items():
        key = find_device(devices, mac)
        if key and key not in boxes:
            describe(devices[key], {"name": name})
    return root


def one_box(devices, key, fixed):
    """A repeater logs in to the router with another hardware address than its own, so the router listed it as a second
    device. Once the repeater told us that address, the two become one and it keeps the place the router measured."""
    device = devices[key]
    for twin in [k for k, d in devices.items() if k != key and k not in fixed and d.get("mac") in device["macs"]
                 and d.get("ip") in (None, device.get("ip"))]:
        other = devices.pop(twin)
        if device.get("guess") is not False and other.get("guess") is False and other.get("parent") != key and key not in fixed:
            device.update({f: other[f] for f in ("parent", "link", "band", "port", "guess") if f in other})
        for d in devices.values():
            if d.get("parent") == twin:
                d["parent"] = key


def seen_closer(devices, device, parent, link):
    """Another system already measured this device, and the new answer is no better. Two systems often see the same
    device: the router says "on my socket 2", the access point on that socket says "on my radio". The access point
    is right, no matter which of the two was asked first."""
    at = device.get("parent")
    if device.get("guess") is not False or not at or parent == at:
        return False
    if parent is None or (device.get("link") == "wifi" and link == "wired"):
        return True
    return at in below(devices, parent)


def below(devices, key):
    """That device and everything that hangs on it."""
    found, grew = {key}, True
    while grew:
        more = {k for k, d in devices.items() if d.get("parent") in found} - found
        found, grew = found | more, bool(more)
    return found


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # the password must not follow a redirect to another address


def ask_box(url, body=None, headers=None, login=None, timeout=20):
    """(text or bytes, headers) from a router. login=(user, password) answers a digest question."""
    handlers = [urllib.request.HTTPSHandler(context=UNVERIFIED), NoRedirect, urllib.request.ProxyHandler({})]
    if login:
        passwords = urllib.request.HTTPPasswordMgrWithDefaultRealm()
        passwords.add_password(None, url, *login)
        handlers.append(urllib.request.HTTPDigestAuthHandler(passwords))
    if isinstance(body, str):
        body = body.encode()
    request = urllib.request.Request(url, body, {"User-Agent": "netviz-scan", **(headers or {})})
    try:
        with urllib.request.build_opener(*handlers).open(request, timeout=timeout) as r:
            return r.read(), r.headers
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            refused = Refused()
            refused.headers, refused.body = e.headers, e.read()
            raise refused from None
        raise


def ask_json(*args, **options):
    data, headers = ask_box(*args, **options)
    return json.loads(data.decode("utf-8", "replace")), headers


def xml_escape(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def xml_items(text, container):
    """The entries below the first element of that name, namespaces ignored."""
    for element in ET.fromstring(text).iter():
        if element.tag.split("}")[-1] == container:
            return [{child.tag.split("}")[-1]: (child.text or "").strip() for child in entry} for entry in element]
    return []


# ---------------------------------------------------------------- reader: Netgear, Orbi, Nighthawk

SOAP = """<?xml version="1.0" encoding="utf-8" standalone="no"?>
<SOAP-ENV:Envelope xmlns:SOAP-ENV="http://schemas.xmlsoap.org/soap/envelope/">
<SOAP-ENV:Header><SessionID>A7D88AE69687E58D9A00</SessionID></SOAP-ENV:Header>
<SOAP-ENV:Body><M1:{method} xmlns:M1="urn:NETGEAR-ROUTER:service:{service}">{params}</M1:{method}></SOAP-ENV:Body>
</SOAP-ENV:Envelope>"""


def soap(base, service, method, params="", cookie=None):
    headers = {"SOAPAction": f"urn:NETGEAR-ROUTER:service:{service}#{method}", "Content-Type": "multipart/form-data"}
    if cookie:
        headers["Cookie"] = cookie
    data, answer = ask_box(base + "/soap/server_sa/", SOAP.format(method=method, service=service, params=params), headers, timeout=30)
    text = data.decode("utf-8", "replace")
    code = re.search(r"<ResponseCode>(\d+)</ResponseCode>", text)
    if not code or int(code.group(1)):
        raise (Refused if code and method == "SOAPLogin" else Unreadable)(f"{method}: {code.group(1) if code else 'no answer'}")
    return text, answer.get("Set-Cookie")


def netgear_is_base(page):
    """Both the router and its satellites show their model here. Only the router knows about the internet line."""
    return bool(page.get("netgear")) and ("InternetConnectionStatus" in page["netgear"] or "LoginMethod" in page["netgear"])


def netgear_read(ip, user, password):
    login = f"<Username>{xml_escape(user or 'admin')}</Username><Password>{xml_escape(password)}</Password>"
    for base in (f"https://{ip}", f"http://{ip}", f"http://{ip}:5000"):
        try:
            _, cookie = soap(base, "DeviceConfig:1", "SOAPLogin", login)
            break  # Refused ends the whole attempt: asking again elsewhere would only lock the account
        except (OSError, ValueError, Unreadable):
            continue
    else:
        raise Unreadable("no login")

    def rows(method, container):
        try:
            return xml_items(soap(base, "DeviceInfo:1", method, cookie=cookie)[0], container)
        except (OSError, ET.ParseError, ValueError, Unreadable, Refused):
            return None

    attached = rows("GetAttachDevice2", "NewAttachDevice")
    if attached is None:
        raise Unreadable("no device list")
    nodes = [{"ip": ip, "mac": None, "kind": "mesh_router", "base": True}]
    for s in rows("GetAllSatellites", "CurrentSatellites") or rows("GetCurrentSatellites", "CurrentSatellites") or []:
        way = s.get("BHConnType") or s.get("ConnectionType") or ""
        nodes.append({"mac": norm_mac(s.get("MAC")), "ip": s.get("IP"), "name": s.get("DeviceName"), "model": s.get("ModelName"),
                      "kind": "mesh_satellite", "parent": norm_mac(s.get("ParentMac")) or "base", "band": bands(way),
                      "link": "wifi" if bands(way) else "wired" if re.search("wired|ethernet", way, re.I) else None})
    clients = []
    for d in attached:
        way = d.get("ConnectionType", "")
        clients.append({"mac": norm_mac(d.get("MAC")), "ip": d.get("IP"), "name": d.get("Name"), "model": d.get("DeviceModel"),
                        "type": d.get("DeviceTypeV2"), "at": norm_mac(d.get("ConnAPMAC")), "band": bands(way),
                        "link": "wired" if "wired" in way.lower() else "wifi" if bands(way) or re.search("wireless|wi-?fi", way, re.I) else None})
    return {"nodes": nodes, "clients": clients}


# ---------------------------------------------------------------- reader: FRITZ!Box, FRITZ!Repeater, FRITZ!Powerline

def fritz_users(ip):
    """The box names its users on the login page; the marked one is what it would fill in itself."""
    try:
        text = ask_box(f"http://{ip}/login_sid.lua?version=2", timeout=5)[0].decode("utf-8", "replace")
        users = re.findall(r"<User( last=\"1\")?>([^<]+)</User>", text)
        return html.unescape(next((u for last, u in users if last), users[0][1] if users else ""))
    except (OSError, Refused):
        return ""


def fritz_read(ip, user, password):
    service = "urn:dslforum-org:service:Hosts:1"
    action = "X_AVM-DE_GetMeshListPath"
    body = ('<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
            's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
            f'<u:{action} xmlns:u="{service}"/></s:Body></s:Envelope>')
    headers = {"Content-Type": 'text/xml; charset="utf-8"', "SOAPAction": f"{service}#{action}"}
    text = ask_box(f"http://{ip}:49000/upnp/control/hosts", body, headers, (user or fritz_users(ip), password))[0].decode("utf-8", "replace")
    path = re.search(r"<NewX_AVM-DE_MeshListPath>(/[^<]+)<", text)
    if not path:
        raise Unreadable("no mesh list")
    return fritz_view(ask_json(f"http://{ip}:49000{html.unescape(path.group(1))}")[0])


def fritz_view(mesh):
    nodes = {n["uid"]: n for n in mesh["nodes"]}
    master = next((n for n in nodes.values() if n.get("mesh_role") == "master"), None)
    if not master:
        raise Unreadable("no mesh master")
    sockets = {i["uid"]: i for n in nodes.values() for i in n.get("node_interfaces", [])}
    lines = {}
    for interface in sockets.values():
        for line in interface.get("node_links", []):
            if line.get("state") == "CONNECTED":
                lines[line.get("uid") or (line["node_interface_1_uid"], line["node_interface_2_uid"])] = line

    def entry(node, parent=None, near=None, far=None):
        macs = [norm_mac(i.get("mac_address")) for i in node.get("node_interfaces", [])]
        kind = str((near or {}).get("type") or (far or {}).get("type") or "").upper()
        radio = re.search(r"\b([256])G", " ".join(str((i or {}).get("name", "")) for i in (near, far)))
        port = re.search(r"LAN:?(\d)", str((near or {}).get("name", "")))
        return {"mac": norm_mac(node.get("device_mac_address")), "macs": [m for m in macs if m], "name": node.get("device_name"),
                "model": node.get("device_model"), "parent": parent, "at": parent,
                "link": {"LAN": "wired", "WLAN": "wifi", "PLC": "powerline"}.get(kind),
                "band": {"2": "2.4GHz", "5": "5GHz", "6": "6GHz"}[radio.group(1)] if radio and kind == "WLAN" else None,
                "port": port.group(1) if port and kind == "LAN" else None}

    # From the box outwards. A device only belongs to the node that reaches it first, and clients lead nowhere.
    view = {"nodes": [{**entry(master), "kind": "mesh_router", "base": True}], "clients": []}
    queue, seen = [master], {master["uid"]}
    while queue:
        at = queue.pop(0)
        for line in lines.values():
            ends = [(line["node_1_uid"], line["node_interface_1_uid"]), (line["node_2_uid"], line["node_interface_2_uid"])]
            if at["uid"] not in (ends[0][0], ends[1][0]):
                continue
            (_, near), (uid, far) = ends if ends[0][0] == at["uid"] else ends[::-1]
            if uid in seen or uid not in nodes:
                continue
            seen.add(uid)
            node = nodes[uid]
            found = entry(node, norm_mac(at.get("device_mac_address")), sockets.get(near), sockets.get(far))
            if node.get("is_meshed"):
                plc = "powerline" in str(node.get("device_model", "")).lower()
                view["nodes"].append({**found, "kind": "powerline" if plc else "repeater"})
                queue.append(node)
            else:
                view["clients"].append(found)
    return view


# ---------------------------------------------------------------- reader: UniFi (access points, PoE switches, gateways)

def unifi_base(ip):
    """Where the UniFi controller answers on this device, or None."""
    for base, probe in ((f"https://{ip}", "/proxy/network/status"), (f"https://{ip}:8443", "/status")):
        try:
            if "meta" in ask_json(base + probe, timeout=3)[0]:
                return base
        except Refused:
            return base  # newer consoles want a login even for this
        except (OSError, ValueError, TypeError):
            continue
    return None


def unifi_read(ip, user, password):
    base = unifi_base(ip)
    if not base:
        raise Unreadable("no controller")
    old = base.endswith(":8443")
    try:
        _, headers = ask_box(base + ("/api/login" if old else "/api/auth/login"), json.dumps({"username": user, "password": password}),
                             {"Content-Type": "application/json"})
    except urllib.error.HTTPError as e:
        if e.code == 400:
            raise Refused from None
        if e.code == 499:
            raise Unreadable("it wants a second factor: use a local account without one") from None
        raise
    cookie = "; ".join(c.split(";")[0] for c in headers.get_all("Set-Cookie") or [])
    api, headers = base + ("" if old else "/proxy/network") + "/api/", {"Cookie": cookie}
    try:
        sites = [site["name"] for site in ask_json(api + "self/sites", headers=headers)[0]["data"]] or ["default"]
    except (OSError, ValueError, KeyError, Refused):
        sites = ["default"]
    rows = lambda table: [row for site in sites for row in ask_json(f"{api}s/{urllib.parse.quote(site)}/stat/{table}", headers=headers)[0]["data"]]
    return unifi_view(rows("device"), rows("sta"))


def unifi_view(boxes, stations):
    kinds = {"uap": "ap", "usw": "switch", "ugw": "router", "udm": "router", "uxg": "router"}
    radio = {"ng": "2.4GHz", "na": "5GHz", "6e": "6GHz"}
    sockets = {norm_mac(b.get("mac")): {p.get("port_idx"): p for p in b.get("port_table") or []} for b in boxes}

    def poe(mac, port):
        try:
            return float((sockets.get(mac, {}).get(port) or {}).get("poe_power") or 0) > 0 or None
        except ValueError:
            return None

    view = {"nodes": [], "clients": []}
    for b in boxes:
        if b.get("state", 1) != 1:
            continue
        up = b.get("uplink") or {}
        above, port = norm_mac(up.get("uplink_mac")), up.get("uplink_remote_port")
        wireless = up.get("type") == "wireless"
        kind = kinds.get(b.get("type"), "switch")
        view["nodes"].append({"mac": norm_mac(b.get("mac")), "macs": [m for m in (norm_mac(v.get("bssid")) for v in b.get("vap_table") or []) if m],
                              "ip": b.get("ip"), "name": b.get("name"), "model": b.get("model"), "kind": kind, "base": kind == "router",
                              "parent": above, "link": "wifi" if wireless else "wired", "band": radio.get(up.get("radio")) if wireless else None,
                              "port": None if wireless or port is None else str(port), "poe": None if wireless else poe(above, port)})
    for s in stations:
        wired = bool(s.get("is_wired"))
        at, port = norm_mac(s.get("sw_mac" if wired else "ap_mac")), s.get("sw_port") if wired else None
        view["clients"].append({"mac": norm_mac(s.get("mac")), "ip": s.get("ip"), "name": s.get("name") or s.get("hostname"), "at": at,
                                "link": "wired" if wired else "wifi", "band": None if wired else radio.get(s.get("radio")),
                                "port": None if port is None else str(port), "poe": poe(at, port)})
    return view


# ---------------------------------------------------------------- reader: ASUS routers, AiMesh, ZenWiFi

def asus_read(ip, user, password):
    agent = {"User-Agent": "asusrouter-netviz-DUTUtil-1.0"}  # the router only answers in JSON to names like this
    for base in (f"http://{ip}", f"https://{ip}:8443"):
        try:
            code = base64.b64encode(f"{user or 'admin'}:{password}".encode()).decode()
            answer = ask_json(f"{base}/login.cgi", "login_authorization=" + urllib.parse.quote(code), agent)[0]
            break
        except (OSError, ValueError):
            continue
    else:
        raise Unreadable("no login")
    if not answer.get("asus_token"):
        raise Refused
    agent["Cookie"] = f"asus_token={answer['asus_token']}"
    try:
        nodes, clients = (ask_json(f"{base}/appGet.cgi", f"hook={name}()", agent)[0][name] for name in ("get_cfg_clientlist", "get_clientlist"))
    finally:
        try:
            ask_box(f"{base}/Logout.asp", None, agent, timeout=5)  # it allows one login at a time
        except (OSError, Refused):
            pass
    return asus_view(nodes, clients)


def asus_view(boxes, clients):
    radios = {"2g": "2.4GHz", "5g": "5GHz", "5g1": "5GHz", "6g": "6GHz", "6g1": "6GHz"}
    view = {"nodes": [], "clients": []}
    online = [b for i, b in enumerate(boxes) if i == 0 or str(b.get("online", "1")) == "1"]

    def sender(b, radio):
        """The box whose radio this one is connected to. A box can repeat the addresses its parent uses for devices ("_fh"), so those come last."""
        address = norm_mac(b.get("pap" + radio))
        for end in ("", "_fh"):
            for o in online:
                if address and o is not b and address in [norm_mac(o.get(f"ap{r}{end}")) for r in radios if r[:2] == radio[:2]]:
                    return norm_mac(o.get("mac"))
        return address

    for i, b in enumerate(online):
        mac = norm_mac(b.get("mac"))
        node = {"mac": mac, "macs": [m for m in (norm_mac(b.get("ap" + r)) for r in radios) if m], "ip": b.get("ip"),
                "name": b.get("alias") if norm_mac(b.get("alias")) is None else None, "model": b.get("ui_model_name") or b.get("model_name"),
                "kind": "mesh_satellite" if i else "mesh_router", "base": i == 0}
        if i:
            path = int(b.get("re_path") or 0)
            uplinks = [(sender(b, r), band) for r, band in radios.items() if norm_mac(b.get("pap" + r))]
            if path in (1, 16, 32, 64):
                node["link"] = "powerline" if str(b.get("plc_status") or "0") != "0" else "wired"
                node["parent"] = next((norm_mac(o["mac"]) for o in online if mac in [norm_mac(m) for m in o.get("wired_mac") or []]), None)
            elif path == 512:  # Wi-Fi 7, several bands at once
                node.update(link="wifi", parent=norm_mac(b.get("papmlo")))
            elif path:
                want = {2: "2.4GHz", 4: "5GHz", 6: "5GHz", 8: "5GHz", 10: "5GHz", 128: "6GHz"}.get(path)
                uplinks = [u for u in uplinks if not want or u[1] == want] or uplinks
                node.update(link="wifi", parent=uplinks[0][0] if uplinks else None, band=want or "+".join(dict.fromkeys(u[1] for u in uplinks)) or None)
        view["nodes"].append(node)
    for mac, c in clients.items():
        if norm_mac(mac) is None or not isinstance(c, dict) or str(c.get("isOnline", "1")) != "1" or str(c.get("amesh_isRe")) == "1":
            continue  # the last one is a mesh box, and the list above knows better where it hangs
        wireless = str(c.get("isWL") or "0")
        behind = norm_mac(c.get("amesh_papMac"))
        view["clients"].append({"mac": norm_mac(mac), "ip": c.get("ip"), "name": c.get("nickName") or c.get("name"), "at": behind or view["nodes"][0]["mac"],
                                "link": "wired" if wireless == "0" else "wifi", "band": {"1": "2.4GHz", "2": "5GHz", "3": "5GHz", "4": "6GHz", "5": "6GHz"}.get(wireless)})
    return view


# ---------------------------------------------------------------- reader: Linksys Velop and Smart Wi-Fi

def jnap(ip, action, password=None, timeout=20):
    headers = {"X-JNAP-Action": f"http://linksys.com/jnap/{action}", "Content-Type": "application/json"}
    if password is not None:
        headers["X-JNAP-Authorization"] = "Basic " + base64.b64encode(f"admin:{password}".encode()).decode()
    answer = ask_json(f"http://{ip}/JNAP/", "{}", headers, timeout=timeout)[0]
    if "nauthorized" in str(answer.get("result")):
        raise Refused
    if answer.get("result") != "OK":
        raise Unreadable(str(answer.get("result")))
    return answer.get("output") or {}


def linksys_read(ip, user, password):
    jnap(ip, "core/CheckAdminPassword", password)

    def extra(action):
        try:
            return jnap(ip, action, password)
        except (OSError, ValueError, Unreadable, Refused):
            return {}  # single routers and older firmware have no mesh questions

    return linksys_view(jnap(ip, "devicelist/GetDevices", password)["devices"],
                        extra("nodes/diagnostics/GetBackhaulInfo").get("backhaulDevices", []),
                        extra("nodes/networkconnections/GetNodesWirelessNetworkConnections").get("nodeWirelessConnections", []))


def linksys_view(listed, backhaul, wireless):
    def macs(d):
        return [m for m in (norm_mac(i.get("macAddress")) for i in d.get("knownInterfaces") or []) if m]

    def name(d):
        mine = [p.get("value") for p in d.get("properties") or [] if p.get("name") == "userDeviceName"]
        return (mine or [None])[0] or d.get("friendlyName")

    by_id = {d["deviceID"]: d for d in listed}
    master = next((d for d in listed if d.get("nodeType") == "Master" or d.get("isAuthority")), None)
    if not master or not macs(master):
        raise Unreadable("no master node")
    at_ip = {c.get("ipAddress"): d for d in listed for c in d.get("connections") or []}
    up = {b.get("deviceUUID"): b for b in backhaul}
    radio = {norm_mac(c.get("macAddress")): (n.get("deviceID"), bands((c.get("wireless") or {}).get("band")))
             for n in wireless for c in n.get("connections") or []}
    view = {"nodes": [], "clients": []}
    for d in listed:
        joined = d.get("connections") or []
        if not macs(d) or (not joined and d is not master):
            continue
        link = joined[0] if joined else {}
        entry = {"mac": norm_mac(link.get("macAddress")) or macs(d)[0], "macs": macs(d), "ip": link.get("ipAddress"), "name": name(d),
                 "model": (d.get("model") or {}).get("modelNumber")}
        above = by_id.get(link.get("parentDeviceID"))
        if d is master or d.get("nodeType") == "Slave":
            b = up.get(d["deviceID"], {})
            above = at_ip.get(b.get("parentIPAddress")) or above or master
            way = str(b.get("connectionType", "")).lower()
            view["nodes"].append({**entry, "kind": "mesh_router" if d is master else "mesh_satellite", "base": d is master,
                                  "parent": None if d is master else macs(above)[0], "link": "wired" if "wired" in way else "wifi" if "wireless" in way else None,
                                  "band": bands((b.get("wirelessConnectionInfo") or {}).get("radioID"))})
            continue
        node_id, band = next((radio[m] for m in entry["macs"] if m in radio), (None, None))
        kinds = {i.get("interfaceType") for i in d.get("knownInterfaces") or [] if norm_mac(i.get("macAddress")) == entry["mac"]}
        above = by_id.get(node_id) or above
        view["clients"].append({**entry, "at": macs(above)[0] if above and macs(above) else None, "band": band,
                                "link": "wifi" if node_id or "Wireless" in kinds else "wired" if "Wired" in kinds else None})
    return view


# ---------------------------------------------------------------- AES, for TP-Link's login and for the way back to the tab
#
# Python has no AES of its own, and this script must run without installing anything.

def _aes_tables():
    box, p, q = [0] * 256, 1, 1
    while True:
        p = p ^ (p << 1 & 0xFF) ^ (0x1B if p & 0x80 else 0)
        for shift in (1, 2, 4):
            q ^= q << shift & 0xFF
        q ^= 0x09 if q & 0x80 else 0
        x = q
        for turn in (1, 2, 3, 4):
            x ^= (q << turn | q >> (8 - turn)) & 0xFF
        box[p] = x ^ 0x63
        if p == 1:
            break
    box[0] = 0x63
    return box, [box.index(i) for i in range(256)]


SBOX, UNBOX = _aes_tables()


def _times(a, b):
    out = 0
    while b:
        out ^= a if b & 1 else 0
        a = (a << 1 ^ (0x11B if a & 0x80 else 0)) & 0xFF
        b >>= 1
    return out


TIMES = {n: [_times(i, n) for i in range(256)] for n in (2, 3, 9, 11, 13, 14)}


def aes_keys(key):
    words, size, ring = [list(key[i:i + 4]) for i in range(0, len(key), 4)], len(key) // 4, 1
    for i in range(size, 4 * (size + 7)):
        word = list(words[-1])
        if i % size == 0:
            word = [SBOX[b] for b in word[1:] + word[:1]]
            word[0] ^= ring
            ring = _times(ring, 2)
        elif size > 6 and i % size == 4:
            word = [SBOX[b] for b in word]
        words.append([a ^ b for a, b in zip(word, words[i - size])])
    return [sum(words[i:i + 4], []) for i in range(0, len(words), 4)]


def aes_block(keys, block, decrypt=False):
    state = [a ^ b for a, b in zip(block, keys[-1 if decrypt else 0])]
    order = keys[-2::-1] if decrypt else keys[1:]
    for at, key in enumerate(order):
        last = at == len(order) - 1
        if decrypt:
            state = [UNBOX[state[(i - 4 * (i % 4)) % 16]] ^ key[i] for i in range(16)]
            mix = (14, 11, 13, 9)
        else:
            state = [SBOX[state[(i + 4 * (i % 4)) % 16]] for i in range(16)]
            mix = (2, 3, 1, 1)
        if not last:
            state = [_mix(state, i, mix) for i in range(16)]
        if not decrypt:
            state = [a ^ b for a, b in zip(state, key)]
    return bytes(state)


def _mix(state, i, mix):
    out, column, row = 0, i - i % 4, i % 4
    for step, factor in enumerate(mix):
        value = state[column + (row + step) % 4]
        out ^= value if factor == 1 else TIMES[factor][value]
    return out


def aes_cbc(key, iv, data, decrypt=False):
    keys, out = aes_keys(key), b""
    if not decrypt:
        fill = 16 - len(data) % 16
        data += bytes([fill]) * fill
    for i in range(0, len(data), 16):
        block = data[i:i + 16]
        if decrypt:
            out, iv = out + bytes(a ^ b for a, b in zip(aes_block(keys, block, True), iv)), block
        else:
            iv = aes_block(keys, bytes(a ^ b for a, b in zip(block, iv)))
            out += iv
    return out[:-out[-1]] if decrypt and out else out


def aes_ctr(key, start, data):
    keys, count, out = aes_keys(key), int.from_bytes(start, "big"), bytearray()
    for i in range(0, len(data), 16):
        stream = aes_block(keys, ((count + i // 16) % (1 << 128)).to_bytes(16, "big"))
        out += bytes(a ^ b for a, b in zip(data[i:i + 16], stream))
    return bytes(out)


# ---------------------------------------------------------------- reader: TP-Link Deco

def rsa_hex(text, key):
    """PKCS #1 v1.5 with the router's public key, as its own login page does it."""
    n, e = (int(k, 16) for k in key)
    size = (n.bit_length() + 7) // 8
    data = text.encode()
    fill = bytes(secrets.randbelow(255) + 1 for _ in range(size - len(data) - 3))
    return format(pow(int.from_bytes(b"\0\2" + fill + b"\0" + data, "big"), e, n), "x").zfill(size * 2)


def deco_keys(base, timeout=20):
    """The two public keys and the counter of the login page; only a Deco puts them under "result"."""
    page = f"{base}/cgi-bin/luci/;stok=/login?form="
    ask = lambda form: ask_json(page + form + "&operation=read", b"", timeout=timeout)[0]["result"]
    password, session = ask("keys")["password"], ask("auth")
    return password, session["key"], int(session["seq"])


def deco_read(ip, user, password):
    base = f"http://{ip}"
    try:
        password_key, sign_key, counter = deco_keys(base)
    except (OSError, ValueError):
        base = f"https://{ip}"
        password_key, sign_key, counter = deco_keys(base)
    key, iv = (secrets.token_hex(8).encode() for _ in range(2))
    digest = hashlib.md5(("admin" + password).encode()).hexdigest()
    cookie = {}

    def ask(path, question, login=False):
        data = base64.b64encode(aes_cbc(key, iv, json.dumps(question).encode())).decode()
        sign = (f"k={key.decode()}&i={iv.decode()}&" if login else "") + f"h={digest}&s={counter + len(data)}"
        signed = "".join(rsa_hex(sign[i:i + 53], sign_key) for i in range(0, len(sign), 53))
        answer, headers = ask_json(f"{base}/cgi-bin/luci/;stok={path}", urllib.parse.urlencode({"sign": signed, "data": data}),
                                   {"Content-Type": "application/json", **cookie}, timeout=60)
        found = re.search(r"sysauth=[^;]+", headers.get("Set-Cookie") or "")
        if found:
            cookie["Cookie"] = found.group(0)
        if not answer.get("data"):
            raise Refused if login else Unreadable("empty answer")
        answer = json.loads(aes_cbc(key, iv, base64.b64decode(answer["data"]), True).decode("utf-8", "ignore"))
        if answer.get("error_code") not in (0, "0", None) or "result" not in answer:
            raise Refused if login else Unreadable(f"error {answer.get('error_code')}")
        return answer["result"]

    token = ask("/login?form=login", {"params": {"password": rsa_hex(password, password_key)}, "operation": "login"}, True)["stok"]
    boxes = ask(f"{token}/admin/device?form=device_list", {"operation": "read"})["device_list"]
    clients = {b["mac"]: ask(f"{token}/admin/client?form=client_list", {"operation": "read", "params": {"device_mac": b["mac"]}})["client_list"]
               for b in boxes if b.get("mac") and b.get("group_status", "connected") == "connected"}
    return deco_view(boxes, clients)


def deco_view(boxes, clients):
    def plain(name):
        try:
            return base64.b64decode(name, validate=True).decode()
        except (ValueError, TypeError):
            return name

    radio = {"band2_4": "2.4GHz", "band5": "5GHz", "band6": "6GHz"}
    view = {"nodes": [], "clients": []}
    for b in boxes:
        master, ways = b.get("role") == "master", b.get("connection_type") or []
        if not master and b.get("group_status", "connected") != "connected":
            continue  # switched off
        ways = [ways] if isinstance(ways, str) else ways
        wireless = "+".join(radio[w] for w in ways if w in radio) or None
        view["nodes"].append({"mac": norm_mac(b.get("mac")), "ip": b.get("device_ip"), "name": b.get("custom_nickname") and plain(b["custom_nickname"]) or b.get("nickname"),
                              "model": f"Deco {b.get('device_model') or ''}".strip(), "kind": "mesh_router" if master else "mesh_satellite", "base": master,
                              "parent": None if master else norm_mac(b.get("previous")) or "base", "band": None if "wired" in ways else wireless,
                              "link": "wired" if "wired" in ways else "powerline" if "plc" in ways else "wifi" if wireless else None})
    for at, listed in clients.items():
        for c in listed:
            if c.get("online", True):
                wired = c.get("wire_type") == "wired"
                view["clients"].append({"mac": norm_mac(c.get("mac")), "ip": c.get("ip"), "name": plain(c.get("name")), "at": norm_mac(at),
                                        "link": "wired" if wired else "wifi", "band": None if wired else radio.get(c.get("connection_type"))})
    return view


# ---------------------------------------------------------------- reader: devolo powerline (Magic, dLAN)

def proto(data):
    """Field number -> values of a protobuf message. Nested messages stay bytes."""
    at, fields = 0, {}

    def number():
        nonlocal at
        value, shift = 0, 0
        while True:
            byte = data[at]
            at += 1
            value |= (byte & 0x7F) << shift
            shift += 7
            if not byte & 0x80:
                return value

    while at < len(data):
        tag = number()
        if tag & 7 == 0:
            value = number()
        else:
            size = {1: 8, 5: 4}.get(tag & 7) or number()
            value, at = data[at:at + size], at + size
        fields.setdefault(tag >> 3, []).append(value)
    return fields


def plain_mac(value):
    text = value.decode("latin1") if isinstance(value, bytes) else ""
    return norm_mac(text if ":" in text else ":".join(text[i:i + 2] for i in range(0, len(text), 2)))


def devolo_ask(ip, service, question, password):
    url = f"http://{ip}:{service['port']}/{service['txt'].get('path', '').strip('/')}/{service['txt'].get('version', 'v0')}/{question}"
    try:
        return proto(ask_box(url, login=("devolo", password))[0])
    except Refused:  # newer firmware keeps the password as a hash
        return proto(ask_box(url, login=("devolo", hashlib.sha256(password.encode()).hexdigest()))[0])


def devolo_read(adapters, password):
    """adapters: {ip: {service: {port, txt}}}. Any adapter knows the whole powerline; each knows its own Wi-Fi."""
    view = None
    for ip, services in adapters.items():
        if "_dvl-plcnetapi" in services and not view:
            view = devolo_view(devolo_ask(ip, services["_dvl-plcnetapi"], "GetNetworkOverview", password))
    if not view:
        raise Unreadable("no powerline overview")
    for ip, services in adapters.items():
        mac = next((n["mac"] for n in view["nodes"] if n["ip"] == ip), None)
        if "_dvl-deviceapi" not in services or not mac:
            continue
        try:
            stations = devolo_ask(ip, services["_dvl-deviceapi"], "WifiConnectedStationsGet", password).get(1, [])
        except (OSError, Refused, IndexError):
            continue  # an adapter without Wi-Fi
        for s in map(proto, stations):
            station = plain_mac(s.get(1, [b""])[0])
            view["clients"] = [c for c in view["clients"] if c["mac"] != station]
            view["clients"].append({"mac": station, "at": mac, "link": "wifi", "band": {1: "2.4GHz", 2: "5GHz"}.get(s.get(3, [0])[0])})
    return view


def devolo_view(answer):
    text = lambda f, n: f.get(n, [b""])[0].decode("utf-8", "replace") or None
    adapters = [proto(d) for network in answer.get(1, []) for d in proto(network).get(1, [])]
    first = next((plain_mac(a.get(7, [b""])[0]) for a in adapters if a.get(12, [0])[0]), None)
    view, own = {"nodes": [], "clients": [], "nested": True}, {plain_mac(a.get(7, [b""])[0]) for a in adapters}
    for a in adapters:
        mac = plain_mac(a.get(7, [b""])[0])
        at_router = mac == first or bool(a.get(12, [0])[0])
        view["nodes"].append({"mac": mac, "ip": text(a, 11), "name": text(a, 5), "model": text(a, 1), "kind": "powerline",
                              "parent": None if at_router else first, "link": "wired" if at_router else "powerline" if first else None})
        # The adapter at the router sees the whole rest of the network behind itself: that says nothing.
        if not at_router and first:
            view["clients"] += [{"mac": plain_mac(b), "at": mac, "link": "wired"} for b in a.get(10, []) if plain_mac(b) not in own]
    return view


# ---------------------------------------------------------------- reader: TP-Link Omada (access points, switches, gateways)

@functools.lru_cache(maxsize=None)
def port_open(host, port):
    """Asked before each guess, so a device that answers nothing costs a second and not one timeout per maker."""
    try:
        socket.create_connection((host, port), 1).close()
        return True
    except OSError:
        return False


@functools.lru_cache(maxsize=None)
def speaks_tls(host, port):
    """Some plain web servers stay silent when asked in TLS. Found out once, not once per maker."""
    try:
        with socket.create_connection((host, port), 4) as plain:
            UNVERIFIED.wrap_socket(plain, server_hostname=host).close()
        return True
    except (OSError, ValueError):
        return False


def working_base(bases, question):
    """The first of these addresses where question(base) gets the answer it knows, or None."""
    for base in bases:
        try:
            address = urllib.parse.urlsplit(base)
            where = address.hostname, address.port or {"http": 80, "https": 443}[address.scheme]
            if port_open(*where) and (address.scheme == "http" or speaks_tls(*where)) and question(base):
                return base
        except (Refused, OSError, ValueError, KeyError, TypeError, IndexError, AttributeError):
            continue
    return None


def cookies(headers):
    return "; ".join(c.split(";")[0] for c in headers.get_all("Set-Cookie") or [])


def omada_base(ip):
    """Hardware controllers answer on the usual port, the software on 8043."""
    return working_base((f"https://{ip}", f"https://{ip}:8043", f"http://{ip}:8088", f"http://{ip}"),
                        lambda base: ask_json(base + "/api/info", timeout=3)[0]["result"]["omadacId"])


def omada_read(ip, user, password):
    base = omada_base(ip)
    if not base:
        raise Unreadable("no controller")
    info = ask_json(base + "/api/info")[0]["result"]
    headers = {"Content-Type": "application/json", "Referer": base + "/", "Origin": base, "Omada-Request-Source": "web-local"}

    def ask(path, body=None):
        answer, got = ask_json(base + path, None if body is None else json.dumps(body), headers)
        if answer.get("errorCode"):
            raise (Refused if answer["errorCode"] in (-30109, -30110) else Unreadable)(str(answer.get("msg")))
        return answer.get("result") or {}, got

    def rows(path, size=500):
        found, page = [], 1
        while True:
            result = ask(f"{path}{'&' if '?' in path else '?'}currentPage={page}&currentPageSize={size}")[0]
            if isinstance(result, list):
                return result
            found += result.get("data") or []
            if not result.get("data") or len(found) >= int(result.get("totalRows") or 0):
                return found
            page += 1

    api = f"/{info['omadacId']}/api/v2"
    result, got = ask(api + "/login", {"username": user, "password": password})
    headers.update({"Csrf-Token": result["token"], "Cookie": cookies(got)})
    view = {"nodes": [], "clients": []}
    try:
        for site in ask(api + "/users/current")[0]["privilege"]["sites"]:
            at = f"{api}/sites/{site['key']}"
            boxes = [b for b in rows(at + "/devices") if b.get("statusCategory", 1) == 1]
            try:
                tree = ask(at + "/topology")[0].get("topologyArray") or []
            except (OSError, ValueError, Unreadable):
                tree = []  # older controllers: who uses which access point is still known
            radios = {}
            for b in boxes:
                if b.get("type") == "ap":
                    try:
                        radios[b["mac"]] = ask(f"{at}/eaps/{b['mac']}")[0]
                    except (OSError, ValueError, Unreadable):
                        pass  # its place is in the tree, only the kind of its uplink is missing
            if tuple(int(n) for n in re.findall(r"\d+", info.get("controllerVer") or "0")[:2]) >= (6, 2):
                clients, page = [], 1
                while True:
                    result = ask(f"/openapi/v2/{info['omadacId']}/sites/{site['key']}/clients", {
                        "filters": {"active": True}, "sorts": {}, "hideHealthUnsupported": True, "scope": 1, "page": page, "pageSize": 500})[0]
                    clients += result.get("data") or []
                    if not result.get("data") or len(clients) >= int(result.get("totalRows") or 0):
                        break
                    page += 1
            else:
                clients = rows(at + "/clients?filters.active=true")
            part = omada_view(boxes, tree, radios, clients)
            view["nodes"] += part["nodes"]
            view["clients"] += part["clients"]
    finally:
        try:
            ask(api + "/logout", {})
        except (OSError, ValueError, Refused, Unreadable):
            pass
    return view


def omada_view(boxes, tree, radios, clients):
    places = {}  # mac -> (the box above it, its port)

    def walk(entries, above):
        for entry in entries:
            port = ((entry.get("wiredUpInfo") or {}).get("upLinkPort") or {}).get("port")
            places[norm_mac(entry.get("mac"))] = (above, port)
            walk(entry.get("successors") or [], norm_mac(entry.get("mac")))

    walk(tree, None)
    view = {"nodes": [], "clients": []}
    for b in boxes:
        mac = norm_mac(b.get("mac"))
        above, port = places.get(mac, (None, None))
        wireless = bool(radios.get(b.get("mac"), {}).get("wirelessLinked"))
        kind = {"gateway": "router", "ap": "ap"}.get(b.get("type"), "switch")
        view["nodes"].append({"mac": mac, "ip": b.get("ip"), "name": b.get("name") if norm_mac(b.get("name")) is None else None,
                              "model": b.get("showModel") or b.get("model"), "kind": kind, "base": kind == "router" and above is None, "parent": above,
                              "link": "wifi" if wireless else "wired" if port is not None else None,
                              "port": None if wireless or port is None else str(port)})
    for c in clients:
        wireless = bool(c.get("wireless"))
        at = c.get("apMac") if wireless else c.get("switchMac") or c.get("gatewayMac")
        port = None if wireless else c.get("port")
        view["clients"].append({"mac": norm_mac(c.get("mac")), "ip": c.get("ip"), "name": c.get("name") or c.get("hostName"), "at": norm_mac(at),
                                "link": "wifi" if wireless else "wired", "port": None if port is None else str(port),
                                "band": {0: "2.4GHz", 1: "5GHz", 2: "5GHz", 3: "6GHz"}.get(c.get("radioId")) if wireless else None})
    return view


# ---------------------------------------------------------------- reader: OpenWrt (each access point only knows its own devices)

def ubus(base, session, thing, method, values=None, timeout=20):
    body = {"jsonrpc": "2.0", "id": 1, "method": "call", "params": [session, thing, method, values or {}]}
    answer = ask_json(base + "/ubus", json.dumps(body), {"Content-Type": "application/json"}, timeout=timeout)[0]
    if "error" in answer:
        raise Unreadable(f"{thing} {method}: {answer['error'].get('message')}")
    code, *data = answer["result"]
    if code:
        raise (Refused if code == 6 else Unreadable)(f"{thing} {method}: {code}")
    return data[0] if data else {}


def openwrt_base(ip):
    def known(base):  # without a login the answer is "access denied", in this format
        question = {"jsonrpc": "2.0", "id": 1, "method": "call", "params": ["0" * 32, "session", "access", {}]}
        answer = ask_json(base + "/ubus", json.dumps(question), {"Content-Type": "application/json"}, timeout=3)[0]
        return answer.get("jsonrpc") == "2.0" and ("result" in answer or "error" in answer)
    return working_base((f"https://{ip}", f"http://{ip}"), known)


def openwrt_read(ip, user, password):
    base = openwrt_base(ip)
    if not base:
        raise Unreadable("no ubus")
    session = ubus(base, "0" * 32, "session", "login", {"username": user or "root", "password": password})["ubus_rpc_session"]

    def ask(thing, method, values=None):
        try:
            return ubus(base, session, thing, method, values)
        except (Unreadable, Refused):
            return None

    try:
        radios = ask("luci-rpc", "getWirelessDevices")
        radios = ask("network.wireless", "status") if radios is None else radios
        if radios is None:
            raise Unreadable("this user may not read the Wi-Fi state")
        air = []
        for radio in radios.values():
            for interface in radio.get("interfaces") or [] if isinstance(radio, dict) else []:
                name = {"device": interface.get("ifname")}
                if name["device"]:
                    stations = ask("iwinfo", "assoclist", name)
                    if stations is None:  # a slim build without iwinfo: the access point service knows them as well
                        known = (ask(f"hostapd.{name['device']}", "get_clients") or {}).get("clients") or {}
                        stations = {"results": [{"mac": mac} for mac in known]}
                    air.append((interface.get("config", {}).get("mode"), {"ifname": name["device"], **(ask("iwinfo", "info", name) or {})},
                                stations.get("results") or []))
        return openwrt_view(ip, ask("system", "board") or {}, air, ask("luci-rpc", "getHostHints") or {}, ask("luci-rpc", "getNetworkDevices") or {})
    finally:
        try:
            ask("session", "destroy", {"ubus_rpc_session": session})
        except (OSError, ValueError):
            pass


def band_of(frequency):
    """From MHz."""
    return None if not frequency else "2.4GHz" if frequency < 3000 else "5GHz" if frequency < 5925 else "6GHz"


def openwrt_view(ip, board, air, hints, network):
    own = {norm_mac(d.get("mac")) for d in network.values() if isinstance(d, dict)}
    node = {"ip": ip, "mac": None, "name": board.get("hostname") if board.get("hostname") != "OpenWrt" else None,
            "model": board.get("model"), "kind": "ap" if air else "router"}
    view, names = {"nodes": [node], "clients": []}, {}
    for address, hint in hints.items():
        names[norm_mac(address)] = (re.sub(r"\.(lan|local|home)$", "", hint.get("name") or ""), next(iter(hint.get("ipaddrs") or []), None))
    for mode, info, stations in air:
        radio = norm_mac(info.get("bssid")) or (mode == "ap" and norm_mac((network.get(info.get("ifname")) or {}).get("mac"))) or None
        band = band_of(info.get("frequency"))
        if mode == "sta":
            if radio:  # it is itself a guest of this access point
                node.update(parent=radio, link="wifi", band=band, kind="repeater")
            continue
        if mode != "ap":
            continue
        own.add(radio)
        for station in stations:
            mac = norm_mac(station.get("mac"))
            name, address = names.get(mac, (None, None))
            view["clients"].append({"mac": mac, "ip": address, "name": name, "at": radio, "link": "wifi", "band": band})
    node["macs"] = sorted(own - {None, node.get("parent")})
    view["names"] = {mac: name for mac, (name, _) in names.items() if mac and name}
    return view


# ---------------------------------------------------------------- reader: MikroTik RouterOS 7 (access points, switches, routers)

def mikrotik_base(ip):
    def known(base):
        try:
            ask_json(base + "/rest/system/identity", timeout=3)
            return False  # nobody gets in without a login
        except Refused as e:
            return "json" in e.headers.get("Content-Type", "") and "Basic" in e.headers.get("WWW-Authenticate", "")
    return working_base((f"https://{ip}", f"http://{ip}"), known)


def mikrotik_read(ip, user, password):
    base = mikrotik_base(ip)
    if not base:
        raise Unreadable("no REST interface")
    login = {"Authorization": "Basic " + base64.b64encode(f"{user or 'admin'}:{password}".encode()).decode()}

    def ask(menu):
        try:
            return ask_json(f"{base}/rest/{menu}", headers=login)[0]
        except urllib.error.HTTPError as e:
            if e.code in (400, 404, 500):
                return []  # this device does not have that menu
            raise

    return mikrotik_view(ip, {menu: ask(menu) for menu in (
        "system/identity", "system/resource", "interface/ethernet", "interface/ethernet/poe", "interface/bridge/host", "ip/dhcp-server/lease", "ip/arp",
        "interface/wifi", "interface/wifi/registration-table", "interface/wifi/capsman/remote-cap",
        "interface/wifiwave2", "interface/wifiwave2/registration-table", "interface/wifiwave2/capsman/remote-cap",
        "interface/wireless", "interface/wireless/registration-table",
        "caps-man/interface", "caps-man/registration-table", "caps-man/remote-cap")})


def mikrotik_view(ip, menus):
    rows = lambda *names: [row for name in names for row in menus.get(name) or [] if isinstance(row, dict)]
    band = lambda *texts: next((b for b in (bands(re.sub(r"\b([256])ghz", lambda m: {"2": "2.4"}.get(m[1], m[1]) + "ghz", str(t or ""), flags=re.I))
                                            for t in texts) if b), None)
    radios = {r.get("name"): r for r in rows("interface/wifi", "interface/wifiwave2", "interface/wireless", "caps-man/interface")}
    remote = rows("interface/wifi/capsman/remote-cap", "interface/wifiwave2/capsman/remote-cap", "caps-man/remote-cap")
    wires = rows("interface/ethernet")
    own = {norm_mac(w.get(field)) for w in wires for field in ("mac-address", "orig-mac-address")}
    if not remote:
        own |= {norm_mac(r.get(field)) for r in radios.values() for field in ("mac-address", "radio-mac")}
    own.discard(None)
    identity, resource = (menus.get(m) if isinstance(menus.get(m), dict) else {} for m in ("system/identity", "system/resource"))
    node = {"ip": ip, "mac": None, "macs": sorted(own), "name": identity.get("name") if identity.get("name") != "MikroTik" else None,
            "model": " ".join(t for t in ("MikroTik", resource.get("board-name")) if t), "kind": "ap" if radios else "switch"}
    view = {"nodes": [node], "clients": [], "names": {}}
    for cap in remote:
        address = re.match(r"\d+\.\d+\.\d+\.\d+", str(cap.get("address") or ""))
        view["nodes"].append({"mac": norm_mac(cap.get("base-mac")), "ip": address and address[0], "name": cap.get("identity"),
                              "model": cap.get("board-name") or cap.get("board"), "kind": "ap"})

    leases = {norm_mac(l.get("mac-address")): l for l in rows("ip/dhcp-server/lease")}
    addresses = {norm_mac(a.get("mac-address")): a.get("address") for a in rows("ip/arp")}
    for row in rows("interface/wifi/registration-table", "interface/wifiwave2/registration-table", "interface/wireless/registration-table",
                    "caps-man/registration-table"):
        mac, radio = norm_mac(row.get("mac-address")), radios.get(row.get("interface"), {})
        if not mac or mac in own:
            continue
        on = band(row.get("band"), radio.get("channel.band"), radio.get("band"), radio.get("channel.frequency") and band_of(int(re.sub(r"\D.*", "", str(radio["channel.frequency"])) or 0)))
        if row.get("ap") == "true" or str(radio.get("configuration.mode") or radio.get("mode") or "").startswith("station"):
            node.update(parent=mac, link="wifi", band=on)
            continue
        # A controller lists the devices of all its access points. The address of the radio tells them apart.
        at = norm_mac(radio.get("radio-mac")) or norm_mac(radio.get("mac-address")) or (None if remote else next(iter(sorted(own)), None))
        lease = leases.get(mac, {})
        view["clients"].append({"mac": mac, "ip": lease.get("address") or row.get("dhcp-address") or addresses.get(mac),
                                "name": lease.get("comment") or lease.get("host-name") or row.get("dhcp-hostname"), "at": at, "link": "wifi", "band": on})
    view["names"] = {mac: l.get("comment") or l.get("host-name") for mac, l in leases.items() if mac and (l.get("comment") or l.get("host-name"))}
    wired = {w.get("name") for w in wires}
    view["tables"] = [(ip, {"ports": {norm_mac(h.get("mac-address")): h["on-interface"] for h in rows("interface/bridge/host")
                                      if norm_mac(h.get("mac-address")) and h.get("local") != "true" and h.get("on-interface") in wired},
                            "poe": {p.get("name") for p in rows("interface/ethernet/poe") if p.get("poe-out-status") == "powered-on"}})]
    return view


# ---------------------------------------------------------------- reader: Keenetic

def keenetic_question(base):
    """(realm, challenge, cookie) of its login, or None."""
    try:
        ask_box(base + "/auth", timeout=4)
    except Refused as e:
        if e.headers.get("X-NDM-Challenge"):
            return e.headers["X-NDM-Realm"], e.headers["X-NDM-Challenge"], cookies(e.headers)
    return None


def keenetic_read(ip, user, password):
    base = working_base((f"http://{ip}", f"https://{ip}"), keenetic_question)
    if not base:
        raise Unreadable("no login")
    realm, challenge, cookie = keenetic_question(base)
    user = user or "admin"
    inner = hashlib.md5(f"{user}:{realm}:{password}".encode()).hexdigest()
    headers = {"Content-Type": "application/json", "Cookie": cookie}
    ask_box(base + "/auth", json.dumps({"login": user, "password": hashlib.sha256((challenge + inner).encode()).hexdigest()}), headers)
    hosts = ask_json(base + "/rci/show/ip/hotspot", headers=headers)[0]["host"]
    try:
        extenders = ask_json(base + "/rci/show/mws/member", headers=headers)[0]
    except urllib.error.HTTPError:
        extenders = []  # models without the mesh controller
    return keenetic_view(ip, hosts, extenders)


def keenetic_view(ip, hosts, extenders):
    band = lambda ap: {"0": "2.4GHz", "1": "5GHz", "2": "6GHz"}.get((re.match(r"WifiMaster(\d)", str(ap or "")) or [None, None])[1])
    extenders = extenders.get("member", []) if isinstance(extenders, dict) else extenders
    view = {"nodes": [{"ip": ip, "mac": None, "kind": "mesh_router" if extenders else "router", "base": True}], "clients": []}
    members = {}
    for e in extenders:
        members[e.get("cid")] = norm_mac(e.get("mac"))
        up = e.get("backhaul") or {}
        above = up.get("bridge")
        view["nodes"].append({"mac": norm_mac(e.get("mac")), "ip": e.get("ip"), "name": e.get("known-host"), "model": e.get("model"), "kind": "mesh_satellite",
                              "parent": "base" if above and above == up.get("root") else norm_mac(str(above or "").split(".", 1)[-1]),
                              "link": "wifi" if up.get("ap") else "wired" if up.get("uplink") else None, "band": band(up.get("ap"))})
    for h in hosts:
        if str(h.get("active")).lower() not in ("true", "yes"):
            continue
        behind, ap = h.get("mws") or {}, h.get("ap")
        at = members.get(behind.get("cid")) if behind else "base" if ap else None
        ap = behind.get("ap") or ap
        view["clients"].append({"mac": norm_mac(h.get("mac")), "ip": h.get("ip"), "name": h.get("name") or h.get("hostname"), "at": at,
                                "link": "wifi" if ap else None, "band": band(ap)})
    return view


# ---------------------------------------------------------------- reader: Xiaomi and Redmi routers

def xiaomi_known(base):
    return "graph" in ask_json(base + "/cgi-bin/luci/api/misystem/topo_graph", timeout=4)[0]


def xiaomi_read(ip, user, password):
    base = f"http://{ip}/cgi-bin/luci"
    try:
        newer = ask_json(base + "/api/xqsystem/init_info")[0].get("newEncryptMode")
    except (OSError, ValueError, Refused):
        newer = None
    sha = lambda text: (hashlib.sha256 if newer else hashlib.sha1)(text.encode()).hexdigest()
    nonce = f"0_02:00:00:00:00:01_{int(time.time())}_{secrets.randbelow(9000) + 1000}"
    form = {"username": "admin", "logtype": 2, "nonce": nonce, "password": sha(nonce + sha(password + "a2ffa5c9be07488bbb04a3a47d3c5f6a"))}
    answer = ask_json(base + "/api/xqsystem/login", urllib.parse.urlencode(form))[0]
    if not answer.get("token"):
        raise Refused
    inside = f"{base}/;stok={answer['token']}"
    try:
        return xiaomi_view(ip, ask_json(inside + "/api/misystem/devicelist")[0]["list"])
    finally:
        try:
            ask_box(inside + "/web/logout", timeout=5)
        except (OSError, Refused):
            pass


def xiaomi_view(ip, rows):
    view = {"nodes": [{"ip": ip, "mac": None, "kind": "mesh_router" if any(r.get("isap") for r in rows) else "router", "base": True}], "clients": []}
    for r in rows:
        if str(r.get("online", 1)) != "1":
            continue
        address = next((a.get("ip") for a in r.get("ip") or [] if isinstance(a, dict)), None)
        kind = str(r.get("type"))
        entry = {"mac": norm_mac(r.get("mac")), "ip": address, "name": r.get("name") or r.get("oname"),
                 "link": "wired" if kind == "0" else "wifi" if kind in "123" else None, "band": {"1": "2.4GHz", "2": "5GHz"}.get(kind)}
        above = norm_mac(r.get("parent")) or "base"
        if r.get("isap"):
            view["nodes"].append({**entry, "kind": "mesh_satellite", "parent": above})
        else:
            view["clients"].append({**entry, "at": above})
    return view


# ---------------------------------------------------------------- reader: Huawei and Honor mesh routers

def huawei_json(data):
    """Some answers are wrapped in "while(1); /* ... */"."""
    text = data.decode("utf-8", "replace")
    found = re.search(r"[\[{].*[\]}]", text, re.S)
    return json.loads(found.group(0) if found else text)


def huawei_page(base):
    data, headers = ask_box(base + "/html/index.html", timeout=4)
    found = {name: re.search(rf'name="{name}"\s+content="([^"]+)"', data.decode("utf-8", "replace")) for name in ("csrf_param", "csrf_token")}
    return all(found.values()) and ({name: m.group(1) for name, m in found.items()}, cookies(headers))


def huawei_proof(password, first, servernonce, salt, rounds):
    """The password itself is never sent, only the proof of knowing it (SCRAM)."""
    salted = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(rounds), 32)
    client = hmac.new(b"Client Key", salted, hashlib.sha256).digest()
    signature = hmac.new(f"{first},{servernonce},{servernonce}".encode(), hashlib.sha256(client).digest(), hashlib.sha256).digest()
    return bytes(a ^ b for a, b in zip(client, signature)).hex()


def huawei_read(ip, user, password):
    base = working_base((f"http://{ip}", f"https://{ip}"), huawei_page)
    if not base:
        raise Unreadable("no login")
    csrf, cookie = huawei_page(base)
    headers = {"Content-Type": "application/json;charset=UTF-8", "X-Requested-With": "XMLHttpRequest"}
    if cookie:
        headers["Cookie"] = cookie

    def ask(path, data=None):
        nonlocal csrf
        body = None if data is None else json.dumps({"csrf": csrf, "data": data})
        raw, got = ask_box(f"{base}/api/{path}", body, headers)
        if cookies(got):
            headers["Cookie"] = cookies(got)
        answer = huawei_json(raw)
        if isinstance(answer, dict) and answer.get("csrf_param"):
            csrf = {name: answer[name] for name in ("csrf_param", "csrf_token")}
        return answer

    first = secrets.token_hex(32)
    asked = ask("system/user_login_nonce", {"username": user or "admin", "firstnonce": first})
    if not asked.get("servernonce"):
        raise Unreadable("no login question")
    answer = ask("system/user_login_proof", {"clientproof": huawei_proof(password, first, asked["servernonce"], asked["salt"], asked["iterations"]),
                                             "finalnonce": asked["servernonce"]})
    if answer.get("err") or answer.get("errcode"):
        raise Refused
    try:
        return huawei_view(ip, ask("device/topology"), ask("system/HostInfo"))
    finally:
        try:
            ask("system/user_logout", {})
        except (OSError, ValueError, Refused):
            pass


def huawei_view(ip, tree, hosts):
    nodes, places = {}, {}

    def walk(entries, above):
        for entry in entries or []:
            mac = norm_mac(entry.get("MACAddress"))
            places[mac] = above
            if entry.get("HiLinkType") == "Device":
                nodes[mac] = above
                walk(entry.get("ConnectedDevices"), mac)

    walk(tree if isinstance(tree, list) else [tree], "base")
    view = {"nodes": [{"ip": ip, "mac": None, "kind": "mesh_router" if nodes else "router", "base": True}], "clients": []}
    for h in hosts:
        if h.get("Active") is False or str(h.get("Active")).lower() in ("0", "false"):
            continue
        mac, way = norm_mac(h.get("MACAddress")), str(h.get("InterfaceType") or "")
        wireless = re.search(r"ssid|wlan|wi-?fi|802\.11|(2\.4|[256]) ?g", way, re.I)
        entry = {"mac": mac, "ip": h.get("IPAddress"), "name": h.get("ActualName") or h.get("HostName"),
                 "link": "wifi" if wireless else "wired" if re.search("lan|ethernet", way, re.I) else None,
                 "band": bands(re.sub(r"(2\.4|5|6) ?g(hz)?", r"\1ghz", way, flags=re.I)) if wireless else None}
        if mac in nodes:
            view["nodes"].append({**entry, "kind": "mesh_satellite", "parent": nodes[mac]})
        else:
            view["clients"].append({**entry, "at": places.get(mac, "base")})
    return view


# ---------------------------------------------------------------- reader: Synology routers (SRM)

def synology_base(ip):
    return working_base((f"https://{ip}:8001/webapi", f"http://{ip}:8000/webapi"), lambda base: ask_json(
        base + "/query.cgi", "api=SYNO.API.Info&version=1&method=query&query=SYNO.Core.Network.NSM.Device", timeout=3)[0]["data"]["SYNO.Core.Network.NSM.Device"])


def synology_read(ip, user, password):
    base = synology_base(ip)
    if not base:
        raise Unreadable("no SRM")

    def ask(cgi, **form):
        answer = ask_json(f"{base}/{cgi}", urllib.parse.urlencode(form))[0]
        if not answer.get("success"):
            code = (answer.get("error") or {}).get("code")
            if code in (403, 404, 406):
                raise Unreadable("it wants a second factor: use a local account without one")
            raise (Refused if code in (400, 401, 402, 408, 409, 410) else Unreadable)(f"error {code}")
        return answer.get("data") or {}

    sid = ask("auth.cgi", api="SYNO.API.Auth", version=2, method="login", account=user, passwd=password, format="sid", session="netviz")["sid"]
    try:
        about = ask("query.cgi", api="SYNO.API.Info", version=1, method="query", query="SYNO.Core.Network.NSM.Device")
        newest = min(5, int(about["SYNO.Core.Network.NSM.Device"]["maxVersion"]))
        return synology_view(ip, ask("entry.cgi", api="SYNO.Core.Network.NSM.Device", version=newest, method="get", _sid=sid)["devices"])
    finally:
        try:
            ask("auth.cgi", api="SYNO.API.Auth", version=2, method="logout", session="netviz", _sid=sid)
        except (OSError, ValueError, Refused, Unreadable):
            pass


def synology_view(ip, rows):
    view = {"nodes": [{"ip": ip, "mac": None, "kind": "router", "base": True}], "clients": []}
    for r in rows:
        if r.get("is_online") is False:
            continue
        wireless = bool(r.get("is_wireless")) or r.get("connection") == "wifi"
        # The list gives mesh points a number and a name, but no address to recognise them by.
        here = str(r.get("mesh_node_id", 0)) == "0"
        if not here:
            note(f"{r.get('mesh_node_name') or 'A Synology mesh point'} has devices on it, but the router does not say which address it has. Hang those on it by hand.")
        view["clients"].append({"mac": norm_mac(r.get("mac")), "ip": r.get("ip_addr"), "name": r.get("hostname"), "at": "base" if here else None,
                                "link": "wifi" if wireless else "wired",
                                "band": {"2": "2.4GHz", "5": "5GHz", "6": "6GHz"}.get(str(r.get("band") or " ")[0]) if wireless else None})
    return view


# ---------------------------------------------------------------- reader: Ruckus Unleashed

def ruckus_login_page(ip):
    """(address of its login page) or None. A member sends us on to the access point that leads the group."""
    url = f"https://{ip}/"
    for _ in range(3):
        try:
            ask_box(url, timeout=4)
            return None
        except urllib.error.HTTPError as e:
            url = urllib.parse.urljoin(url, e.headers.get("Location") or "")
        if urllib.parse.urlsplit(url).scheme != "https" or not private(urllib.parse.urlsplit(url).hostname or ""):
            return None  # the password goes to this page, so it has to be on this network
        if re.search(r"/admin\d*/login\.jsp", url, re.I):
            return url.split("?")[0]
    return None


def ruckus_read(ip, user, password):
    page = ruckus_login_page(ip)
    if not page:
        raise Unreadable("no login page")
    where = page.rsplit("/", 1)[0]
    try:
        ask_box(page + "?" + urllib.parse.urlencode({"username": user, "password": password, "ok": "Log In"}))
        raise Refused  # the login page again
    except urllib.error.HTTPError as e:
        if e.code not in (301, 302, 303, 307):
            raise
        headers = {"Content-Type": "text/xml", "Cookie": cookies(e.headers)}
        token = e.headers.get("HTTP_X_CSRF_TOKEN")
    if not token:
        try:
            token = (re.search(r"[A-Za-z0-9]{10,}", ask_box(where + "/_csrfTokenVar.jsp", headers=headers)[0].decode("utf-8", "replace").split("=")[-1]) or [None])[0]
        except (OSError, Refused):
            token = None
    if token:
        headers["X-CSRF-Token"] = token

    def ask(what):
        body = f"<ajax-request action='getstat' comp='stamgr' enable-gzip='0'><{what} LEVEL='1' /></ajax-request>"
        return [dict(e.attrib) for e in ET.fromstring(ask_box(where + "/_cmdstat.jsp", body, headers)[0]).iter(what) if e.get("mac")]

    return ruckus_view(ask("ap"), ask("client"))


def ruckus_view(boxes, clients):
    view = {"nodes": [], "clients": []}
    for b in boxes:
        view["nodes"].append({"mac": norm_mac(b.get("mac")), "ip": b.get("ip"), "name": b.get("devname") or b.get("ap-name"), "model": b.get("model"), "kind": "ap"})
    for c in clients:
        radio = str(c.get("radio-type") or c.get("radio-band") or "")
        view["clients"].append({"mac": norm_mac(c.get("mac")), "ip": c.get("ip"), "name": c.get("hostname"), "at": norm_mac(c.get("ap")), "link": "wifi",
                                "band": bands(re.sub(r"(2\.4|5|6) ?g(hz)?", r"\1ghz", radio, flags=re.I))})
    return view


# ---------------------------------------------------------------- reader: SNMP (managed switches, routers)

def ber(tag, value):
    size = len(value)
    length = bytes([size]) if size < 128 else bytes([0x80 | ((size.bit_length() + 7) // 8)]) + size.to_bytes((size.bit_length() + 7) // 8, "big")
    return bytes([tag]) + length + value


def ber_int(n):
    return ber(2, n.to_bytes(max(1, (n.bit_length() + 8) // 8), "big"))


def ber_oid(oid):
    parts = [int(p) for p in oid.split(".")]
    out = bytearray([parts[0] * 40 + parts[1]])
    for part in parts[2:]:
        chunk = [part & 0x7F]
        while part > 127:
            part >>= 7
            chunk.append(0x80 | (part & 0x7F))
        out.extend(reversed(chunk))
    return ber(6, bytes(out))


def ber_read(data, at=0):
    tag, size, at = data[at], data[at + 1], at + 2
    if size & 0x80:
        count = size & 0x7F
        size, at = int.from_bytes(data[at:at + count], "big"), at + count
    return tag, data[at:at + size], at + size


def ber_items(data):
    at = 0
    while at < len(data):
        tag, value, at = ber_read(data, at)
        yield tag, value


def oid_text(value):
    parts, number = [value[0] // 40, value[0] % 40], 0
    for byte in value[1:]:
        number = (number << 7) | (byte & 0x7F)
        if not byte & 0x80:
            parts.append(number)
            number = 0
    return ".".join(map(str, parts))


def snmp_walk(ip, community, root, limit=4000, port=161):
    """[(oid suffix, raw value)] below root. SNMP v2c GETNEXT, read only."""
    rows, oid = [], root
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(1.5)
        for request in range(1, limit + 1):
            pdu = ber(0xA1, ber_int(request) + ber_int(0) + ber_int(0) + ber(0x30, ber(0x30, ber_oid(oid) + ber(5, b""))))
            try:
                s.sendto(ber(0x30, ber_int(1) + ber(4, community.encode()) + pdu), (ip, port))
                message = ber_read(s.recv(65535))[1]
                response = list(ber_items(message))[2][1]
                bindings = list(ber_items(response))[3][1]
                (_, name), (tag, value) = list(ber_items(ber_read(bindings)[1]))[:2]
            except (OSError, IndexError, ValueError):
                break
            following = oid_text(name)
            # The walk ends when the agent leaves the table, or does not move forward.
            if not following.startswith(root + ".") or following == oid or tag >= 0x80:
                break
            rows.append((following[len(root) + 1:], value))
            oid = following
    return rows


def snmp_read(ip, community, port=161):
    """What one switch or router knows: its name, the MACs behind each port, its neighbours, PoE and the addresses it has seen."""
    name = snmp_walk(ip, community, "1.3.6.1.2.1.1", 12, port)
    if not name:
        return None
    number = lambda value: int.from_bytes(value, "big")
    walk = lambda oid: snmp_walk(ip, community, oid, port=port)
    hex_mac = lambda value: ":".join(f"{b:02x}" for b in value)
    system = {suffix: value for suffix, value in name}
    ports = {}
    for suffix, value in walk("1.3.6.1.2.1.17.4.3.1.2"):
        ports[hex_mac(int(x) for x in suffix.split(".")[-6:])] = number(value)
    for suffix, value in walk("1.3.6.1.2.1.17.7.1.2.2.1.2"):  # per VLAN
        ports.setdefault(hex_mac(int(x) for x in suffix.split(".")[-6:]), number(value))
    arp = {}
    for suffix, value in walk("1.3.6.1.2.1.4.22.1.2"):
        address = ".".join(suffix.split(".")[-4:])
        if private(address) and len(value) == 6:
            arp[address] = hex_mac(value)
    # What is plugged straight into a port and says so itself (LLDP): access points, switches, phones.
    names = {suffix: value.decode("utf-8", "replace") for suffix, value in walk("1.0.8802.1.1.2.1.4.1.1.9")}
    beside = {}
    for suffix, value in walk("1.0.8802.1.1.2.1.4.1.1.5"):
        if len(value) == 6 and norm_mac(hex_mac(value)):
            beside[norm_mac(hex_mac(value))] = {"port": int(suffix.split(".")[1]), "name": names.get(suffix)}
    index = {int(suffix): number(value) for suffix, value in walk("1.3.6.1.2.1.17.1.4.1.2")}
    labels = {int(suffix): value.decode("latin1") for suffix, value in walk("1.3.6.1.2.1.31.1.1.1.1")}
    poe = {int(suffix.split(".")[-1]) for suffix, value in walk("1.3.6.1.2.1.105.1.1.1.6") if number(value) == 3}
    return {"name": system.get("5.0", b"").decode("latin1"), "descr": system.get("1.0", b"").decode("latin1"), "ports": ports, "arp": arp,
            "beside": beside, "labels": {p: labels[i] for p, i in index.items() if labels.get(i)}, "poe": poe}


# ---- eero: the only maker whose boxes say nothing at home. The answer is in the owner's account on eero's servers. ----

EERO = "https://api-user.e2ro.com"


def eero_ask(path, token=None, form=None):
    """One question to eero's servers. Unlike a box at home they have a real certificate, so it is checked."""
    headers = {"User-Agent": "netviz-scan", "Accept": "application/json"}
    if token:
        headers.update({"X-User-Token": token, "Cookie": f"s={token}"})
    body = None if form is None else urllib.parse.urlencode(form).encode()
    request = urllib.request.Request(EERO + path, body, headers)
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=20) as r:
            return json.loads(r.read().decode("utf-8", "replace")).get("data")
    except urllib.error.HTTPError as e:
        if e.code in (400, 401, 403, 404):
            raise Refused() from None
        raise


def eero_rows(data):
    """A list, or the same list wrapped in {count, data}."""
    return [row for row in (data.get("data") if isinstance(data, dict) else data) or [] if isinstance(row, dict)]


def eero_read(token, macs):
    """The view of the network this computer is on. An account can hold more than one, and the others are not read."""
    account = eero_ask("/2.2/account", token)
    for network in eero_rows(account.get("networks")):
        url = network.get("url") or ""
        if not re.fullmatch(r"/[\d.]+/networks/\w+", url):
            continue
        boxes = eero_rows(eero_ask(f"{url}/eeros", token))
        if any(norm_mac(m) in macs for b in boxes for m in [b.get("mac_address"), *(b.get("ethernet_addresses") or [])] if m):
            return eero_view(boxes, eero_rows(eero_ask(f"{url}/devices", token)))
    raise Unreadable("no network in this account has the eeros found here")


def eero_view(boxes, clients):
    def place(box):
        where = box.get("location")
        return where.get("name") if isinstance(where, dict) else where

    def which(hint):
        """The box a hint means: by its address in the account, its serial number, or a name only one box has."""
        hint = hint if isinstance(hint, dict) else {}
        for field, other in (("url", "url"), ("serial", "serial"), ("serial_number", "serial")):
            found = [i for i, b in enumerate(boxes) if hint.get(field) and b.get(other) == hint[field]]
            if found:
                return found[0]
        name = hint.get("location") or hint.get("name") or hint.get("display_name")
        found = [i for i, b in enumerate(boxes) if name and place(b) == name]
        return found[0] if len(found) == 1 else None

    boxes = [b for b in boxes if b.get("heartbeat_ok") is not False and norm_mac(b.get("mac_address"))]
    above, cables = {}, {i: set() for i in range(len(boxes))}
    for i, box in enumerate(boxes):
        up = which(box.get("wireless_upstream_node"))
        if up not in (None, i) and not box.get("gateway"):
            above[i] = (up, "wifi")
        for socket_ in (box.get("ethernet_status") or {}).get("statuses") or []:
            next_to = socket_.get("neighbor") or {}
            other = which(next_to.get("metadata")) if next_to.get("type") == "EERO" else None
            if other not in (None, i):
                cables[i].add(other)
                cables[other].add(i)
    # A cable joins two boxes but does not say which is the upper one. Following the cables from the gateway does.
    queue = [i for i, box in enumerate(boxes) if box.get("gateway")] + list(above)
    reached = set(queue)
    for i in queue:
        for other in sorted(cables[i] - reached):
            above[other] = (i, "wired")
            reached.add(other)
            queue.append(other)

    address = lambda i: None if i is None else norm_mac(boxes[i]["mac_address"])
    view = {"nodes": [], "clients": []}
    for i, box in enumerate(boxes):
        up, link = above.get(i, (None, None))
        kind = str(box.get("connection_type") or "").lower()
        link = link or ("wifi" if kind == "wireless" else "wired" if kind == "wired" else None)
        view["nodes"].append({"mac": address(i), "macs": [m for m in map(norm_mac, [*(box.get("ethernet_addresses") or []), *(box.get("wifi_bssids") or [])]) if m],
                              "ip": box.get("ip_address"), "name": place(box), "model": box.get("model"), "kind": "mesh_router" if box.get("gateway") else "mesh_satellite",
                              "base": bool(box.get("gateway")), "parent": address(up), "link": None if box.get("gateway") else link})
    for c in clients:
        if not c.get("connected"):
            continue
        kind = str(c.get("connection_type") or "").lower()
        wifi = kind == "wireless" or (kind != "wired" and c.get("wireless") is True)
        link = "wifi" if wifi else "wired" if kind == "wired" or c.get("wireless") is False else None
        radio = c.get("interface") or {}
        view["clients"].append({"mac": norm_mac(c.get("mac")), "ip": c.get("ip"), "name": c.get("nickname") or c.get("hostname"),
                                "type": c.get("device_type"), "at": address(which(c.get("source"))), "link": link,
                                "band": eero_band(radio.get("frequency"), radio.get("frequency_unit")) if wifi else None})
    return view


def eero_band(number, unit):
    try:
        ghz = float(number) / (1000 if str(unit).lower() == "mhz" else 1)
    except (TypeError, ValueError):
        return None
    return "2.4GHz" if 2 <= ghz < 3 else "5GHz" if 4.9 <= ghz < 5.925 else "6GHz" if 5.925 <= ghz < 7.2 else None


def ask_eero(say, macs):
    """Signs in with a code that eero sends, reads once and signs out. Nothing is asked before the owner agrees."""
    who = input("Email or phone number (+43...) of your eero account (Enter to skip): ").strip()
    if not who:
        return None
    token = None
    try:
        pending = (eero_ask("/2.2/login", form={"login": who}) or {}).get("user_token")
        if not pending:
            raise Unreadable("no sign-in was started")
        for attempt in range(2):
            code = input("Code that eero sent you (Enter to skip): ").strip()
            if not code:
                return None
            try:
                eero_ask("/2.2/login/verify", pending, {"code": code})
                token = pending
                break
            except Refused:
                say("That code was not accepted." + (" Try once more." if attempt == 0 else " Drawing without it."))
        return eero_read(token, macs) if token else None
    except Refused:
        say("eero did not accept that account. Accounts that sign in with Amazon do not work here. Drawing without it.")
    except Exception as e:  # not an official interface, so it can change at any time
        say(f"eero could not be read ({type(e).__name__}: {e}). Drawing without it.")
        note("eero could not be read: its servers answered in a way the scan does not know, or were out of reach.")
    finally:
        if token:
            try:
                eero_ask("/2.2/logout", token, {})
            except (Refused, OSError, ValueError, AttributeError):
                say("Signing out of eero did not work. You can end the session in the eero app.")
    return None


# ---------------------------------------------------------------- Livebox (Orange, Sosh)

def livebox_call(ip, service, method, parameters=None, headers=None, timeout=20):
    """(answer, headers) of one call. Newer firmware wraps the answer once more in "result"."""
    body = json.dumps({"service": service, "method": method, "parameters": parameters or {}})
    data, got = ask_box(f"http://{ip}/ws", body, {"Accept": "*/*", "Content-Type": "application/x-sah-ws-4-call+json; charset=UTF-8", **(headers or {})},
                        timeout=timeout)
    answer = json.loads(re.sub(r"\[\s*,\s*\]", "[]", data.decode("utf-8", "replace")))  # it writes an empty list as [,]
    return (answer["result"] if isinstance(answer.get("result"), dict) else answer), got


def livebox_answers(ip):
    """Asked without signing in, so it does not count as a wrong password."""
    try:
        answer, _ = livebox_call(ip, "sysbus.DeviceInfo", "get", timeout=3)
    except Refused:
        return False
    return "status" in answer or any("error" in e for e in answer.get("errors") or [])


def livebox_read(ip, _, password):
    app = "netviz-scan"
    answer, got = livebox_call(ip, "sah.Device.Information", "createContext", {"applicationName": app, "username": "admin", "password": password},
                               {"Authorization": "X-Sah-Login", "Content-Type": "application/x-sah-ws-4-call+json"})
    context = (answer.get("data") or {}).get("contextID")
    if not context:
        raise Refused()
    headers = {"Authorization": f"X-Sah {context}", "X-Context": context, "Cookie": cookies(got)}
    try:
        # It measures before it answers, which takes longer the more devices there are.
        answer, _ = livebox_call(ip, "sysbus.TopologyDiagnostics", "buildTopology", {"SendXmlFile": "false"}, headers, timeout=90)
    finally:
        try:
            livebox_call(ip, "sysbus.sah.Device.Information", "releaseContext", {"applicationName": app}, headers)
        except (Refused, OSError, ValueError, AttributeError):
            pass  # the session ends by itself
    tree = answer.get("status") or answer.get("data")
    if not isinstance(tree, list) or not tree:
        raise Unreadable("no topology")
    return livebox_view(tree, ip)


def livebox_view(tree, ip):
    """Devices hang on interfaces and interfaces on devices, in turns. A device with sockets or radios of its own is a
    repeater."""
    view = {"nodes": [{"ip": ip, "kind": "router", "base": True}], "clients": [], "tables": []}
    ports = {}

    def walk(item, at, link, band, port):
        for child in item.get("Children") or []:
            tags, name = str(child.get("Tags") or "").split(), child.get("Name")
            if "voice" in tags:
                continue
            if "interface" in tags:
                if "vap" in tags:
                    walk(child, at, "wifi", bands(child.get("OperatingFrequencyBand")), None)
                elif "eth" in tags:
                    walk(child, at, "wired", None, name or child.get("Key"))
                else:  # a bridge or the guest network: the real interfaces are below it
                    walk(child, at, link, band, port)
                continue
            mac = norm_mac(child.get("PhysAddress") or child.get("Key"))
            if "physical" not in tags or not mac:
                walk(child, at, link, band, port)
                continue
            own = [i for i in child.get("Children") or [] if {"eth", "vap", "interface"} & set(str(i.get("Tags") or "").split())]
            if child.get("Active") is False and not own:
                continue
            entry = {"mac": mac, "ip": child.get("IPAddress"), "name": name, "link": link, "band": band, "port": port}
            if own:
                view["nodes"].append({**entry, "kind": "repeater", "model": child.get("ModelName"), "parent": at})
            else:
                view["clients"].append({**entry, "type": child.get("DeviceType"), "at": at})
            if at == "base" and port:
                ports[mac] = port
            walk(child, mac, None, None, None)

    for root in tree:
        walk(root, "base", None, None, None)
    if ports:
        view["tables"].append((ip, {"ports": ports}))
    return view


# ---------------------------------------------------------------- Freebox

FREEBOX_APP = {"app_id": "at.woofi.netviz-scan", "app_version": "1"}


def freebox_base(ip):
    return working_base((f"http://{ip}",), lambda base: ask_json(base + "/api_version", timeout=3)[0]["api_base_url"])


def freebox_ask(api, path, body=None, session=None):
    headers = {"Content-Type": "application/json", **({"X-Fbx-App-Auth": session} if session else {})}
    try:
        answer, _ = ask_json(api + path, None if body is None else json.dumps(body), headers)
    except Refused as refused:
        try:
            answer = json.loads(refused.body)
        except ValueError:
            raise refused from None
    if not answer.get("success"):
        raise Unreadable(answer.get("error_code") or "no success")
    return answer.get("result")


def ask_freebox(system, say):
    """Asks the Freebox for access. The owner allows it on the box itself, so there is no password to type."""
    ip = system["ips"][0]
    if input("Ask the Freebox for access now? Type y, then confirm on the box (Enter to skip): ").strip().lower() not in ("y", "yes", "j", "ja", "o", "oui"):
        return None
    session = api = None
    try:
        base = freebox_base(ip)
        about = ask_json(base + "/api_version")[0]
        api = f"{base}{about['api_base_url']}v{str(about['api_version']).split('.')[0]}/"
        pairing = freebox_ask(api, "login/authorize/", {**FREEBOX_APP, "app_name": "NetViz scan", "device_name": socket.gethostname()})
        say("Now confirm on the Freebox: press the arrow or the tick on its display, or the button it shows. I wait 90 seconds.")
        state = "pending"
        for _ in range(45):
            state = freebox_ask(api, f"login/authorize/{pairing['track_id']}")["status"]
            if state != "pending":
                break
            time.sleep(2)
        if state != "granted":
            say("The Freebox did not allow it. Drawing without it.")
            return None
        challenge = freebox_ask(api, "login/")["challenge"]
        proof = hmac.new(pairing["app_token"].encode(), challenge.encode(), "sha1").hexdigest()
        session = freebox_ask(api, "login/session/", {**FREEBOX_APP, "password": proof})["session_token"]
        hosts = list(freebox_ask(api, "lan/browser/pub/", session=session) or [])
        for path, into in (("lan/browser/wifiguest/", hosts), ("repeater/", repeaters := [])):
            try:  # older boxes have neither
                into += freebox_ask(api, path, session=session) or []
            except (Refused, Unreadable, OSError, ValueError):
                pass
        note("The Freebox keeps an entry \"NetViz scan\" for the access you gave. You can delete it in Freebox OS under access management, applications.")
        return freebox_view(hosts, repeaters, ip)
    except Exception as e:  # firmware we have never seen can answer with anything at all
        say(f"The Freebox could not be read ({type(e).__name__}: {e}). Drawing without it.")
        note("The Freebox could not be read: it answered in a way the scan does not know yet.")
    finally:
        if session:
            try:
                freebox_ask(api, "login/logout/", {}, session)
            except (Refused, Unreadable, OSError, ValueError, AttributeError):
                pass  # the session ends by itself
    return None


def freebox_view(hosts, repeaters, ip):
    def place(host):
        """Where a device is connected: {at, link, band}. Older boxes do not say, then it stays a guess."""
        point = host.get("access_point") or {}
        kind, link = point.get("type"), {"wifi": "wifi", "ethernet": "wired"}.get(point.get("connectivity_type"))
        band = {"2d4g": "2.4GHz", "5g": "5GHz", "6g": "6GHz"}.get(str((point.get("wifi_information") or {}).get("band")).lower())
        return {"at": "base" if kind == "gateway" else norm_mac(point.get("mac")) if kind == "repeater" else None, "link": link,
                "band": band if link == "wifi" else None}

    def address(host):
        inside = host.get("l2ident") or {}
        return norm_mac(inside.get("id")) if inside.get("type", "mac_address") == "mac_address" else None

    hosts = [h for h in hosts if h.get("active") is not False and h.get("reachable") is not False and address(h)]
    listed = {address(h): h for h in hosts}
    boxes = {norm_mac(r.get("main_mac")): r for r in repeaters}
    for host in hosts:  # a repeater that only shows up because somebody uses it
        at = place(host)["at"]
        if at not in (None, "base") and not near_box({m: [m] for m in boxes if m}, at):
            boxes[at] = {}
    view = {"nodes": [{"ip": ip, "kind": "router", "base": True}], "clients": []}
    for mac, box in boxes.items():
        if not mac:
            continue
        host = listed.get(mac, {})
        where = place(host)
        view["nodes"].append({"mac": mac, "ip": ipv4_of(host), "name": box.get("name") or host.get("primary_name"), "model": box.get("model"),
                              "kind": "repeater", "parent": where["at"], "link": where["link"], "band": where["band"]})
    for mac, host in listed.items():
        if mac not in boxes:
            view["clients"].append({"mac": mac, "ip": ipv4_of(host), "name": host.get("primary_name"), "type": host.get("host_type"), **place(host)})
    return view


def ipv4_of(host):
    return next((c.get("addr") for c in host.get("l3connectivities") or [] if c.get("af") == "ipv4" and c.get("active") is not False), None)


# ---------------------------------------------------------------- Sagemcom (many providers, often without the name on it)

SAGEMCOM_OTHER_WAY = set()  # boxes that refused the first way to sign in


def sagemcom_send(base, request, timeout=20):
    body = urllib.parse.urlencode({"req": json.dumps({"request": request}, separators=(",", ":"))})
    return ask_json(base + "/cgi/json-req", body, timeout=timeout)[0]["reply"]


def sagemcom_old(base):
    """An empty question without a session. It answers with an error in its own format."""
    return "error" in sagemcom_send(base, {"id": 0, "session-id": 0, "priority": False, "actions": [], "cnonce": 1, "auth-key": ""}, 3)


def sagemcom_new(base):
    """Newer firmware: this list needs a password, and an address that does not exist is not found."""
    try:
        ask_box(base + "/api/v1/home", timeout=3)
        return False
    except Refused:
        pass
    try:
        ask_box(base + "/api/v1/netviz-not-there", timeout=3)
    except urllib.error.HTTPError as e:
        return e.code == 404
    except Refused:
        pass
    return False


def sagemcom_base(ip):
    bases = (f"http://{ip}", f"https://{ip}")
    return working_base(bases, sagemcom_old) or working_base(bases, sagemcom_new)


class Sagemcom:
    """One session. Every request is signed with a hash of the password, which method depends on the firmware."""

    def __init__(self, base, user, password, method):
        self.base, self.user, self.method = base, user, method
        self.secret = self.hash(password)
        self.session, self.nonce, self.count, self.fixed = 0, "", -1, False

    def hash(self, text):
        return hashlib.new(self.method, text.encode()).hexdigest()

    def ask(self, action, priority=False, timeout=20):
        self.count += 1
        cnonce = secrets.randbelow(500000)
        number, nonce = (0, "") if self.fixed else (self.count, self.nonce)
        credential = self.hash(f"{self.user}:{nonce}:{self.secret}")
        request = {"id": self.count, "session-id": self.session, "priority": priority, "actions": [{"id": 0, **action}], "cnonce": cnonce,
                   "auth-key": self.hash(f"{credential}:{number}:{cnonce}:JSON:/cgi/json-req")}
        reply = sagemcom_send(self.base, request, timeout)
        problems = [str((reply.get("error") or {}).get("description"))]
        actions = reply.get("actions") or [{}]
        problems.append(str((actions[0].get("error") or {}).get("description")))
        for problem in problems:
            if problem == "XMO_AUTHENTICATION_ERR":
                raise Refused()
            if problem.startswith("XMO_") and problem not in ("XMO_REQUEST_NO_ERR", "XMO_NO_ERR", "XMO_REQUEST_ACTION_ERR"):
                raise Unreadable(problem)
        return ((actions[0].get("callbacks") or [{}])[0]).get("parameters") or {}

    def sign_in(self):
        options = {"nss": [{"name": "gtw", "uri": "http://sagemcom.com/gateway-data"}], "language": "ident",
                   "context-flags": {"get-content-name": True, "local-time": True}, "capability-depth": 2,
                   "capability-flags": {"name": True, "default-value": False, "restriction": True, "description": False},
                   "time-format": "ISO_8601", "write-only-string": "_XMO_WRITE_ONLY_", "undefined-write-only-string": "_XMO_UNDEFINED_WRITE_ONLY_"}
        got = self.ask({"method": "logIn", "parameters": {"user": self.user, "persistent": True, "session-options": options}}, True, 10)
        if "id" not in got or "nonce" not in got:
            raise Unreadable("no session")
        self.session, self.nonce = int(got["id"]), str(got["nonce"])

    def value(self, path):
        action = {"method": "getValue", "xpath": urllib.parse.quote(path, "/=[]'@\""), "options": {}}
        try:
            return self.ask(action).get("value")
        except (Refused, Unreadable):
            if self.fixed or self.method != "md5":
                raise
            self.fixed = True  # some firmware signs every request like the first one
            return self.ask(action).get("value")


def sagemcom_read(ip, user, password):
    base = working_base((f"http://{ip}", f"https://{ip}"), sagemcom_old)
    if not base:
        return sagemcom_read_new(ip, user, password)
    # A wrong password and the wrong method can look the same, and a few wrong tries lock the router. So each password
    # is refused once at most, and the next one is tried the other way.
    methods = ("sha512", "md5") if ip in SAGEMCOM_OTHER_WAY else ("md5", "sha512")
    for method in methods:
        box = Sagemcom(base, user, password, method)
        try:
            box.sign_in()
            break
        except Refused:
            if ip not in SAGEMCOM_OTHER_WAY:
                print("This router knows two ways to sign in. If you are sure the password is right, type it again and I use the other way.", file=sys.stderr)
            SAGEMCOM_OTHER_WAY.symmetric_difference_update({ip})
            raise
        except TimeoutError:  # the wrong method is often not answered at all
            continue
        except urllib.error.URLError as e:
            if not isinstance(e.reason, TimeoutError):
                raise
    else:
        raise Unreadable("no answer to the sign-in")
    try:
        hosts = box.value("Device/Hosts/Hosts")
    finally:
        try:
            box.ask({"method": "logOut"})
        except (Refused, Unreadable, OSError, ValueError, KeyError):
            pass  # the session ends by itself
    if isinstance(hosts, dict):
        hosts = hosts.get("Hosts") or hosts.get("Host")
    if not isinstance(hosts, list):
        raise Unreadable("no list of devices")
    return sagemcom_view(hosts, ip)


def sagemcom_read_new(ip, user, password):
    base = working_base((f"http://{ip}", f"https://{ip}"), sagemcom_new)
    if not base:
        raise Unreadable("no known interface")
    _, got = ask_box(base + "/api/v1/login", urllib.parse.urlencode({"login": user, "password": password}))
    headers = {"Cookie": cookies(got)}
    try:
        home = ask_json(base + "/api/v1/home", headers=headers)[0]
        home = (home[0] if home else {}) if isinstance(home, list) else home
        hosts = [{"InterfaceType": kind, **h} for key, kind in (("wirelessListDevice", "WiFi"), ("ethernetListDevice", "Ethernet"))
                 for h in home.get(key) or []]
        if not hosts:
            more = ask_json(base + "/api/v1/hosts", headers=headers)[0]
            hosts = more if isinstance(more, list) else next((more[k] for k in ("hosts", "Hosts", "list", "listDevice", "list_device") if more.get(k)), [])
    finally:
        try:
            ask_box(base + "/api/v1/logout", "_=", headers)
        except (Refused, OSError, ValueError):
            pass  # the session ends by itself
    if not hosts:
        raise Unreadable("no list of devices")
    return sagemcom_view(hosts, ip)


def sagemcom_view(hosts, ip):
    """It knows its own radios and sockets, but nothing about other access points. A device on its home Wi-Fi is on the
    router itself. The Wi-Fi between it and its repeaters has an own name (..._BH), and behind that we cannot see."""
    view, ports = {"nodes": [{"ip": ip, "kind": "router", "base": True}], "clients": [], "tables": []}, {}
    for raw in hosts:
        host = {re.sub(r"[^a-z]", "", str(k).lower()): v for k, v in raw.items()}  # the two interfaces spell them differently
        get = lambda *names: next((host[n] for n in names if host.get(n)), None)
        mac = norm_mac(str(get("physaddress", "macaddress", "mac") or ""))
        if not mac or str(host.get("active", True)).lower() in ("false", "0"):
            continue
        layer, radio = str(get("layerinterface") or ""), str(get("associateddevice") or "")
        kind = str(get("interfacetype", "linktype") or "").lower()
        wifi = "wifi" in layer.lower() or "wifi" in kind or "wi-fi" in kind
        wired = not wifi and ("ethernet" in layer.lower() or "ethernet" in kind)
        point = re.search(r"AccessPoint\[@?(?:Alias|uid)?=?'?([^'\]]+)", radio)
        here = wifi and bool(point) and not point[1].upper().endswith("_BH")
        socket_ = re.search(r"Interface\[(?:@?\w+=)?'?([^'\]]+)", layer) if wired else None
        band = re.search(r"RADIO(2|5|6)G", layer.upper())
        view["clients"].append({
            "mac": mac, "ip": get("ipaddress"), "name": get("userfriendlyname", "userhostname", "hostname", "friendlyname", "name"),
            "type": get("detecteddevicetype", "devicetype"), "at": "base" if here else None, "link": "wifi" if wifi else "wired" if wired else None,
            "band": {"2": "2.4GHz", "5": "5GHz", "6": "6GHz"}[band[1]] if wifi and band else None})
        if socket_:
            ports[mac] = re.sub(r"^PHY", "LAN ", socket_[1])
    if ports:
        view["tables"].append((ip, {"ports": ports}))
    return view


# ---------------------------------------------------------------- Vodafone (four kinds of router with one name)
#
# All four only say whether a device is on Wi-Fi or on a cable. The place stays a guess, the connection is measured.

BROWSER = {"X-Requested-With": "XMLHttpRequest", "Accept-Language": "en-GB,en;q=0.5", "User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"}


def vodafone_text(url, body=None, headers=None, timeout=20):
    data, got = ask_box(url, urllib.parse.urlencode(body) if isinstance(body, dict) else body, {**BROWSER, "Referer": url.split("/", 3)[0] + "//" + url.split("/")[2] + "/", **(headers or {})}, timeout=timeout)
    return data.decode("utf-8", "replace"), got


def vodafone_json(*args, **options):
    return json.loads(vodafone_text(*args, **options)[0])


@functools.lru_cache(maxsize=None)
def vodafone_kind(base):
    """The reader for this kind of router, found with one question each that needs no password."""
    for read, knows in (
            (vodafone_technicolor, lambda: vodafone_json(base + "/api/v1/login_conf", timeout=3)["data"]["ModelName"]),
            (vodafone_ultrahub, lambda: "X_VODAFONE_ServiceStatus_1" in vodafone_json(base + "/api/config/details.jst?X_INTERNAL_FIELDS=X_VODAFONE_ServiceStatus_1", timeout=3)),
            (vodafone_sercomm, lambda: "var csrf_token = " in vodafone_text(base + "/login.html", timeout=3)[0]),
            (vodafone_homeware, lambda: "status" in vodafone_json(base + "/login.lp?getSessionStatus=true", timeout=3))):
        try:
            if knows():
                return read
        except (Refused, OSError, ValueError, KeyError, TypeError):
            continue
    return None


def vodafone_base(ip):
    return working_base((f"https://{ip}", f"http://{ip}"), vodafone_kind)


def vodafone_read(ip, user, password):
    base = vodafone_base(ip)
    if not base:
        raise Unreadable("no known interface")
    clients = [c for c in vodafone_kind(base)(base, user, password) if c["mac"]]
    note("A Vodafone router only says whether a device uses Wi-Fi or a cable, not which access point. Hang devices on your extenders by hand: the next scan keeps that.")
    nodes = [{**c, "kind": "repeater", "parent": None} for c in clients if c.pop("extender", False)]
    return {"nodes": [{"ip": ip, "kind": "router", "base": True}, *nodes], "clients": clients}


def vodafone_device(mac, ip, name, wifi, type_=None, band=None, at=None):
    return {"mac": norm_mac(mac), "ip": ip or None, "name": name, "type": type_, "link": "wifi" if wifi else "wired", "band": bands(band) if wifi else None, "at": at}


def stretched(password, salt, size=32):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 1000).hex()[:size]


def vodafone_technicolor(base, user, password):
    jar = {}

    def ask(path, body=None):
        stamp = "" if body is not None else f"?_={int(time.time())}"
        text, got = vodafone_text(f"{base}/api/v1/{path}{stamp}", body, {"Cookie": "; ".join(f"{k}={v}" for k, v in jar.items()), **token})
        jar.update(c.split("=", 1) for c in cookies(got).split("; ") if "=" in c)
        return json.loads(text) if text.strip() else {}

    token = {}
    salts = ask("session/login", {"username": user, "password": "seeksalthash"})
    if not salts.get("salt"):
        raise Unreadable("somebody is signed in to the router at the moment" if "150" in str(salts.get("message")) else "no sign-in was started")
    answer = ask("session/login", {"username": user, "password": stretched(stretched(password, salts["salt"]), salts["saltwebui"])})
    if "150" in str(answer.get("message")):
        raise Unreadable("somebody is signed in to the router at the moment")
    if answer.get("error") == "error":
        raise Refused()
    try:
        ask("session/menu")  # without this the router does not count the session as open
        rows = ask("host/hostTbl")["data"]["hostTbl"]
    finally:
        try:
            token["X-CSRF-Token"] = str(ask("wifi/1/SSIDEnable").get("token") or "")
            ask("session/logout", {})
        except (Refused, OSError, ValueError, AttributeError):
            pass  # the session ends by itself
    return [vodafone_device(r.get("physaddress"), r.get("ipaddress"), r.get("hostname"), "wifi" in str(r.get("layer1interface")).lower(), r.get("type"))
            for r in rows if str(r.get("active")).lower() == "true"]


def vodafone_sercomm(base, user, password):
    page, got = vodafone_text(base + "/login.html")
    token = re.search(r"csrf_token\s*=\s*['\"]([^'\"]*)", page)[1]
    jar = "; ".join(c for c in (cookies(got), f"domain={urllib.parse.urlsplit(base).hostname}; name=login_uid; value=1") if c)

    def ask(path, body=None):
        return vodafone_text(f"{base}/data/{path}?_={int(time.time())}&csrf_token={token}", body, {"Cookie": jar})[0]

    def settings():
        found = {}
        for part in json.loads(ask("user_lang.json")):
            found.update(part)
        return found

    def sealed(text, key):
        inner = hmac.new(b"$1$SERCOMM$", text.encode("latin-1", "replace"), "sha256").hexdigest()
        return hmac.new(key.encode("latin-1", "replace"), inner.encode(), "sha256").hexdigest()

    first = settings()
    key = first.get("encryption_key")
    ask("reset.json", {"chk_sys_busy": ""})
    if key:
        answer = ask("login.json", {"LoginName": sealed(user, key), "LoginPWD": sealed(password, key)})
        if answer.strip(' "\n') not in ("1", "2"):
            again = settings()  # the key can change, and some firmware wants the user name in plain text
            time.sleep(min(float(again.get("delay_time") or 0), 60))
            answer = ask("login.json", {"LoginName": user, "LoginPWD": sealed(password, again.get("encryption_key") or key)})
    else:
        challenge = json.loads(ask("login.json"))["challenge"]
        answer = ask("login.json", {"LoginName": user, "LoginPWD": hashlib.sha256((password + challenge).encode()).hexdigest(), "challenge": challenge})
    answer = answer.strip(' "\n')
    if answer == "2":
        raise Unreadable("somebody is signed in to the router at the moment")
    if answer != "1":
        raise Refused()
    overview = {}  # no way to sign out is known for this kind: its session ends by itself
    for part in json.loads(ask("overview.json")):
        overview.update(part)
    devices = []
    for group in ("wifi_user", "wifi_guest", "ethernet"):
        for entry in filter(None, str(overview.get(group) or "").split(";")):
            parts = entry.split("|")
            if group != "ethernet":
                if parts[0].lower() not in ("on", "1"):
                    continue
                parts = parts[1:]
            at = next((i for i, part in enumerate(parts) if norm_mac(part)), None)
            if at:
                devices.append(vodafone_device(parts[at], parts[at + 1] if len(parts) > at + 1 else None, parts[at - 1], group != "ethernet",
                                               parts[0] if at > 1 else None, next((p for p in parts[at + 2:] if "ghz" in p.lower()), None)))
    return devices


def sjcl_sealed(passphrase, salt, text):
    """The password the way the UltraHub page sends it: AES-CCM in the format of the SJCL library."""
    key = hashlib.pbkdf2_hmac("sha256", passphrase.encode(), salt.encode(), 1000, 16)
    iv, data = os.urandom(16), text.encode()
    nonce, keys = iv[:13], aes_keys(key)
    tag = bytes(16)
    for block in (bytes([(8 - 2) // 2 << 3 | 1]) + nonce + len(data).to_bytes(2, "big"), *(data[i:i + 16].ljust(16, b"\0") for i in range(0, len(data), 16))):
        tag = aes_block(keys, bytes(a ^ b for a, b in zip(tag, block)))
    stream = aes_ctr(key, bytes([1]) + nonce + bytes(2), bytes(tag[:8]).ljust(16, b"\0") + data)
    b64 = lambda raw: base64.b64encode(raw).decode()
    return json.dumps({"iv": b64(iv), "v": 1, "iter": 1000, "ks": 128, "ts": 64, "mode": "ccm", "adata": "", "cipher": "aes",
                       "ct": b64(bytes(stream[16:]) + bytes(stream[:8]))}, separators=(",", ":"))


def vodafone_ultrahub(base, _, password):
    jar, state = {}, {}

    def ask(path, body=None):
        text, got = vodafone_text(f"{base}/api/{path}", None if body is None else {**body, "csrf_token": state.get("csrf_token", "")},
                                  {"Cookie": "; ".join(f"{k}={v}" for k, v in jar.items())})
        jar.update(c.split("=", 1) for c in cookies(got).split("; ") if "=" in c)
        answer = json.loads(text) if text.strip() else {}
        state.update({k: answer[k] for k in ("csrf_token", "X_INTERNAL_ID") if isinstance(answer, dict) and answer.get(k)})
        return answer

    ask("config/details.jst?X_INTERNAL_FIELDS=X_RDK_ONT_Veip_1_OperationalState")
    number = state.get("X_INTERNAL_ID") or "3"
    secret = ask(f"users/details.jst?__id={number}&X_INTERNAL_FIELDS=X_VODAFONE_WebUISecret")["X_VODAFONE_WebUISecret"]
    answer = ask("users/login.jst", {"__id": number, "X_VODAFONE_Password": sjcl_sealed(secret[:10], secret[10:], password), "Push": "false"})
    if answer.get("X_INTERNAL_Password_Status") == "Invalid_PWD":
        raise Refused()
    if str(answer.get("X_INTERNAL_Is_Duplicate")).lower() == "true":
        raise Unreadable("somebody is signed in to the router at the moment")
    try:
        rows = ask("device/bulk/details.jst")["hosts"]
    finally:
        try:
            ask("users/logout.jst", {"__id": number})
        except (Refused, OSError, ValueError):
            pass  # the session ends by itself
    found = []
    for r in rows:
        if str(r.get("Active")).lower() == "true":
            device = vodafone_device(r.get("PhysAddress"), r.get("IPv4Address_1_IPAddress"), r.get("HostName"), "wifi" in str(r.get("Layer1Interface")).lower(),
                                     r.get("X_VODAFONE_Fingerprint_Class"), at=norm_mac(str(r.get("X_RDKCENTRAL-COM_Parent") or "")))
            # Routers of this family can name the extender a device uses. Vodafone may leave it out.
            device["extender"] = str(r.get("X_RDKCENTRAL-COM_DeviceType")).lower() == "extender"
            found.append(device)
    return found


SRP_N = int("ac6bdb41324a9a9bf166de5e1389582faf72b6651987ee07fc3192943db56050a37329cbb4a099ed8193e0757767a13dd52312ab4b03310dcd7f48a9da04fd50"
            "e8083969edb767b0cf6095179a163ab3661a05fbd5faaae82918a9962f0b93b855f97993ec975eeaa80d740adbf4ff747359d041d5c33ea71d281e446b14773b"
            "ca97b43a23fb801676bd207a436c6481f1d2b9078717461a5b9d32e688f87748544523b524b0d57d5ea77a2775d2ecfa032cfbdbf52fb3786160279004e57ae6"
            "af874e7303ce53299ccc041c7bc308d82a5698f3a8d0c38271ae35f8e9dbfbb694b5c803d89f7ae435de236d525f54759b65e372fcd68ef20fa7111f9e4aff73", 16)
SRP_K = int("05b9e8ef059c6b32ea59fc1d322d37f04aa30bae5aa9003b8321e21ddb04e300", 16)
SRP_START = bytes.fromhex("4a76a9a2402bdd18123389b72ebbda50a30f65aedb90d7273130edea4b29cc4c")


def whole_bytes(number):
    return number.to_bytes((number.bit_length() + 7) // 8 or 1, "big")


def srp_proof(user, password, salt, secret, theirs):
    """(A, M): proves that we know the password without sending it. The router answers the same way."""
    sha = lambda *parts: hashlib.sha256(b"".join(parts)).digest()
    number = lambda raw: int.from_bytes(raw, "big")
    if theirs % SRP_N == 0:
        raise Unreadable("the router sent a broken sign-in")
    ours = pow(2, secret, SRP_N)
    u = number(sha(ours.to_bytes(256, "big"), theirs.to_bytes(256, "big")))
    x = number(sha(salt, sha(f"{user}:{password}".encode())))
    shared = pow((theirs - SRP_K * pow(2, x, SRP_N)) % SRP_N, (u * x + secret) % SRP_N, SRP_N)
    key = sha(whole_bytes(shared))
    return ours, sha(SRP_START, sha(user.encode()), salt, whole_bytes(ours), whole_bytes(theirs), key).hex()


def vodafone_homeware(base, user, password):
    jar = {}

    def ask(path, body=None):
        text, got = vodafone_text(f"{base}/{path}", body, {"Cookie": "; ".join(f"{k}={v}" for k, v in jar.items())})
        jar.update(c.split("=", 1) for c in cookies(got).split("; ") if "=" in c)
        return text

    token = ask("login.lp?action=getcsrf").strip()
    secret = int.from_bytes(os.urandom(32), "big")
    hello = json.loads(ask("authenticate", {"CSRFtoken": token, "I": user, "A": whole_bytes(pow(2, secret, SRP_N)).hex()}))
    if not hello.get("s") or not hello.get("B"):
        raise Refused()  # it does not know this user name
    _, proof = srp_proof(user, password, bytes.fromhex(hello["s"]), secret, int(hello["B"], 16))
    if not json.loads(ask("authenticate", {"CSRFtoken": token, "M": proof})).get("M"):
        raise Refused()
    try:
        try:
            lists = json.loads(ask("modals/overview.lp?status=WifiInfo"))
        except ValueError:  # older firmware has two lists under other names
            lists = {**json.loads(ask("modals/overview.lp?status=wifiInfo")), **json.loads(ask("modals/overview.lp?status=networkInfo"))}
    finally:
        try:
            ask("home.lp", {"action": "logout", "CSRFtoken": ask("login.lp?action=getcsrf").strip()})
        except (Refused, OSError, ValueError):
            pass  # the session ends by itself
    rows = [(d, band) for key, band in (("ethList", None), ("wifiList24", "2.4GHz"), ("wifiList5", "5GHz"), ("guestWifi24", "2.4GHz"), ("guestWifi5", "5GHz"))
            for d in lists.get(key) or []]
    bridges = lists.get("wifiList")
    for bridge in (bridges.values() if isinstance(bridges, dict) else []):
        for band, radio in (bridge.items() if isinstance(bridge, dict) else []):
            rows += [(d, band) for d in (radio.get("devices") if isinstance(radio, dict) else None) or []]
    found = []
    for d, band in rows:
        if isinstance(d, dict) and str(d.get("State")) == "1":
            finger = d.get("X_VODAFONE_Fingerprint") or d.get("X_VF_ADTI") or {}
            band = f"{band or ''} {d.get('Radio') or d.get('radio') or ''}".lower()
            band = "2.4GHz" if re.search(r"2\.?4", band) else "5GHz" if "5" in band else "6GHz" if "6" in band else None
            found.append(vodafone_device(d.get("MACAddress"), d.get("IPv4") or d.get("DhcpLeaseIP"), d.get("FriendlyName") or d.get("HostName"),
                                         "wireless" in str(d.get("InterfaceType")).lower(), (finger.get("Class") if isinstance(finger, dict) else None) or d.get("Class"), band))
    return found


# ---------------------------------------------------------------- Google Wifi and Nest Wifi

def nest_status(ip):
    """What a Google router tells everyone at home: its model and whether it is the main one. Never who uses it."""
    try:
        status = port_open(ip, 80) and ask_json(f"http://{ip}/api/v1/status", timeout=4)[0]
        system = status["system"] if status else {}
        return {"model": system.get("modelId"), "main": system.get("groupRole") == "root"} if "modelId" in system else None
    except (Refused, OSError, ValueError, KeyError, TypeError):
        return None


# Addresses that virtual machines and containers get: many of them on one socket are one computer, not a switch.
VIRTUAL = ("00:05:69", "00:0c:29", "00:15:5d", "00:16:3e", "00:1c:42", "00:50:56", "02:42:", "08:00:27", "52:54:00", "bc:24:11")
RADIO_PORT = r"^(wl|wifi|wi-fi|ath|ra\d|rai|rax|phy\d+-|vap|ssid|radio)|wlan|wireless"


def counts_as_box(device):
    """Proof that something real is plugged in. An unnamed device with a made-up address can just as well be a
    container on the computer next to it."""
    mac = device.get("mac") or ""
    made_up = bool(mac) and bool(int(mac[:2], 16) & 2)
    return device.get("kind") != "vm" and not mac.startswith(VIRTUAL) and not (made_up and device.get("weak_kind"))


def sure_phone(device):
    """It said itself, or the router said, that it is a phone or tablet. Those have no network socket."""
    return device.get("kind") == "phone" and not device.get("weak_kind")


def snmp_apply(devices, tables, root_id):
    """Hangs each device on the switch port that sees the fewest others: the one nearest to it."""
    for switch, table in tables.items():
        for mac, near in table.get("beside", {}).items():
            table["ports"].setdefault(mac, near["port"])
            if not find_device(devices, mac) and len(devices) < MAX_DEVICES:
                devices[mac] = {"id": mac, "mac": mac, "name": near["name"], "kind": kind_of(near["name"]), "parent": switch, "guess": True}
    by_mac = {d["mac"]: k for k, d in devices.items() if d.get("mac")}
    root_mac = devices.get(root_id, {}).get("mac")
    downward = {}  # switch -> port -> device ids, without the port that leads to the gateway
    for switch, table in tables.items():
        up = table["ports"].get(root_mac)
        for mac, port in table["ports"].items():
            key = by_mac.get(mac)
            if key and key != switch and key != root_id and port and (port != up or switch == root_id):
                downward.setdefault(switch, {}).setdefault(port, set()).add(key)
    # A switch sees everything behind an access point on one port. Who uses that access point was read from it.
    radio = {k for k, d in devices.items() if d.get("link") == "wifi" and d.get("guess") is False}
    nearest, before = {}, {}
    for key, device in list(devices.items()):
        if key == root_id or key in radio:
            continue
        seen = [(len(members), switch, port) for switch, ports in downward.items()
                for port, members in ports.items() if key in members]
        if seen:
            _, switch, port = min(seen)
            # A box behind this very port was asked and said "on me": that is nearer than the port.
            if device.get("guess") is False and device.get("parent") in downward[switch][port]:
                continue
            nearest[key] = (switch, port)
            if switch in below(devices, key):  # the switch itself was only guessed to be behind this device
                devices[switch].update(parent=root_id, guess=True)
            labels = tables[switch].get("labels", {})
            # Something that is probably on Wi-Fi reached this port through an access point nobody has seen.
            before[key] = device.get("link")
            if re.search(RADIO_PORT, str(labels.get(port) or port), re.I):  # a "socket" that is the box's own radio
                device.update(parent=switch, guess=True, link="wifi")
                del nearest[key]
                continue
            device.update(parent=switch, guess=before[key] == "wifi", link=before[key] or "wired", port=labels.get(port) or str(port))
            if port in tables[switch].get("poe", ()):
                device["poe"] = True
    # Several devices on one port with no switch of their own: something sits in between. So does something with a
    # radio when a phone shows up on a socket.
    for switch, ports in downward.items():
        for port in ports:
            direct = [k for k, at in nearest.items() if at == (switch, port) and k not in tables]
            phones = [k for k in direct if sure_phone(devices[k])]
            if (sum(counts_as_box(devices[k]) for k in direct) < 2 and not phones) or devices[switch].get("kind") not in NODES:
                continue
            boxes = [k for k in direct if devices[k].get("kind") in NODES]
            beside = [k for k in direct if devices[k].get("mac") in tables[switch].get("beside", {})]
            key = boxes[0] if len(boxes) == 1 else beside[0] if len(beside) == 1 else None
            if key is None and not boxes and len(downward[switch][port]) > len(direct) and len(direct) < 2:
                continue  # a box we know sits on this port as well, so the phone is most likely on that one
            if key is None:
                key = f"hidden-{switch}-{port}"
                label = devices[direct[0]].get("port")
                radio_in_it = phones and not boxes  # with two known access points there, the phone is on one of those
                devices[key] = {"id": key, "kind": "ap" if radio_in_it else "switch", "parent": switch, "link": "wired", "port": label,
                                "name": f"Unseen {'access point' if radio_in_it else 'switch'} on port {label}", "guess": True}
                for k in phones:
                    before[k] = "wifi"
            for k in direct:
                if k != key:
                    devices[k].update(parent=key, link=before[k] if key in boxes else before[k] or "wired", guess=key in boxes or before[k] == "wifi")
                    devices[k].pop("port", None)
                    devices[k].pop("poe", None)


# ---------------------------------------------------------------- putting it together

def systems(ips, devices, pages, upnp, bonjour, gateway):
    """The systems on this network that can say who hangs where: [{label, ips, user, read}], ips best first."""
    def says(ip, pattern):
        d, p = devices[ip], pages[ip]
        return re.search(pattern, " ".join(str(t) for t in (d.get("vendor"), d.get("model"), upnp.get(ip, {}).get("manufacturer"),
                                                            p.get("title"), p.get("realm"), p.get("server")) if t), re.I)

    def answers(question, *args, **options):
        try:
            return bool(question(*args, **options))
        except Refused:
            return True
        except (OSError, ValueError, KeyError, TypeError, IndexError, Unreadable):
            return False

    order = [gateway, *(ip for ip in ips if ip != gateway)]
    found = []
    netgear = [ip for ip in order if pages[ip].get("netgear")]
    if netgear:
        # A satellite refuses every password, the right one included. So only ask it when no box proves to be the router.
        found.append({"label": "Netgear", "ips": [ip for ip in netgear if netgear_is_base(pages[ip])] or netgear, "user": None, "read": netgear_read})
    fritz = [ip for ip in order if says(ip, r"\bavm\b|fritz")]
    if fritz:
        fritz.sort(key=lambda ip: (ip != gateway, not says(ip, r"fritz!?box")))
        found.append({"label": "FRITZ!Box", "ips": fritz[:1], "user": "optional", "read": fritz_read})
    asus = [ip for ip in order if "Main_Login.asp" in pages[ip].get("body", "") or says(ip, r"zenwifi|asus.*(router|aimesh)|\brt-a[cx]")]
    if asus:
        found.append({"label": "ASUS", "ips": asus[:1], "user": "admin", "read": asus_read})
    linksys = [ip for ip in order if says(ip, r"linksys|belkin|velop") and answers(jnap, ip, "core/GetDeviceInfo", timeout=4)]
    if linksys:
        found.append({"label": "Linksys", "ips": linksys[:2], "user": None, "read": linksys_read})
    deco = [ip for ip in order if says(ip, r"tp-?link|\bdeco\b") and answers(deco_keys, f"http://{ip}", 4)]
    if deco:
        found.append({"label": "TP-Link Deco", "ips": deco[:2], "user": None, "read": deco_read})
    if any(says(ip, r"ubiquiti|unifi") for ip in ips):
        with futures.ThreadPoolExecutor(32) as pool:
            unifi = [ip for ip, base in zip(order, pool.map(unifi_base, order)) if base]
        if unifi:
            found.append({"label": "UniFi", "ips": unifi[:1], "user": "", "read": unifi_read})
        else:
            note("UniFi devices were found, but no UniFi controller. It has to be running during the scan.")
    adapters = {ip: m["ports"] for ip, m in bonjour.items() if ip in devices and any("port" in s for s in m.get("ports", {}).values())
                and "_dvl-plcnetapi" in " ".join(m["ports"])}
    if adapters:
        found.append({"label": "devolo", "ips": [next(iter(adapters))], "user": None,
                      "read": lambda ip, user, password: devolo_read(adapters, password)})

    eeros = [ip for ip in order if says(ip, r"\beero\b")]
    if eeros:
        macs = {devices[ip]["mac"] for ip in eeros if devices[ip].get("mac")}
        found.append({"label": "eero", "ips": eeros, "ask": lambda system, say: ask_eero(say, macs), "about": (
            "An eero does not say at home which device uses it. Only eero's servers know.",
            "If you want, I can ask them: eero sends you a code, I read the list once and sign out again.",
            "For this the scan connects to eero's servers (api-user.e2ro.com). This way is not official and can stop working.",
            "Your email or phone number and the code go only to eero. Nothing is saved.")})

    # These answer one harmless question in their own way, so nobody has to recognise the maker first.
    taken = {ip for system in found for ip in system["ips"]} | {ip for ip in ips if pages[ip].get("netgear")}
    with futures.ThreadPoolExecutor(32) as pool:
        makers = list(pool.map(lambda ip: None if ip in taken else maker_of(ip), order))
    for label, _, user, read, each in PROBES:
        where = [ip for ip, maker in zip(order, makers) if maker == label]
        if where:
            found.append({"label": label, "ips": where, "user": user, "read": read, "each": each} if label != "Freebox" else {
                "label": label, "ips": where, "ask": ask_freebox, "about": (
                    f"Found a Freebox at {where[0]}. It can tell me which device hangs where.",
                    "It wants no password: you allow it once on the box itself. I only read the list and sign out again.",
                    "The Freebox then keeps an entry \"NetViz scan\" in its list of applications. You can delete it there.")})
    return found


# (label, does it answer, user name, reader, every one has to be asked). The special ones first: Xiaomi builds on OpenWrt.
# A mesh answers for all its nodes. Single access points only know their own devices, so each of them is asked.
PROBES = [
    ("Xiaomi", lambda ip: working_base((f"http://{ip}",), xiaomi_known), None, xiaomi_read, False),
    ("Keenetic", lambda ip: working_base((f"http://{ip}", f"https://{ip}"), keenetic_question), "admin", keenetic_read, False),
    ("Huawei", lambda ip: working_base((f"http://{ip}", f"https://{ip}"), huawei_page), None, huawei_read, False),
    ("Synology", synology_base, "", synology_read, False),
    ("Omada", omada_base, "", omada_read, False),
    ("Ruckus", lambda ip: port_open(ip, 443) and ruckus_login_page(ip), "", ruckus_read, False),
    ("MikroTik", mikrotik_base, "admin", mikrotik_read, True),
    ("OpenWrt", openwrt_base, "root", openwrt_read, True),
    ("Freebox", freebox_base, None, None, False),
    ("Livebox", lambda ip: port_open(ip, 80) and livebox_answers(ip), None, livebox_read, False),
    ("Vodafone", vodafone_base, "vodafone", vodafone_read, False),
    ("Sagemcom", sagemcom_base, "admin", sagemcom_read, False),
]


def maker_of(ip):
    for label, answers, *_ in PROBES:
        try:
            if answers(ip):
                return label
        except (Refused, OSError, ValueError, KeyError, TypeError, IndexError, AttributeError):
            continue
    return None


def merged(views):
    """One view from several boxes of one maker that each know a part."""
    whole = {"nodes": [], "clients": [], "names": {}, "tables": []}
    for view in views:
        whole["nodes"] += view["nodes"]
        whole["clients"] += view["clients"]
        whole["names"].update(view.get("names", {}))
        whole["tables"] += view.get("tables", [])
    return whole


def ask_each(system, say):
    """Asks several access points that only know their own devices. One password often fits all, so it is tried on
    each of them, and only those that refused it are asked about again."""
    label, left, views, tries = system["label"], list(system["ips"]), [], 0
    while left and tries < 2:
        where = ", ".join(left)
        name = input(f"User name for {label} at {where} (Enter for {system['user']}): ").strip() or system["user"]
        password = getpass.getpass(f"Password for {label} at {where} (Enter to skip): ")
        if not password:
            break
        refused = []
        for ip in left:
            try:
                views.append(system["read"](ip, name, password))
            except Refused:
                refused.append(ip)
            except Exception as e:  # firmware we have never seen can answer with anything at all
                say(f"{label} at {ip} answered in a way this script does not know ({type(e).__name__}: {e}). Drawing without it.")
                note(f"{label} at {ip} could not be read: it answered in a way the scan does not know yet.")
        tries = 0 if len(refused) < len(left) else tries + 1
        left = refused
        if left:
            say(f"{', '.join(left)} did not accept that password." + (" Try another one." if tries < 2 else " Drawing without it."))
    if left and views:
        note(f"{label} at {', '.join(left)} was not read, so devices on it may be drawn in the wrong place.")
    return merged(views) if views else None


def ask_system(system, say):
    """Asks for the password of one system, twice at most, and returns its view or None."""
    label, where, user = system["label"], system["ips"][0], system["user"]
    for attempt in range(2):
        name = None
        if user is not None and user != "optional":
            name = input(f"User name for {label} at {where} (Enter {f'for {user}' if user else 'to skip'}): ").strip() or user
            if not name:
                return None
        password = getpass.getpass(f"Password for {label} at {where} (Enter to skip): ")
        if not password:
            return None
        problem = None
        for ip in system["ips"]:
            try:
                return system["read"](ip, name, password)
            except Refused:
                problem = problem or "refused"
            except Exception as e:  # firmware we have never seen can answer with anything at all
                problem = f"{type(e).__name__}: {e}"
        if problem != "refused":
            say(f"{label} answered in a way this script does not know ({problem}). Drawing without it.")
            note(f"{label} could not be read: it answered in a way the scan does not know yet.")
            return None
        say("That password was not accepted." + (" Try once more." if attempt == 0 else " Drawing without it."))
    note(f"{label} did not accept the password.")
    return None


def choose_root(ips, devices, pages, gateway):
    """(root, other mesh boxes) from what can be seen without a password. The gateway if it is part of the mesh, else
    the one box that proves to be the router. Never the lowest address: that once made a satellite the router."""
    mesh = [ip for ip in ips if devices[ip]["kind"] in ("mesh_router", "mesh_satellite") or pages[ip].get("netgear")]
    proven = [ip for ip in mesh if netgear_is_base(pages[ip])
              or re.search(r"\brbr\d|mesh ?(router|gateway)", f"{devices[ip].get('name')} {devices[ip].get('model')}", re.I)]
    root = gateway if gateway in mesh or len(proven) != 1 else proven[0]
    return root, [ip for ip in mesh if ip != root]


def address_owners(devices, upnp):
    """hardware address -> the device that calls it its own. A Sonos that the search above missed is asked directly."""
    macs = [d["mac"] for d in devices.values() if d.get("mac")]
    silent = [ip for ip, d in devices.items() if macs.count(d.get("mac")) > 1 and d.get("ip") and not upnp.get(ip, {}).get("mac")]
    with futures.ThreadPoolExecutor(8) as pool:
        asked = pool.map(lambda ip: upnp_description(f"http://{ip}:1400/xml/device_description.xml"), silent)
        said = {**upnp, **{ip: d for ip, d in zip(silent, asked) if d}}
    return {d["mac"]: ip for ip, d in said.items() if d.get("mac") and ip in devices}


def share_addresses(devices, gateway, me=None, owners=None):
    """Several addresses with one hardware address: the gateway under a second name, or devices behind a repeater
    that puts its own address in front of theirs. The second works for any maker, without a password, and even when
    the repeater itself does not answer: then two devices that call themselves by different names give it away.
    `owners` maps a hardware address to the device that says it is its own. A Sonos soundbar is such a box: the
    subwoofer and the rear speakers connect through it."""
    by_mac = {}
    for key, device in devices.items():
        if device.get("mac"):
            by_mac.setdefault(device["mac"], []).append(key)
    for mac, keys in by_mac.items():
        if len(keys) < 2:
            continue
        if gateway in keys:
            for key in keys:
                if key != gateway:
                    del devices[key]
            continue
        box = next((k for k in keys if devices[k]["kind"] in ("repeater", "mesh_satellite", "powerline", "ap", "mesh_router")), None)
        names = {devices[k]["name"].lower().split(".")[0] for k in keys if devices[k].get("name") and devices[k].get("weak") is False}
        if not box and len(names) > 1 and me not in keys and not mac.startswith(VIRTUAL):
            box = (owners or {}).get(mac)
        if not box and len(names) > 1 and me not in keys and not mac.startswith(VIRTUAL):
            box = f"hidden-{mac}"
            devices[box] = {"id": box, "mac": mac, "kind": "repeater", "name": "Unseen extender", "weak": False, "weak_kind": False, "link": None}
        for key in keys:
            if key != (box or keys[0]):
                devices[key]["mac"] = None  # not its own
                if box:
                    devices[key].update(parent=box, guess=True)


def scan(args):
    gateway, interface = gateway_and_interface()
    if not gateway or not private(gateway):
        sys.exit("No home or office network found: this computer has no private gateway.")
    me = own_address(gateway)
    say = lambda text: print(text, file=sys.stderr)

    subnets = [ipaddress.ip_network(f"{me}/24", strict=False)]
    hops = upstream_routers(gateway)
    for ip in [gateway, *hops, *args.subnet]:
        network = ipaddress.ip_network(ip if "/" in ip else f"{ip}/24", strict=False)
        if network.is_private and network.prefixlen >= 22 and network not in subnets:
            subnets.append(network)
    for subnet in subnets[:MAX_SUBNETS]:
        say(f"Looking through {subnet} ...")
        sweep(subnet)

    table = {ip: mac for ip, mac in neighbours().items() if any(ipaddress.ip_address(ip) in n for n in subnets)}
    ips = sorted(set(table) | {me, gateway, *hops}, key=ipaddress.ip_address)[:MAX_DEVICES]

    say(f"Asking {len(ips)} devices who they are ...")
    with futures.ThreadPoolExecutor(32) as pool:
        bonjour = pool.submit(mdns, ips)
        upnp = pool.submit(ssdp)
        pages = dict(zip(ips, pool.map(web_page, ips)))
        dns = dict(zip(ips, pool.map(reverse_dns, ips)))
        windows_names = dict(zip(ips, pool.map(netbios, ips)))
        bonjour, upnp = bonjour.result(), upnp.result()
    vendors = vendor_table()

    devices = {}
    for ip in ips:
        mac = table.get(ip)
        m, u, p = bonjour.get(ip, {}), upnp.get(ip, {}), pages[ip]
        txt, hue = m.get("txt", {}), p["hue"] or {}
        random_mac = bool(mac) and bool(int(mac[:2], 16) & 2)
        vendor = None if random_mac or not mac else vendors.get(mac.replace(":", "")[:6].upper())
        model = p["netgear"].get("Model") or hue.get("model") or u.get("modelName") or txt.get("md") or txt.get("model")
        # A name the device tells us itself. Reverse DNS and page titles are only used until the router has a better one.
        own_name = tidy_name(u.get("roomName") or hue.get("name") or u.get("friendlyName") or txt.get("fn") or m.get("name") or windows_names.get(ip), model)
        name = own_name or tidy_name(dns.get(ip) or p["netgear"].get("Model") or p["title"], model)
        kind = kind_of(name, model, u.get("manufacturer"), u.get("modelDescription"), u.get("deviceType"),
                       p["title"], p["realm"], " ".join(sorted(m.get("services", ()))))
        weak_kind = kind == "unknown"
        if weak_kind:
            kind = kind_of(vendor)
        if kind == "unknown" and random_mac:
            kind = "phone"  # phones and tablets hide their real address
        devices[ip] = {"id": ip, "ip": ip, "mac": mac, "name": name or (vendor and f"{vendor.split(',')[0]} device"), "model": model,
                       "vendor": vendor, "kind": kind, "weak": not own_name, "weak_kind": weak_kind}

    own = devices[me]
    own["mac"] = own.get("mac") or own_mac(interface)
    own.update(name=own.get("name") or socket.gethostname(), weak=False)
    if own["kind"] == "unknown":
        own["kind"] = "pc"

    google = [ip for ip in ips if "google" in (devices[ip]["vendor"] or "").lower()]
    with futures.ThreadPoolExecutor(16) as pool:
        nests = {ip: status for ip, status in zip(google, pool.map(nest_status, google)) if status}
    for ip, status in nests.items():
        devices[ip].update(kind="mesh_router" if status["main"] or len(nests) == 1 else "mesh_satellite", model=status["model"], weak_kind=False)
    if nests:
        note("Google does not let your network read which Nest or Google Wifi point a device uses. Look it up in the Google Home app and hang the device there by hand: the next scan keeps that.")

    # Some kinds practically only come one way. That stands until something better is known.
    for device in devices.values():
        device["link"] = {"hub": "wired", "phone": "wifi", "iot": "wifi"}.get(device["kind"])

    share_addresses(devices, gateway, me, address_owners(devices, upnp))
    ips = [ip for ip in ips if ip in devices]
    root, satellites = choose_root(ips, devices, pages, gateway)

    # Upwards: root, gateway, then the provider's routers.
    chain = [gateway, *(hop for hop in hops if hop in devices and hop != gateway)]
    proven = root != gateway or devices[gateway]["kind"] in ("mesh_router", "mesh_satellite") or bool(pages[gateway].get("netgear"))
    for ip in chain:
        devices[ip].update(kind="router", parent=None, link="wired", guess=False)
    for lower, upper in zip(chain, chain[1:]):
        devices[lower].update(parent=upper, guess=True)
    if root != gateway:
        devices[root].update(kind="mesh_router", parent=gateway, link="wired", guess=False)
    for ip in satellites:
        if ip not in chain:  # without a proven router they are all equal: access points at the gateway
            devices[ip].update(kind="mesh_satellite" if proven else "ap", parent=root, guess=True)
    for ip, device in devices.items():
        if ip != root and ip not in chain and not device.get("parent"):
            above = next((hop for hop in (root, *chain) if device.get("ip")
                          and ipaddress.ip_address(ip) in ipaddress.ip_network(f"{hop}/24", strict=False)), root)
            device.update(parent=above, guess=True)

    known = systems(ips, devices, pages, upnp, bonjour, gateway)
    unread, tables = [], {}
    for system in known:
        view = None
        if not args.no_password and sys.stdin.isatty():
            where = system["ips"] if system.get("each") else system["ips"][:1]
            say("")
            for line in system.get("about") or (
                    f"Found {system['label']} at {', '.join(where)}. With its password I can read which device hangs where.",
                    f"The password goes only to {'these devices' if len(where) > 1 else 'that device'}. It is not saved."):
                say(line)
            view = (system.get("ask") or (ask_each if system.get("each") else ask_system))(system, say)
        if view:
            root = apply_view(devices, view, root, gateway)
            for ip, table in view.get("tables", []):
                key = find_device(devices, None, ip)
                # Without the gateway in its table nobody can say which of its sockets leads up.
                if key and (key == gateway or devices[gateway].get("mac") in table["ports"]):
                    tables[key] = table
        else:
            unread.append(system["label"])
    if unread:
        note(f"Only the router knows which access point a device uses. {', '.join(unread)} was not read, so places with a question mark are not measured.")
    elif satellites and not known:
        note("The scan cannot read this mesh system. Hang each device on the access point it uses by hand: the next scan keeps that.")

    wifi, radio, band = own_access_point(interface, me)
    link = "wifi" if wifi else own_link(interface)
    if me != root and me in devices and link:
        own["link"] = link
        boxes = {k: [d["mac"]] for k, d in devices.items() if k != me and d.get("mac") and d.get("kind") in NODES}
        mine = near_box(boxes, radio) if wifi else None
        if mine:
            own.update(parent=mine, guess=False)
        if link == "wired":
            own.pop("band", None)
        elif band and not own.get("band"):
            own["band"] = band

    if args.snmp:
        queue, asked, answered = list(devices), set(), len(tables)
        while queue:  # a router's address table can name devices we have not met: ask those too, once each
            key = queue.pop(0)
            ip = devices[key].get("ip")
            if not ip or ip in asked or len(asked) >= MAX_DEVICES:
                continue
            asked.add(ip)
            found = snmp_read(ip, args.snmp)
            if not found:
                continue
            tables[key] = found
            devices[key]["name"] = found["name"] or devices[key].get("name")
            if devices[key]["kind"] == "unknown" or devices[key].get("weak_kind"):
                devices[key]["kind"] = "switch" if found["ports"] else kind_of(found["descr"])
            for address, mac in found["arp"].items():
                if address not in devices and not find_device(devices, mac) and len(devices) < MAX_DEVICES:
                    devices[address] = {"id": address, "ip": address, "mac": mac, "kind": "unknown", "parent": key, "guess": True}
                    queue.append(address)
        if len(tables) == answered and not any("arp" in table for table in tables.values()):
            note("No device answered SNMP with that community.")
    if tables:
        snmp_apply(devices, tables, gateway)

    if any(key.startswith("hidden-") for key in devices):
        note("\"Unseen\" boxes do not answer the scan. They are drawn because several devices share one socket or one address, or a phone shows up on a socket. Rename or move them if you know better.")
    note("A simple switch only shows when the router or a managed switch says which socket each device uses. Add others by hand where you know there is one: the next scan keeps them.")
    note("Devices that are off or asleep are missing.")
    for device in devices.values():
        device.pop("weak", None)
        device.pop("weak_kind", None)
        device.pop("macs", None)
    return {"netvizScan": 1, "self": me, "devices": list(devices.values()), "notes": NOTES}


def tidy_name(raw, model):
    if not raw:
        return None
    full = html.unescape(raw)
    # Screen size and panel type are not a name: 55" OLED, 65" QLED 4K UHD TV. Kept if nothing else is left.
    name = re.sub(r'\b\d{2,3}"?(?:\s*(?:[OU]?LED|QLED|OLED|UHD|4K|HD|TV))+\b', "", full, flags=re.I)
    name = " ".join(name.split()) or " ".join(full.split())
    if re.match(r"(\d{1,3}\.){3}\d", name):  # Sonos and others put their address in the name
        return model or None
    return None if name.lower() in ("index", "login", "home", "router", "document", "welcome", "_gateway") else name


# ---------------------------------------------------------------- back to the browser

def packed(result):
    return gzip.compress(json.dumps(result, separators=(",", ":")).encode())


def url64(data):
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def link_for(result, site=SITE):
    return f"{site}#scan={url64(packed(result))}"


def sealed(result, code):
    """(mailbox, locked result) for the tab that showed the command. Only that tab and this script know the code, so
    the server in between can pass the result on but not read it."""
    derive = lambda use: hmac.new(code.encode(), use.encode(), hashlib.sha256).digest()
    start = secrets.token_bytes(16)
    locked = start + aes_ctr(derive("netviz lock"), start, packed(result))
    return derive("netviz box")[:16].hex(), url64(locked + hmac.new(derive("netviz seal"), locked, hashlib.sha256).digest())


def to_open_tab(result, site, code):
    """True when the tab that showed the command has the result."""
    if not re.fullmatch(r"[\w-]{20,64}", code or ""):
        return False
    box, data = sealed(result, code)
    parts = urllib.parse.urlsplit(site)
    request = urllib.request.Request(f"{parts.scheme}://{parts.netloc}/api/scans/{box}", json.dumps({"data": data}).encode(),
                                     {"Content-Type": "application/json", "User-Agent": "netviz-scan"})
    try:
        with urllib.request.urlopen(request, timeout=20) as r:
            return r.status == 200
    except (OSError, ValueError):
        return False  # the tab is closed, or the server is out of reach


def open_browser(url):
    """Through a small local page: some systems cut long addresses given on the command line."""
    handle, path = tempfile.mkstemp(suffix=".html", prefix="netviz-")
    with os.fdopen(handle, "w", encoding="utf-8") as f:
        f.write(f"<!doctype html><meta charset=utf-8><script>location.replace({json.dumps(url)})</script>")
    webbrowser.open("file:///" + path.replace("\\", "/").lstrip("/"))
    time.sleep(8)
    os.remove(path)


def main():
    parser = argparse.ArgumentParser(description="Draw the network this computer is on. Only scan a network you may.")
    parser.add_argument("--snmp", metavar="COMMUNITY", help="also ask managed switches and routers (read only)")
    parser.add_argument("--subnet", action="append", default=[], metavar="10.0.1.0/24", help="look through another subnet too")
    parser.add_argument("--no-password", action="store_true", help="do not ask for any password")
    parser.add_argument("--print", action="store_true", help="print the result instead of showing it in the browser")
    args = parser.parse_args()
    site = os.environ.get("NETVIZ_SITE", "").rstrip("/")
    site = f"{site}/my-network" if site else SITE
    result = scan(args)
    if args.print:
        print(json.dumps(result))
        return
    print(f"Found {len(result['devices'])} devices.", file=sys.stderr)
    if to_open_tab(result, site, os.environ.get("NETVIZ_TAB")):
        print("Done. Your network is in the NetViz tab you copied the command from.", file=sys.stderr)
        return
    url = link_for(result, site)
    print(f"Opening your browser. If nothing opens, copy this whole address into it:\n\n{url}\n", file=sys.stderr)
    open_browser(url)


if __name__ == "__main__":
    main()
