#!/usr/bin/env python3
"""Draws the network this computer is on in NetViz (the "My network" page).

Only scan a network you own or may look at.

It reads and asks, it changes nothing: ping, the computer's own address table, mDNS, SSDP, NetBIOS, reverse DNS
and the title of each device's web page. The result is opened in your browser in the part of the address after
"#", which the browser never sends to a server.

Optional, for what a scan alone cannot know (which access point or port a device hangs on):
  * Netgear / Orbi: it asks for the admin password here. It goes only to that router and is not saved.
  * Managed switches and routers with SNMP:  --snmp COMMUNITY
"""
import argparse
import base64
import concurrent.futures as futures
import csv
import getpass
import gzip
import html
import ipaddress
import json
import os
import platform
import re
import socket
import ssl
import struct
import subprocess
import sys
import tempfile
import time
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


def own_access_point(interface):
    """The radio this computer's Wi-Fi is joined to. No password needed: it is our own connection."""
    if WINDOWS:
        out = run("netsh", "wlan", "show", "interfaces")
        found = re.search(r"BSSID\s*:\s*([0-9a-fA-F:]{17})", out)
    elif MAC_OS or not interface:
        return None  # macOS hides it from programs
    else:
        out = run("iw", "dev", interface, "link")
        found = re.search(r"Connected to ([0-9a-fA-F:]{17})", out)
    return norm_mac(found.group(1)) if found else None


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
            records.append(("SRV", name, dns_name(data, offset + 6)[0]))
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
]


def mdns(ips, seconds=4):
    """ip -> {name, services, txt}. Devices answer about themselves."""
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
            entry = found.setdefault(ip, {"name": None, "services": set(), "txt": {}})
            for kind, name, value in records:
                service = re.search(r"(_[\w-]+)\._(?:tcp|udp)\.local$", name)
                if service and service.group(1) != "_dns-sd":
                    entry["services"].add(service.group(1))
                if kind == "PTR" and name.endswith(".in-addr.arpa"):
                    entry["name"] = value.replace(".local", "")
                elif kind == "SRV" and value.endswith(".local"):
                    entry["name"] = entry["name"] or value[:-6]
                elif kind == "TXT":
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


# What a device says about itself, first match wins.
KIND_RULES = [
    ("mesh_satellite", r"repeater|extender|satellite|mesh ?(node|point|unit)|\brbs\d|\brbe870\b|deco|orbi ?satellite|velop ?node|eero ?beacon|google ?point|nest ?point|amplifi ?mesh"),
    ("mesh_router", r"mesh ?router|mesh ?gateway|mesh ?system|deco ?(m\d|x\d)|orbi ?router|rbk\d{3}|zenwifi|velop|eero ?pro|google ?wifi|nest ?wifi|amplifi ?hd|deco ?m\d|deco ?x\d"),
    ("hub", r"\bhue\b|_hue|tradfri|homey|smartthings|home ?assistant|bridge v\d"),
    ("printer", r"_ipp|_printer|printer|laserjet|deskjet|officejet|brother|epson|canon.*(mg|ts|lbp)|kyocera"),
    ("camera", r"camera|ipcam|hikvision|dahua|reolink|axis|\bcam\b|doorbell"),
    ("console", r"playstation|\bps[45]\b|xbox|nintendo|switch-?console|steamdeck|steam deck"),
    ("tv", r"_googlecast|_airplay|_androidtv|_amzn-wplay|\btv\b|bravia|roku|chromecast|fire ?tv|webos|tizen|mediarenderer|_raop"),
    ("speaker", r"_sonos|sonos|_spotify|homepod|amazon technolog|echo|speaker|denon|yamaha"),
    ("nas", r"\bnas\b|synology|diskstation|qnap|truenas|_afpovertcp|_nfs"),
    ("phone", r"\bphone\b|iphone|ipad|android|galaxy|pixel|oneplus|xiaomi|redmi|huawei.*p\d|_companion-link"),
    ("ap", r"access ?point|\bap\b|unifi|aruba|wap\d"),
    ("l3switch", r"layer ?3|multilayer|l3 ?switch|catalyst|nexus|icx|qfx|aruba ?\d{4}"),
    ("switch", r"\bswitch\b|managed ?switch|smart ?switch|gs\d{3}|tl-sg|procurve|catalyst ?2|cisco ?\d{3}|hp ?\d{3}|dell ?\d{3}|netgear ?gs|tp-link ?tl"),
    ("vm", r"vmware|virtualbox|qemu|hyper-v|proxmox|microsoft corporation.*virtual"),
    ("server", r"proxmox|server|raspberry|_ssh"),
    ("laptop", r"laptop|notebook|macbook|thinkpad"),
    ("pc", r"_workstation|_smb|desktop|windows|\bpc\b|micro-star|gigabyte|asustek"),
    ("iot", r"dreame|silicon lab|espressif|tuya|shelly|esphome|sonoff|meross|_hap|tp-link smart|roborock|dyson"),
]


