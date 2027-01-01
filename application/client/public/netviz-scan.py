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
  * ASUS AiMesh, ZenWiFi     * TP-Link Deco          * Linksys Velop
  * UniFi (access points, PoE switches, gateways)    * devolo powerline
  * Managed switches of any maker, with SNMP:  --snmp COMMUNITY
"""
import argparse
import base64
import concurrent.futures as futures
import csv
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


def ssdp(seconds=3):
    """ip -> description of UPnP devices."""
    locations = {}
    message = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\n"
               "ST: ssdp:all\r\n\r\n").encode()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(0.5)
        try:
            s.sendto(message, ("239.255.255.250", 1900))
        except OSError:
            return {}
        deadline = time.time() + seconds
        while time.time() < deadline:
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
        body = http_get(url)[1]
        fields = {}
        for tag in ("roomName", "friendlyName", "manufacturer", "modelName", "modelDescription", "deviceType"):
            value = re.search(rf"<{tag}>([^<]*)</{tag}>", body)
            if value:
                fields[tag] = value.group(1).strip()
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
# "parent" and "at" are the hardware address of the node it hangs on. apply_view() is the only place that
# puts devices somewhere, so a new maker needs a reader and nothing else.

class Refused(Exception):
    """The password (or user name) was wrong."""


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
        key = next((k for k in (find_device(devices, m) for m in macs) if k), None) or find_device(devices, None, node.get("ip"))
        key = key or node.get("mac") or node.get("ip")
        if not key:
            continue
        device = devices.setdefault(key, {"id": key, "ip": node.get("ip"), "mac": node.get("mac"), "guess": True})
        own = [m for m in [device.get("mac"), *macs] if m]
        boxes[key] = own
        keys.append((key, node))
        device["model"] = node.get("model") or device.get("model")
        # The name of a node is one the owner chose in the app ("Upstairs").
        if node.get("name"):
            device.update(name=node["name"], weak=False)
        if key != gateway:
            device["kind"] = node["kind"]
    base = next((key for key, node in keys if node.get("base")), None)
    if base and base != root:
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
        parent = near_box({k: m for k, m in boxes.items() if k != key}, entry.get("at"))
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
    return root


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
            raise Refused from None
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
    api = base + ("" if old else "/proxy/network") + "/api/s/default/stat/"
    return unifi_view(ask_json(api + "device", headers={"Cookie": cookie})[0]["data"], ask_json(api + "sta", headers={"Cookie": cookie})[0]["data"])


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
    for i, b in enumerate(online):
        mac = norm_mac(b.get("mac"))
        node = {"mac": mac, "macs": [m for m in (norm_mac(b.get("ap" + r)) for r in radios) if m], "ip": b.get("ip"),
                "name": b.get("alias") if norm_mac(b.get("alias")) is None else None, "model": b.get("ui_model_name") or b.get("model_name"),
                "kind": "mesh_satellite" if i else "mesh_router", "base": i == 0}
        if i:
            path = int(b.get("re_path") or 0)
            uplinks = [(norm_mac(b.get("pap" + r)), band) for r, band in radios.items() if norm_mac(b.get("pap" + r))]
            if path in (1, 16, 32, 64):
                node["link"] = "powerline" if str(b.get("plc_status") or "0") == "1" else "wired"
                node["parent"] = next((norm_mac(o["mac"]) for o in online if mac in [norm_mac(m) for m in o.get("wired_mac") or []]), None)
            elif path:
                want = {2: "2.4GHz", 4: "5GHz", 6: "5GHz", 8: "5GHz"}.get(path)
                uplinks = [u for u in uplinks if not want or u[1] == want] or uplinks
                node.update(link="wifi", parent=uplinks[0][0] if uplinks else None, band=want or "+".join(dict.fromkeys(u[1] for u in uplinks)) or None)
        view["nodes"].append(node)
    for mac, c in clients.items():
        if norm_mac(mac) is None or not isinstance(c, dict) or str(c.get("isOnline", "1")) != "1":
            continue
        wireless = str(c.get("isWL") or "0")
        behind = norm_mac(c.get("amesh_papMac"))
        view["clients"].append({"mac": norm_mac(mac), "ip": c.get("ip"), "name": c.get("nickName") or c.get("name"), "at": behind or view["nodes"][0]["mac"],
                                "link": "wired" if wireless == "0" else "wifi", "band": {"1": "2.4GHz", "2": "5GHz"}.get(wireless)})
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
            nearest[key] = (switch, port)
            if switch in below(devices, key):  # the switch itself was only guessed to be behind this device
                devices[switch].update(parent=root_id, guess=True)
            labels = tables[switch].get("labels", {})
            # Something that is probably on Wi-Fi reached this port through an access point nobody has seen.
            before[key] = device.get("link")
            device.update(parent=switch, guess=before[key] == "wifi", link=before[key] or "wired", port=labels.get(port) or str(port))
            if port in tables[switch].get("poe", ()):
                device["poe"] = True
    # Several devices on one port with no switch of their own: something sits in between.
    for switch, ports in downward.items():
        for port in ports:
            direct = [k for k, at in nearest.items() if at == (switch, port) and k not in tables]
            if len(direct) < 2 or devices[switch].get("kind") not in NODES:
                continue
            boxes = [k for k in direct if devices[k].get("kind") in NODES]
            beside = [k for k in direct if devices[k].get("mac") in tables[switch].get("beside", {})]
            key = boxes[0] if len(boxes) == 1 else beside[0] if len(beside) == 1 else None
            if key is None:
                key = f"hidden-{switch}-{port}"
                label = devices[direct[0]].get("port")
                devices[key] = {"id": key, "kind": "switch", "name": f"Unseen switch on port {label}", "parent": switch,
                                "link": "wired", "port": label, "guess": True}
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
    return found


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


def share_addresses(devices, gateway):
    """Several addresses with one hardware address: the gateway under a second name, or devices behind a repeater
    that puts its own address in front of theirs. The second works for any maker, without a password."""
    by_mac = {}
    for key, device in devices.items():
        if device.get("mac"):
            by_mac.setdefault(device["mac"], []).append(key)
    for keys in by_mac.values():
        if len(keys) < 2:
            continue
        if gateway in keys:
            for key in keys:
                if key != gateway:
                    del devices[key]
            continue
        box = next((k for k in keys if devices[k]["kind"] in ("repeater", "mesh_satellite", "powerline", "ap", "mesh_router")), None)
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

    # Some kinds practically only come one way. That stands until something better is known.
    for device in devices.values():
        device["link"] = {"hub": "wired", "phone": "wifi", "iot": "wifi"}.get(device["kind"])

    share_addresses(devices, gateway)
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
            above = next((hop for hop in (root, *chain)
                          if ipaddress.ip_address(ip) in ipaddress.ip_network(f"{hop}/24", strict=False)), root)
            device.update(parent=above, guess=True)

    known = systems(ips, devices, pages, upnp, bonjour, gateway)
    unread = []
    for system in known:
        view = None
        if not args.no_password and sys.stdin.isatty():
            say(f"\nFound {system['label']} at {system['ips'][0]}. With its password I can read which device hangs where.")
            say("The password goes only to that device. It is not saved.")
            view = ask_system(system, say)
        if view:
            root = apply_view(devices, view, root, gateway)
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
        tables, queue, asked = {}, list(devices), set()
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
        if tables:
            snmp_apply(devices, tables, gateway)
        else:
            note("No device answered SNMP with that community.")

    note("Simple switches and adapters without a web page cannot be seen. Add them by hand where you know there is one: the next scan keeps them.")
    note("Devices that are off or asleep are missing.")
    for device in devices.values():
        device.pop("weak", None)
        device.pop("weak_kind", None)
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