# Common mesh system MAC prefixes (first 3 bytes) for detection without password
MESH_MAC_PREFIXES = {
    # Netgear Orbi
    "a0:04:60", "a0:04:61", "a0:04:62", "a0:04:63", "a0:04:64", "a0:04:65",
    "b0:4e:26", "b0:4e:27", "b0:4e:28", "b0:4e:29", "b0:4e:2a", "b0:4e:2b",
    "d8:5d:4c", "d8:5d:4d", "d8:5d:4e", "d8:5d:4f",
    # Eero
    "3c:5a:b4", "3c:5a:b5", "3c:5a:b6", "3c:5a:b7", "3c:5a:b8", "3c:5a:b9",
    # Google/Nest Wifi
    "4c:eb:42", "4c:eb:43", "4c:eb:44", "4c:eb:45", "4c:eb:46", "4c:eb:47",
    "a4:1f:72", "a4:1f:73", "a4:1f:74", "a4:1f:75", "a4:1f:76", "a4:1f:77",
    # TP-Link Deco
    "50:c7:bf", "50:c7:c0", "50:c7:c1", "50:c7:c2", "50:c7:c3", "50:c7:c4",
    "70:4f:57", "70:4f:58", "70:4f:59", "70:4f:5a", "70:4f:5b", "70:4f:5c",
    # Asus ZenWiFi
    "00:1a:4d", "00:1a:4e", "00:1a:4f", "00:1a:50", "00:1a:51", "00:1a:52",
    "10:7b:44", "10:7b:45", "10:7b:46", "10:7b:47", "10:7b:48", "10:7b:49",
    # Linksys Velop
    "00:1c:10", "00:1c:11", "00:1c:12", "00:1c:13", "00:1c:14", "00:1c:15",
    "00:23:cd", "00:23:ce", "00:23:cf", "00:23:d0", "00:23:d1", "00:23:d2",
    # Ubiquiti AmpliFi
    "24:a4:3c", "24:a4:3d", "24:a4:3e", "24:a4:3f", "24:a4:40", "24:a4:41",
    "f0:9f:c2", "f0:9f:c3", "f0:9f:c4", "f0:9f:c5", "f0:9f:c6", "f0:9f:c7",
}


def kind_of(*texts):
    haystack = " ".join(t for t in texts if t).lower()
    return next((kind for kind, rule in KIND_RULES if re.search(rule, haystack)), "unknown")


# ---------------------------------------------------------------- adapter: Netgear / Orbi

SOAP = """<?xml version="1.0" encoding="utf-8" standalone="no"?>
<SOAP-ENV:Envelope xmlns:SOAP-ENV="http://schemas.xmlsoap.org/soap/envelope/">
<SOAP-ENV:Header><SessionID>A7D88AE69687E58D9A00</SessionID></SOAP-ENV:Header>
<SOAP-ENV:Body><M1:{method} xmlns:M1="urn:NETGEAR-ROUTER:service:{service}">{params}</M1:{method}></SOAP-ENV:Body>
</SOAP-ENV:Envelope>"""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # the password must not follow a redirect to another address


def soap(base, service, method, params="", cookie=None):
    headers = {"SOAPAction": f"urn:NETGEAR-ROUTER:service:{service}#{method}", "Content-Type": "multipart/form-data",
               "User-Agent": "netviz-scan"}
    if cookie:
        headers["Cookie"] = cookie
    opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=UNVERIFIED), NoRedirect)
    body = SOAP.format(method=method, service=service, params=params).encode()
    with opener.open(urllib.request.Request(base + "/soap/server_sa/", body, headers), timeout=30) as r:
        text = r.read().decode("utf-8", "replace")
        if not re.search(r"<ResponseCode>0+</ResponseCode>", text):
            raise OSError("the router refused the request")
        return text, r.headers.get("Set-Cookie")


def xml_items(text, container):
    """The entries below the first element of that name, namespaces ignored."""
    for element in ET.fromstring(text).iter():
        if element.tag.split("}")[-1] == container:
            return [{child.tag.split("}")[-1]: (child.text or "").strip() for child in entry} for entry in element]
    return []


def netgear_read(ip, password):
    """(attached devices, satellites) or None."""
    escaped = password.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    for base in (f"https://{ip}", f"http://{ip}", f"http://{ip}:5000"):
        try:
            _, cookie = soap(base, "DeviceConfig:1", "SOAPLogin",
                             f"<Username>admin</Username><Password>{escaped}</Password>")
            if not cookie:
                continue
            text, _ = soap(base, "DeviceInfo:1", "GetAttachDevice2", cookie=cookie)
            devices = xml_items(text, "NewAttachDevice")
            try:
                satellites = xml_items(soap(base, "DeviceInfo:1", "GetAllSatellites", cookie=cookie)[0], "CurrentSatellites")
            except (OSError, ET.ParseError):
                satellites = []
            return devices, satellites
        except (OSError, ET.ParseError, ValueError):
            continue
    return None


def same_box(a, b):
    """A mesh node's radios use addresses next to its own: the middle four bytes stay."""
    return bool(a and b) and a.split(":")[1:5] == b.split(":")[1:5]


def parse_connection_type(conn_type: str) -> tuple[str | None, str | None, str | None]:
    """Parse Netgear ConnectionType into (link, band, backhaul).
    Returns: link ('wired'|'wifi'), band ('2.4GHz'|'5GHz'|'6GHz'|'5GHz+6GHz'|etc), backhaul ('dedicated'|'shared'|None)"""
    if not conn_type:
        return None, None, None
    ct = conn_type.lower()
    link = "wired" if "wired" in ct else "wifi" if "wireless" in ct or "wifi" in ct or "ghz" in ct else None
    band = None
    backhaul = None
    if "6ghz" in ct or "6 ghz" in ct:
        band = "6GHz"
    elif "5ghz" in ct or "5 ghz" in ct:
        band = "5GHz"
    elif "2.4ghz" in ct or "2.4 ghz" in ct or "24ghz" in ct:
        band = "2.4GHz"
    # Mesh backhaul detection
    if "backhaul" in ct:
        if "dedicated" in ct:
            backhaul = "dedicated"
        elif "shared" in ct:
            backhaul = "shared"
    return link, band, backhaul


def netgear_apply(devices, attached, satellites, router_id, gateway_id):
    nodes = {router_id: devices[router_id].get("mac")}
    for entry in satellites:
        mac = norm_mac(entry.get("MAC"))
        ip = entry.get("IP")
        key = next((k for k, d in devices.items() if d.get("mac") == mac or (ip and d.get("ip") == ip)), mac)
        if not key:
            continue
        device = devices.setdefault(key, {"id": key, "ip": ip, "mac": mac})
        device.update(kind="repeater", model=entry.get("ModelName") or device.get("model"),
                      name=entry.get("DeviceName") or device.get("name"), parent=router_id)
        # Satellite backhaul info
        link, band, backhaul = parse_connection_type(entry.get("ConnectionType", ""))
        if link:
            device["link"] = link
        if band:
            device["band"] = band
        if backhaul:
            device["backhaul"] = backhaul
        nodes[key] = mac or device.get("mac")

    for entry in attached:
        mac = norm_mac(entry.get("MAC"))
        ip = entry.get("IP")
        key = next((k for k, d in devices.items() if (mac and d.get("mac") == mac) or (ip and d.get("ip") == ip)), mac or ip)
        if not key or key == gateway_id or key == router_id:
            continue
        device = devices.setdefault(key, {"id": key, "ip": ip, "mac": mac, "kind": "unknown"})
        name = entry.get("Name", "")
        if name and name not in ("<unknown>", "--"):
            device["name"] = name
        if entry.get("DeviceModel"):
            device["model"] = entry["DeviceModel"]
        ap = norm_mac(entry.get("ConnAPMAC"))
        parent = next((k for k, m in nodes.items() if m == ap), None) or next((k for k, m in nodes.items() if same_box(m, ap)), None)
        connection = entry.get("ConnectionType", "")
        link, band, backhaul = parse_connection_type(connection)
        if key not in nodes:
            device["parent"] = parent or router_id
            device["guess"] = parent is None
        if link:
            device["link"] = link
        if band:
            device["band"] = band
        if backhaul:
            device["backhaul"] = backhaul
        if device.get("kind") in (None, "unknown"):
            device["kind"] = kind_of(device.get("name"), device.get("model"))


# ---------------------------------------------------------------- adapter: SNMP (managed switches, routers)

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
    """What one switch or router knows: its name, the MACs behind each port, and the addresses it has seen."""
    name = snmp_walk(ip, community, "1.3.6.1.2.1.1", 12, port)
    if not name:
        return None
    system = {suffix: value for suffix, value in name}
    ports = {}
    for suffix, value in snmp_walk(ip, community, "1.3.6.1.2.1.17.4.3.1.2", port=port):
        mac = ":".join(f"{int(x):02x}" for x in suffix.split(".")[-6:])
        ports[mac] = int.from_bytes(value, "big")
    for suffix, value in snmp_walk(ip, community, "1.3.6.1.2.1.17.7.1.2.2.1.2", port=port):  # per VLAN
        mac = ":".join(f"{int(x):02x}" for x in suffix.split(".")[-6:])
        ports.setdefault(mac, int.from_bytes(value, "big"))
    arp = {}
    for suffix, value in snmp_walk(ip, community, "1.3.6.1.2.1.4.22.1.2", port=port):
        address = ".".join(suffix.split(".")[-4:])
        if private(address) and len(value) == 6:
            arp[address] = ":".join(f"{b:02x}" for b in value)
    return {"name": system.get("5.0", b"").decode("latin1"), "descr": system.get("1.0", b"").decode("latin1"),
            "ports": ports, "arp": arp}


def snmp_apply(devices, tables, root_id):
    """Hangs each device on the switch port that sees the fewest others: the one nearest to it."""
    by_mac = {d["mac"]: k for k, d in devices.items() if d.get("mac")}
    root_mac = devices.get(root_id, {}).get("mac")
    downward = {}  # switch -> port -> device ids, without the port that leads to the gateway
    for switch, table in tables.items():
        up = table["ports"].get(root_mac)
        for mac, port in table["ports"].items():
            key = by_mac.get(mac)
            if key and key != switch and key != root_id and port and (port != up or switch == root_id):
                downward.setdefault(switch, {}).setdefault(port, set()).add(key)
    for key, device in list(devices.items()):
        if key == root_id:
            continue
        seen = [(len(members), switch, port) for switch, ports in downward.items()
                for port, members in ports.items() if key in members]
        if seen:
            _, switch, port = min(seen)
            device.update(parent=switch, guess=False)
    # Several devices on one port with no switch of their own: something invisible sits in between.
    for switch, ports in downward.items():
        for port, members in ports.items():
            direct = [k for k in members if devices[k].get("parent") == switch and k not in tables]
            if len(direct) > 1 and devices[switch].get("kind") in ("switch", "router"):
                key = f"hidden-{switch}-{port}"
                devices[key] = {"id": key, "kind": "switch", "name": f"Unseen switch on port {port}", "parent": switch,
                                "link": "wired", "guess": True}
                for k in direct:
                    devices[k]["parent"] = key


# ---------------------------------------------------------------- putting it together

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

    table = neighbours()
    table = {ip: mac for ip, mac in table.items() if any(ipaddress.ip_address(ip) in n for n in subnets)}
    ips = sorted(set(table) | {me, gateway, *hops}, key=lambda ip: ipaddress.ip_address(ip))[:MAX_DEVICES]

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
        txt = m.get("txt", {})
        random_mac = bool(mac) and int(mac[:2], 16) & 2
        vendor = None if random_mac or not mac else vendors.get(mac.replace(":", "")[:6].upper())
        model = p["netgear"].get("Model") or (p["hue"] or {}).get("model") or u.get("modelName") or txt.get("md") or txt.get("model")
        raw_name = (u.get("roomName") or (p["hue"] or {}).get("name") or u.get("friendlyName") or txt.get("fn") or m.get("name") or windows_names.get(ip) or dns.get(ip)
                or p["netgear"].get("Model") or p["title"] or None)
        # Decode HTML entities (e.g., &quot; -> ")
        name = html.unescape(raw_name) if raw_name else None
        # Strip common TV/model garbage from titles, but keep the name if cleanup would empty it
        if name:
            original = name
            # Remove size + tech terms (e.g., 55" OLED, 65" QLED 4K UHD TV)
            name = re.sub(r'\b\d{2,3}"?(?:\s*(?:[OU]?LED|QLED|OLED|UHD|4K|HD|TV))+\b', '', name, flags=re.I)
            # Remove trailing standalone tech terms (e.g., " 4K UHD TV" at end)
            name = re.sub(r'\s+(?:[OU]?LED|QLED|OLED|UHD|4K|HD|TV)\s*$', '', name, flags=re.I)
            name = re.sub(r'\s+', ' ', name).strip()
            if not name:  # cleanup emptied it -> keep original (e.g., TV with only model spec as name)
                name = original
        if name and re.match(r"(\d{1,3}\.){3}\d", name):  # Sonos and others put their address in the name
            name = model or None
        if name and name.lower() in ("index", "login", "home", "router", "document", "welcome", "_gateway"):
            name = None
        kind = kind_of(name, model, u.get("manufacturer"), u.get("modelDescription"), u.get("deviceType"),
                       p["title"], p["realm"], " ".join(sorted(m.get("services", ()))))
        if kind == "unknown":
            kind = kind_of(vendor)
        if kind == "unknown" and random_mac:
            kind = "phone"  # phones and tablets hide their real address
        devices[ip] = {"id": ip, "ip": ip, "mac": mac, "name": name or (vendor and f"{vendor.split(',')[0]} device"),
                       "model": model, "vendor": vendor, "kind": kind}

    # Some kinds only come one way: a likely cable or Wi-Fi, still marked as a guess.
    for device in devices.values():
        if not device.get("link"):
            device["link"] = {"hub": "wired", "phone": "wifi", "iot": "wifi"}.get(device["kind"])

    # Detect mesh systems by MAC prefix (works without password)
    def is_mesh_mac(mac):
        if not mac:
            return False
        prefix = mac[:8].lower()
        return prefix in MESH_MAC_PREFIXES

    # Detect mesh router/satellite from existing kind + MAC
    mesh_routers = [ip for ip in ips if devices[ip]["kind"] in ("mesh_router", "router") and is_mesh_mac(devices[ip].get("mac"))]
    mesh_satellites = [ip for ip in ips if devices[ip]["kind"] in ("mesh_satellite", "repeater") and is_mesh_mac(devices[ip].get("mac"))]

    # Also detect by SSDP/mDNS/model if not already caught
    for ip in ips:
        if ip in mesh_routers or ip in mesh_satellites:
            continue
        if is_mesh_mac(devices[ip].get("mac")):
            # Try to determine if router or satellite from name/model
            name = (devices[ip].get("name") or "").lower()
            model = (devices[ip].get("model") or "").lower()
            text = f"{name} {model}"
            if re.search(r"router|gateway|main|primary|base", text):
                mesh_routers.append(ip)
                devices[ip]["kind"] = "mesh_router"
            else:
                mesh_satellites.append(ip)
                devices[ip]["kind"] = "mesh_satellite"

    def pick_root_router(devices, gateway, mesh_routers, mesh_satellites):
        """Pick the best root router: prefer mesh router over ISP gateway."""
        if mesh_routers:
            return mesh_routers[0]
        return gateway


    # Mesh system (Netgear Orbi, Eero, Deco, ZenWiFi, Velop, AmpliFi, Google/Nest, etc.)
    # Build proper hierarchy: mesh router is root, satellites attach to it
    root = pick_root_router(devices, gateway, mesh_routers, mesh_satellites)

    # Build hierarchy: root is the main router
    # If mesh router != gateway, make mesh router the root and gateway its parent (WAN)
    if root != gateway:
        devices[root].update(kind="mesh_router", parent=gateway, link="wired", guess=False)
        devices[gateway].update(kind="router", parent=None, link="wired", guess=False)
    else:
        devices[gateway].update(kind="router", parent=None, link="wired", guess=False)

    # Attach mesh satellites to mesh router
    for ip in mesh_satellites:
        devices[ip].update(kind="mesh_satellite", parent=root, guess=True)

    # Netgear/Orbi SOAP API: overrides mesh detection if password provided
    netgear = [ip for ip in ips if pages[ip]["netgear"]]
    netgear_satellites = [ip for ip in netgear if devices[ip]["kind"] == "repeater"]
    netgear_routers = [ip for ip in netgear if ip not in netgear_satellites]

    # Determine root: mesh router (if present) else ISP gateway
    root = pick_root_router(devices, gateway, routers, satellites)

    # Netgear/Orbi SOAP API: overrides mesh detection if password provided
    netgear = [ip for ip in ips if pages[ip]["netgear"]]
    netgear_satellites = [ip for ip in netgear if devices[ip]["kind"] == "repeater"]
    netgear_routers = [ip for ip in netgear if ip not in netgear_satellites]

    # Netgear SOAP takes precedence for mesh hierarchy
    if netgear_routers:
        root = netgear_routers[0]
        # Update mesh satellites from SOAP
        for ip in netgear_satellites:
            devices[ip].update(kind="mesh_satellite", parent=root, guess=False)

    # Chain of upstream routers (ISP side)
    chain = [gateway, *hops] if root == gateway else [gateway]
    for ip in chain:
        if ip != gateway:
            devices[ip]["kind"] = "router"
    for lower, upper in zip(chain, chain[1:]):
        devices[lower].update(parent=upper, link="wired", guess=True)

    # Assign non-mesh devices: if mesh router present, hang under it; else use chain
    for ip, device in devices.items():
        if ip not in [root, gateway, *mesh_satellites, *hops]:
            if root != gateway:
                # Hang under mesh router or its satellites
                infra_under_root = [root, *mesh_satellites]
            else:
                # Traditional chain
                infra_under_root = [gateway, *hops]
            above = next((hop for hop in infra_under_root
                          if ipaddress.ip_address(ip) in ipaddress.ip_network(f"{hop}/24", strict=False)), root)
            device.update(parent=above, guess=True)

    if me in devices:
        devices[me].update(name=devices[me].get("name") or socket.gethostname(), link=own_link(interface))
        if devices[me]["kind"] == "unknown":
            devices[me]["kind"] = "pc"
        if not devices[me].get("mac") and interface and os.path.exists(f"/sys/class/net/{interface}/address"):
            with open(f"/sys/class/net/{interface}/address") as f:
                devices[me]["mac"] = norm_mac(f.read().strip())

    # Redistribute other guessed devices under mesh router/satellites (not ISP gateway)
    if root != gateway:
        infra_under_root = [ip for ip in [root, *mesh_satellites] if ip in devices]
        for ip, device in devices.items():
            if ip not in [root, gateway, *mesh_satellites] and device.get("parent") == gateway and device.get("guess"):
                if infra_under_root:
                    device["parent"] = infra_under_root[0]
                    device["guess"] = True

    radio = own_access_point(interface)
    mine = next((ip for ip in [*mesh_satellites, root] if same_box(devices[ip].get("mac"), radio)), None)
    if me in devices and me != root and mine:
        devices[me].update(parent=mine, link="wifi", guess=False)

    if not args.no_password and sys.stdin.isatty() and (netgear_routers or mesh_routers):
        say(f"\nFound a mesh router ({devices[root]['model']}) at {root}.")
        say("With its admin password, I can read which access point each device uses, and wired or Wi-Fi.")
        password = getpass.getpass(f"Password for {root} (Enter to skip): ")
        if password:
            result = netgear_read(root, password)
            if result:
                netgear_apply(devices, *result, root, gateway)
            else:
                say("The router did not accept that. Drawing without it.")
                note("The mesh router did not accept the password.")
        if all(d.get("guess", True) for k, d in devices.items() if k != me):
            note("Only the router knows which access point another device uses. Without its password, drag a device onto the one it connects to.")

    if args.snmp:
        tables = {}
        queue, asked = list(devices), set()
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
            if devices[key]["kind"] == "unknown":
                devices[key]["kind"] = "switch" if found["ports"] else kind_of(found["descr"])
            for address, mac in found["arp"].items():
                if address not in devices and len(devices) < MAX_DEVICES:
                    devices[address] = {"id": address, "ip": address, "mac": mac, "kind": "unknown", "parent": key, "guess": True}
                    queue.append(address)
        if tables:
            snmp_apply(devices, tables, root)
        else:
            note("No device answered SNMP with that community.")

    note("Switches without a web page or SNMP cannot be seen. Add them by hand where you know there is one.")
    note("Devices that are off or asleep are missing.")
    return {"netvizScan": 1, "self": me if me in devices else None, "devices": list(devices.values()), "notes": NOTES}


def link_for(result, site=SITE):
    packed = gzip.compress(json.dumps(result, separators=(",", ":")).encode())
    return f"{site}#scan={base64.urlsafe_b64encode(packed).decode().rstrip('=')}"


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
    parser.add_argument("--no-password", action="store_true", help="do not ask for the router password")
    parser.add_argument("--print", action="store_true", help="print the result instead of opening the browser")
    parser.add_argument("--site", default=SITE, help=argparse.SUPPRESS)
    args = parser.parse_args()
    result = scan(args)
    if args.print:
        print(json.dumps(result))
    else:
        url = link_for(result, args.site)
        print(f"Found {len(result['devices'])} devices. Opening your browser.", file=sys.stderr)
        print(f"If nothing opens, copy this whole address into your browser:\n\n{url}\n", file=sys.stderr)
        open_browser(url)


if __name__ == "__main__":
    main()
