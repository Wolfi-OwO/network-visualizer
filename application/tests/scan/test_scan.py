"""The network scanner against made-up networks: no real device is contacted."""
import argparse
import base64
import gzip
import hashlib
import hmac
import http.server
import importlib.util
import io
import json
import os
import socket
import threading
import unittest
import urllib.parse
from unittest import mock

PATH = os.path.join(os.path.dirname(__file__), "../../client/public/netviz-scan.py")
spec = importlib.util.spec_from_file_location("scan", PATH)
scan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scan)


def mac(n):
    return f"02:00:00:{n:02x}:00:01"


def serve(test, answer):
    """A made-up box on this computer. answer(path, body, headers) returns (status, headers, text or bytes)."""
    class Box(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
            status, headers, out = answer(self.path, body, self.headers)
            self.send_response(status)
            for name, value in headers.items():
                self.send_header(name, value)
            self.end_headers()
            self.wfile.write(out if isinstance(out, bytes) else out.encode())

        do_GET = do_POST

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Box)
    server.handle_error = lambda *_: None  # the scanner tries https first
    threading.Thread(target=server.serve_forever, daemon=True).start()
    test.addCleanup(server.server_close)
    test.addCleanup(server.shutdown)
    return f"127.0.0.1:{server.server_port}"


def placed(view, devices=None, root="gw"):
    """{mac number: (parent's mac number, link, band, guess)} after the view was applied to a network with a gateway."""
    devices = devices or {"gw": {"id": "gw", "mac": mac(1), "ip": "10.0.0.1", "kind": "router", "parent": None, "guess": False}}
    scan.apply_view(devices, view, root, "gw")
    number = lambda key: key and int(devices[key]["mac"].split(":")[3], 16)
    return {number(k): (number(d.get("parent")), d.get("link"), d.get("band"), d.get("guess")) for k, d in devices.items() if k != "gw"}


def device(n, kind="unknown", parent="gw"):
    return {"id": f"d{n}", "mac": mac(n), "ip": f"10.0.0.{n}", "kind": kind, "parent": parent, "guess": True}


class WholeScan(unittest.TestCase):
    """scan() from start to end; everything that would touch the network is replaced."""

    def run_scan(self, hosts, hops=(), errors=None, no_password=True, **other):
        def web_page(ip):
            page = {"plain": {}, "netgear": {"Model": "RBE870"}, "netgear base": {"Model": "RBE871", "InternetConnectionStatus": "Up"}}
            return {"netgear": page[hosts[ip][1]], "hue": None, "title": hosts[ip][0], "realm": "", "body": ""}

        table = {ip: mac_ for ip, (_, _, mac_) in hosts.items()}
        fakes = {
            "gateway_and_interface": lambda: ("10.0.0.1", None), "own_address": lambda _: "10.0.0.9",
            "upstream_routers": lambda _: list(hops), "sweep": lambda _: None, "neighbours": lambda: dict(table),
            "mdns": lambda _: {}, "ssdp": lambda: {}, "web_page": web_page, "reverse_dns": lambda _: None,
            "netbios": lambda _: None, "http_get": lambda *_: ({}, ""), "vendor_table": lambda: {}, "own_access_point": lambda *_: (False, None, None),
            "own_link": lambda _: None, "systems": lambda *_: [], "NOTES": [], **other,
        }
        args = argparse.Namespace(subnet=[], snmp=None, no_password=no_password)
        with mock.patch.multiple(scan, **fakes), mock.patch("sys.stderr", errors or io.StringIO()):
            return {d.get("ip") or d["id"]: d for d in scan.scan(args)["devices"]}

    def test_plain_router_with_a_provider_router_above(self):
        devices = self.run_scan({
            "10.0.0.1": ("Box", "plain", mac(1)), "10.0.0.9": ("Desk", "plain", mac(9)),
            "192.168.100.1": ("Modem", "plain", mac(2)),
        }, hops=["192.168.100.1"])
        self.assertEqual(devices["10.0.0.9"]["parent"], "10.0.0.1")
        self.assertEqual(devices["10.0.0.1"]["parent"], "192.168.100.1")
        self.assertIsNone(devices["192.168.100.1"].get("parent"))

    def test_mesh_behind_a_provider_router(self):
        devices = self.run_scan({
            "10.0.0.1": ("Box", "plain", mac(1)), "10.0.0.2": ("Orbi router", "netgear base", "a0:04:60:00:00:02"),
            "10.0.0.3": ("Orbi satellite", "plain", "a0:04:60:00:00:03"), "10.0.0.9": ("Desk", "plain", mac(9)),
            "192.168.100.1": ("Modem", "plain", mac(4)),
        }, hops=["192.168.100.1"])
        parent = {ip: d.get("parent") for ip, d in devices.items()}
        self.assertEqual(parent["10.0.0.2"], "10.0.0.1")
        self.assertEqual(parent["10.0.0.3"], "10.0.0.2")
        self.assertEqual(parent["10.0.0.9"], "10.0.0.2")
        self.assertEqual(parent["10.0.0.1"], "192.168.100.1")

    def test_the_lowest_address_does_not_make_a_satellite_the_router(self):
        devices = self.run_scan({
            "10.0.0.1": ("Box", "plain", mac(1)), "10.0.0.2": ("", "netgear", mac(2)),
            "10.0.0.7": ("", "netgear base", mac(7)), "10.0.0.9": ("Desk", "plain", mac(9)),
        })
        self.assertEqual((devices["10.0.0.7"]["kind"], devices["10.0.0.7"]["parent"]), ("mesh_router", "10.0.0.1"))
        self.assertEqual((devices["10.0.0.2"]["kind"], devices["10.0.0.2"]["parent"]), ("mesh_satellite", "10.0.0.7"))
        self.assertEqual((devices["10.0.0.9"]["parent"], devices["10.0.0.9"]["guess"]), ("10.0.0.7", True))

    def test_mesh_boxes_that_prove_nothing_hang_on_the_gateway(self):
        devices = self.run_scan({
            "10.0.0.1": ("Box", "plain", mac(1)), "10.0.0.2": ("Velop", "plain", mac(2)),
            "10.0.0.3": ("Velop", "plain", mac(3)), "10.0.0.9": ("Desk", "plain", mac(9)),
        })
        self.assertEqual({devices[f"10.0.0.{n}"]["parent"] for n in (2, 3, 9)}, {"10.0.0.1"})
        self.assertTrue(devices["10.0.0.2"]["guess"])

    def test_this_computer_hangs_on_the_access_point_it_uses(self):
        devices = self.run_scan({
            "10.0.0.1": ("Box", "plain", mac(1)), "10.0.0.2": ("", "netgear", mac(2)),
            "10.0.0.7": ("", "netgear base", mac(7)), "10.0.0.9": ("Desk", "plain", mac(9)),
        }, own_access_point=lambda *_: (True, "06:00:00:02:00:04", "5GHz"))
        mine = devices["10.0.0.9"]
        self.assertEqual((mine["parent"], mine["link"], mine["band"], mine["guess"]), ("10.0.0.2", "wifi", "5GHz", False))

    def test_two_names_behind_one_address_draw_an_extender_on_the_router(self):
        devices = self.run_scan({
            "10.0.0.1": ("Box", "plain", mac(1)), "10.0.0.5": ("", "plain", mac(5)), "10.0.0.6": ("", "plain", mac(5)),
            "10.0.0.9": ("Desk", "plain", mac(9)),
        }, netbios={"10.0.0.5": "anna-phone", "10.0.0.6": "printer"}.get)
        box = devices[f"hidden-{mac(5)}"]
        self.assertEqual((box["kind"], box["parent"]), ("repeater", "10.0.0.1"))
        self.assertEqual({devices[ip]["parent"] for ip in ("10.0.0.5", "10.0.0.6")}, {box["id"]})

    def test_the_sound_system_hangs_on_its_soundbar(self):
        body = f"<root><friendlyName>Soundbar</friendlyName><MACAddress>{mac(5).upper()}</MACAddress></root>"

        class Answer:
            def __init__(self, *_): self.sent = False
            def __enter__(self): return self
            def __exit__(self, *_): pass
            def settimeout(self, _): pass
            def sendto(self, *_): pass
            def recvfrom(self, _):
                if self.sent:
                    raise socket.timeout()
                self.sent = True
                return f"HTTP/1.1 200 OK\r\nLOCATION: http://10.0.0.5:1400/d.xml\r\n".encode(), ("10.0.0.5", 1900)

        with mock.patch.object(scan.socket, "socket", Answer), mock.patch.object(scan, "http_get", lambda _: (200, body)):
            found = scan.ssdp(0.05)
        self.assertEqual(found["10.0.0.5"]["mac"], mac(5))

    def test_the_rear_speakers_hang_on_the_soundbar(self):
        hosts = {"10.0.0.1": ("Box", "plain", mac(1)), "10.0.0.5": ("", "plain", mac(5)), "10.0.0.6": ("", "plain", mac(5)),
                 "10.0.0.9": ("Desk", "plain", mac(9))}
        names = {"10.0.0.5": "rear", "10.0.0.6": "soundbar"}.get
        described = f"<root><serialNum>{mac(5).replace(':', '-').upper()}:E</serialNum></root>"
        # found by the search, and found by asking directly when the search missed it
        for found in ({"ssdp": lambda: {"10.0.0.6": {"mac": mac(5)}}},
                      {"http_get": lambda url, *_: ({}, described if url.startswith("http://10.0.0.6:1400/") else "")}):
            devices = self.run_scan(hosts, netbios=names, **found)
            self.assertEqual((devices["10.0.0.5"]["parent"], devices["10.0.0.6"]["mac"]), ("10.0.0.6", mac(5)))
            self.assertFalse([k for k in devices if k.startswith("hidden")])

    def test_an_eero_is_only_asked_after_the_notice(self):
        hosts = {"10.0.0.1": ("", "plain", "f0:00:00:00:00:01"), "10.0.0.9": ("Desk", "plain", mac(9))}
        errors, seen = io.StringIO(), []
        with mock.patch("sys.stdin", mock.Mock(isatty=lambda: True)), mock.patch("builtins.input", lambda text: seen.append(errors.getvalue()) or ""), \
                mock.patch.object(scan, "eero_ask", lambda *_, **__: self.fail("asked without a yes")):
            self.run_scan(hosts, errors=errors, no_password=False, systems=scan.systems, PROBES=[], vendor_table=lambda: {"F00000": "eero inc."})
        self.assertEqual(len(seen), 1)
        for part in ("api-user.e2ro.com", "not official", "Nothing is saved"):
            self.assertIn(part, seen[0])

    def test_addresses_behind_a_repeater_share_its_hardware_address(self):
        devices = self.run_scan({
            "10.0.0.1": ("Box", "plain", mac(1)), "10.0.0.2": ("WiFi Extender", "plain", mac(2)),
            "10.0.0.5": ("Phone", "plain", mac(2)), "10.0.0.8": ("Box too", "plain", mac(1)), "10.0.0.9": ("Desk", "plain", mac(9)),
        })
        self.assertEqual((devices["10.0.0.5"]["parent"], devices["10.0.0.5"]["guess"]), ("10.0.0.2", True))
        self.assertNotIn("10.0.0.8", devices)


class SwitchTables(unittest.TestCase):
    def test_three_levels_of_switches_and_an_unseen_one(self):
        # gw - sw1 - sw2 - sw3 - two PCs; a printer on sw1; two PCs behind something invisible on sw2 port 3
        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router"}}
        for n, kind in [(2, "switch"), (3, "switch"), (4, "switch"), (5, "pc"), (6, "pc"), (7, "printer"), (8, "pc"), (9, "pc")]:
            devices[f"d{n}"] = device(n, kind)
        behind_sw2 = [4, 5, 6, 8, 9]
        tables = {
            "d2": {"ports": {mac(1): 1, mac(7): 2, **{mac(n): 3 for n in [3, *behind_sw2]}}},
            "d3": {"ports": {mac(1): 1, mac(2): 1, mac(7): 1, **{mac(n): 2 for n in [4, 5, 6]}, mac(8): 3, mac(9): 3}},
            "d4": {"ports": {mac(1): 1, mac(3): 1, mac(5): 2, mac(6): 3}},
        }
        scan.snmp_apply(devices, tables, "gw")
        parent = {k: d.get("parent") for k, d in devices.items()}
        self.assertEqual(parent["d2"], "gw")
        self.assertEqual(parent["d3"], "d2")
        self.assertEqual(parent["d4"], "d3")
        self.assertEqual(parent["d7"], "d2")
        self.assertEqual((parent["d5"], parent["d6"]), ("d4", "d4"))
        self.assertEqual(parent["d8"], parent["d9"])
        self.assertTrue(devices[parent["d8"]]["guess"])
        self.assertEqual(parent[parent["d8"]], "d3")

    def network(self, *extra):
        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router"}, "d2": device(2, "switch")}
        devices.update({d["id"]: d for d in extra})
        return devices

    def test_wifi_devices_stay_on_their_access_point(self):
        phone = {**device(4, "phone", "d3"), "link": "wifi", "guess": False}
        devices = self.network(device(3, "ap"), phone, {**device(5, "phone"), "link": "wifi"})
        scan.snmp_apply(devices, {"d2": {"ports": {mac(1): 1, mac(3): 2, mac(4): 2, mac(5): 2}, "labels": {2: "ge-0/2"}, "poe": {2}}}, "gw")
        self.assertEqual((devices["d3"]["parent"], devices["d3"]["port"], devices["d3"]["poe"]), ("d2", "ge-0/2", True))
        self.assertEqual((devices["d4"]["parent"], devices["d4"]["guess"]), ("d3", False))
        self.assertEqual((devices["d5"]["parent"], devices["d5"]["link"], devices["d5"]["guess"]), ("d3", "wifi", True))
        self.assertFalse([k for k in devices if k.startswith("hidden")])

    def test_a_neighbour_that_announces_itself_is_added(self):
        devices = self.network()
        scan.snmp_apply(devices, {"d2": {"ports": {mac(1): 1}, "beside": {mac(6): {"port": 4, "name": "Hall access point"}}}}, "gw")
        self.assertEqual((devices[mac(6)]["parent"], devices[mac(6)]["port"], devices[mac(6)]["kind"]), ("d2", "4", "ap"))

    def test_no_circles(self):
        devices = self.network(device(3, "ap"))
        devices["d2"]["parent"] = "d3"
        scan.snmp_apply(devices, {"d2": {"ports": {mac(1): 1, mac(3): 2}}}, "gw")
        self.assertEqual((devices["d2"]["parent"], devices["d3"]["parent"]), ("gw", "d2"))

    def test_walk_stops_when_the_agent_repeats_itself(self):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as server:
            server.bind(("127.0.0.1", 0))
            server.settimeout(3)

            def agent():
                try:
                    while True:
                        _, address = server.recvfrom(4000)
                        binding = scan.ber(0x30, scan.ber_oid("1.3.6.1.2.1.1.5.0") + scan.ber(4, b"loop"))
                        pdu = scan.ber(0xA2, scan.ber_int(1) + scan.ber_int(0) + scan.ber_int(0) + scan.ber(0x30, binding))
                        server.sendto(scan.ber(0x30, scan.ber_int(1) + scan.ber(4, b"x") + pdu), address)
                except OSError:
                    pass

            threading.Thread(target=agent, daemon=True).start()
            rows = scan.snmp_walk("127.0.0.1", "x", "1.3.6.1.2.1.1", port=server.getsockname()[1])
        self.assertEqual(rows, [("5.0", b"loop")])


class Netgear(unittest.TestCase):
    def setUp(self):
        row = lambda n, way, ap: (f"<Device><IP>10.0.0.{n}</IP><Name>Thing {n}</Name><MAC>{mac(n)}</MAC>"
                                  f"<ConnectionType>{way}</ConnectionType><DeviceModel>---</DeviceModel><ConnAPMAC>{ap}</ConnAPMAC></Device>")
        answers = {
            "SOAPLogin": "",
            "GetAttachDevice2": "<m:GetAttachDevice2Response xmlns:m='x'><NewAttachDevice>" + row(5, "wired", "02:00:00:02:00:09")
            + row(6, "5GHz+6GHz", "02:00:00:03:00:09") + row(7, "2.4GHz", "02:00:00:02:00:09") + "</NewAttachDevice></m:GetAttachDevice2Response>",
            "GetAllSatellites": f"<CurrentSatellites><satellite><IP>10.0.0.3</IP><MAC>{mac(3)}</MAC><DeviceName>Upstairs</DeviceName>"
            f"<ModelName>RBE870</ModelName><ParentMac>{mac(2)}</ParentMac><BHConnType>5GHz+6GHz</BHConnType></satellite></CurrentSatellites>",
        }
        self.logins = 0

        def router(path, body, headers):
            method = headers["SOAPAction"].split("#")[1]
            self.logins += method == "SOAPLogin"
            ok = method != "SOAPLogin" or "<Password>a&amp;b&lt;</Password>" in body
            if method not in answers:
                return 404, {}, ""
            return 200, {"Set-Cookie": "s=1"}, f"<E><Body>{answers[method]}<ResponseCode>{'000' if ok else '401'}</ResponseCode></Body></E>"

        self.address = serve(self, router)

    def network(self, router="gw"):
        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router", "guess": False}, "d2": device(2, "mesh_router"), "d3": device(3), "d5": device(5)}
        if router == "d2":
            devices["gw"] = {**devices.pop("d2"), "id": "gw", "parent": None}
        return devices

    def test_a_wrong_password_is_sent_once(self):
        with self.assertRaises(scan.Refused):
            scan.netgear_read(self.address, None, "wrong")
        self.assertEqual(self.logins, 1)

    def read(self, devices, root):
        view = scan.netgear_read(self.address, None, "a&b<")
        view["nodes"][0]["ip"] = devices[root]["ip"]
        return placed(view, devices, root)

    def test_each_device_hangs_on_its_own_node(self):
        devices = self.network("d2")
        self.assertEqual(self.read(devices, "gw"), {
            3: (2, "wifi", "5GHz+6GHz", False), 5: (2, "wired", None, False),
            6: (3, "wifi", "5GHz+6GHz", False), 7: (2, "wifi", "2.4GHz", False)})
        self.assertEqual((devices["d3"]["kind"], devices["d3"]["name"]), ("mesh_satellite", "Upstairs"))
        self.assertIsNone(devices[mac(6)].get("model"))

    def test_behind_another_router_a_cable_is_not_certain(self):
        devices = self.network()
        found = self.read(devices, "d2")
        self.assertEqual(found[5], (2, "wired", None, True))
        self.assertEqual(found[6][0], 3)
        self.assertEqual(devices["d2"]["parent"], "gw")


class OtherMakers(unittest.TestCase):
    """Answers in the format of each maker, with made-up devices."""

    def test_fritz_box_repeater_and_powerline(self):
        def node(n, name, model, meshed, role, *interfaces):
            return {"uid": f"n{n}", "device_name": name, "device_model": model, "device_mac_address": mac(n), "is_meshed": meshed, "mesh_role": role,
                    "node_interfaces": [{"uid": f"i{n}{i}", "name": label, "type": kind, "mac_address": mac(n), "node_links": []}
                                        for i, (label, kind) in enumerate(interfaces)]}

        nodes = [node(1, "fritz.box", "FRITZ!Box 7590", True, "master", ("LAN:1", "LAN"), ("AP:5G:0", "WLAN"), ("PLC:1", "PLC")),
                 node(2, "Attic", "FRITZ!Repeater 3000", True, "slave", ("UPLINK:5G:0", "WLAN"), ("AP:2G:0", "WLAN")),
                 node(3, "Cellar", "FRITZ!Powerline 1260E", True, "slave", ("PLC:1", "PLC"), ("LAN:1", "LAN")),
                 node(4, "Phone", "", False, "unknown", ("", "WLAN")), node(5, "Desk", "", False, "unknown", ("", "LAN")),
                 node(6, "Gone", "", False, "unknown", ("", "LAN"))]
        for a, i, b, j, state in [(1, 1, 2, 0, "CONNECTED"), (1, 2, 3, 0, "CONNECTED"), (2, 1, 4, 0, "CONNECTED"),
                                  (3, 1, 5, 0, "CONNECTED"), (1, 0, 6, 0, "DISCONNECTED")]:
            line = {"uid": f"l{a}{b}", "state": state, "node_1_uid": f"n{a}", "node_2_uid": f"n{b}",
                    "node_interface_1_uid": f"i{a}{i}", "node_interface_2_uid": f"i{b}{j}"}
            nodes[a - 1]["node_interfaces"][i]["node_links"].append(line)
            nodes[b - 1]["node_interfaces"][j]["node_links"].append(line)
        view = scan.fritz_view({"nodes": nodes})
        self.assertEqual(placed(view), {2: (1, "wifi", "5GHz", False), 3: (1, "powerline", None, False),
                                        4: (2, "wifi", "2.4GHz", False), 5: (3, "wired", None, False)})
        self.assertEqual([n["kind"] for n in view["nodes"]], ["mesh_router", "repeater", "powerline"])

    def test_unifi_with_a_poe_switch(self):
        boxes = [{"mac": mac(1), "type": "udm", "name": "Gateway", "state": 1},
                 {"mac": mac(2), "type": "usw", "name": "Rack", "state": 1, "uplink": {"uplink_mac": mac(1), "uplink_remote_port": 4, "type": "wire"},
                  "port_table": [{"port_idx": 3, "poe_power": "6.2"}, {"port_idx": 5, "poe_power": "0.00"}]},
                 {"mac": mac(3), "type": "uap", "name": "Hall", "state": 1, "uplink": {"uplink_mac": mac(2), "uplink_remote_port": 3, "type": "wire"}},
                 {"mac": mac(4), "type": "uap", "name": "Garden", "state": 1, "uplink": {"uplink_mac": mac(3), "type": "wireless", "radio": "na"}}]
        stations = [{"mac": mac(5), "is_wired": True, "sw_mac": mac(2), "sw_port": 5, "hostname": "desk"},
                    {"mac": mac(6), "is_wired": False, "ap_mac": mac(4), "radio": "ng", "name": "Phone"}]
        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router", "guess": False}}
        self.assertEqual(placed(scan.unifi_view(boxes, stations), devices), {
            2: (1, "wired", None, False), 3: (2, "wired", None, False), 4: (3, "wifi", "5GHz", False),
            5: (2, "wired", None, False), 6: (4, "wifi", "2.4GHz", False)})
        self.assertEqual((devices[mac(3)]["port"], devices[mac(3)]["poe"], devices[mac(3)]["kind"]), ("3", True, "ap"))
        self.assertIsNone(devices[mac(5)].get("poe"))

    def test_asus_newer_radios(self):
        boxes = [{"mac": mac(1), "ap6g": mac(61), "ap5g_fh": mac(51)},
                 {"mac": mac(2), "online": "1", "re_path": "128", "pap6g": mac(61), "pap5g": mac(51)},
                 {"mac": mac(3), "online": "1", "re_path": "512", "papmlo": mac(2)},
                 {"mac": mac(4), "online": "1", "re_path": "10", "pap5g": mac(51), "ap5g_fh": mac(51)},
                 {"mac": mac(5), "online": "1", "re_path": "1", "plc_status": {"link": "1"}}]
        clients = {"maclist": [mac(20)], mac(2): {"isOnline": "1", "isWL": "0", "amesh_isRe": "1"},
                   **{mac(20 + n): {"isOnline": "1", "isWL": str(n), "amesh_papMac": mac(2)} for n in (3, 4, 5)}}
        self.assertEqual(placed(scan.asus_view(boxes, clients)), {
            2: (1, "wifi", "6GHz", False), 3: (2, "wifi", None, False), 4: (1, "wifi", "5GHz", False), 5: (1, "powerline", None, True),
            23: (2, "wifi", "5GHz", False), 24: (2, "wifi", "6GHz", False), 25: (2, "wifi", "6GHz", False)})

    def test_asus_login_and_aimesh(self):
        nodes = [{"mac": mac(1), "alias": mac(1), "model_name": "RT-AX88U", "ap5g": mac(1), "wired_mac": [mac(3)]},
                 {"mac": mac(2), "alias": "Attic", "model_name": "RT-AX58U", "online": "1", "re_path": "4", "pap5g": mac(1), "ap2g": "02:00:00:02:00:08"},
                 {"mac": mac(3), "alias": "Shed", "model_name": "RT-AX58U", "online": "1", "re_path": "1"},
                 {"mac": mac(4), "alias": "Off", "online": "0", "re_path": "4"}]
        clients = {"maclist": [mac(5)], "ClientAPILevel": "4", mac(5): {"name": "phone", "isOnline": "1", "isWL": "1", "amesh_papMac": mac(2)},
                   mac(6): {"name": "desk", "isOnline": "1", "isWL": "0"}, mac(7): {"name": "old", "isOnline": "0"}}

        def router(path, body, headers):
            if path == "/login.cgi":
                right = urllib.parse.parse_qs(body)["login_authorization"] == [base64.b64encode(b"admin:secret").decode()]
                return 200, {}, json.dumps({"asus_token": "t"} if right else {"error_status": "3"})
            if headers["Cookie"] != "asus_token=t":
                return 403, {}, ""
            return 200, {}, json.dumps({"get_cfg_clientlist": nodes} if "cfg" in body else {"get_clientlist": clients})

        address = serve(self, router)
        with self.assertRaises(scan.Refused):
            scan.asus_read(address, "admin", "wrong")
        self.assertEqual(placed(scan.asus_read(address, "admin", "secret")), {
            2: (1, "wifi", "5GHz", False), 3: (1, "wired", None, False), 5: (2, "wifi", "2.4GHz", False), 6: (1, "wired", None, False)})

    def test_linksys_velop(self):
        def thing(n, kind=None, way="Wired", above=None):
            return {"deviceID": f"id{n}", "friendlyName": f"Thing {n}", **({"nodeType": kind} if kind else {}),
                    "knownInterfaces": [{"macAddress": mac(n), "interfaceType": way}],
                    "connections": [{"macAddress": mac(n), "ipAddress": f"10.0.0.{n}", **({"parentDeviceID": above} if above else {})}]}

        output = {
            "devicelist/GetDevices": {"devices": [thing(1, "Master"), thing(2, "Slave"), thing(3, "Slave"), thing(4, None, "Wireless"),
                                                  thing(5, None, "Wired", "id3"), {**thing(6), "connections": []}]},
            "nodes/diagnostics/GetBackhaulInfo": {"backhaulDevices": [
                {"deviceUUID": "id2", "parentIPAddress": "10.0.0.1", "connectionType": "Wireless", "wirelessConnectionInfo": {"radioID": "5GHz"}},
                {"deviceUUID": "id3", "parentIPAddress": "10.0.0.2", "connectionType": "Wired"}]},
            "nodes/networkconnections/GetNodesWirelessNetworkConnections": {"nodeWirelessConnections": [
                {"deviceID": "id2", "connections": [{"macAddress": mac(4), "wireless": {"band": "2.4GHz"}}]}]},
        }

        def router(path, body, headers):
            action = headers["X-JNAP-Action"].replace("http://linksys.com/jnap/", "")
            if headers["X-JNAP-Authorization"] != "Basic " + base64.b64encode(b"admin:secret").decode():
                return 200, {}, json.dumps({"result": "_ErrorUnauthorized"})
            return 200, {}, json.dumps({"result": "OK", "output": output.get(action, {})})

        address = serve(self, router)
        with self.assertRaises(scan.Refused):
            scan.linksys_read(address, None, "wrong")
        self.assertEqual(placed(scan.linksys_read(address, None, "secret")), {
            2: (1, "wifi", "5GHz", False), 3: (2, "wired", None, False), 4: (2, "wifi", "2.4GHz", False), 5: (3, "wired", None, False)})

    def test_deco_with_its_encrypted_login(self):
        p, q = 2 ** 521 - 1, 2 ** 607 - 1  # two known primes make a key for the test
        n, d = p * q, pow(65537, -1, (p - 1) * (q - 1))
        size = (n.bit_length() + 7) // 8
        public = [f"{n:x}", "10001"]

        def opened(text):
            parts = [text[i:i + size * 2] for i in range(0, len(text), size * 2)]
            return "".join(pow(int(part, 16), d, n).to_bytes(size, "big").split(b"\0", 2)[2].decode() for part in parts)

        name = lambda text: base64.b64encode(text.encode()).decode()
        boxes = [{"mac": mac(1), "role": "master", "nickname": "living_room", "device_model": "X50", "device_ip": "10.0.0.1"},
                 {"mac": mac(2), "role": "slave", "custom_nickname": name("Attic"), "device_model": "X50", "device_ip": "10.0.0.2",
                  "previous": mac(1), "connection_type": ["band5"], "group_status": "connected"}]
        clients = {mac(1): [{"mac": mac(5), "name": name("Desk"), "wire_type": "wired", "online": True}],
                   mac(2): [{"mac": mac(6), "name": name("Phone"), "wire_type": "wireless", "connection_type": "band2_4", "online": True}]}
        secret = {}

        def router(path, body, headers):
            if "form=keys" in path:
                return 200, {}, json.dumps({"result": {"password": public}})
            if "form=auth" in path:
                return 200, {}, json.dumps({"result": {"seq": 1000, "key": public}})
            form = {k: v[0] for k, v in urllib.parse.parse_qs(body).items()}
            sign = dict(urllib.parse.parse_qsl(opened(form["sign"])))
            secret.update({k: v.encode() for k, v in sign.items() if k in "ki"})
            self.assertEqual(int(sign["s"]), 1000 + len(form["data"]))
            question = json.loads(scan.aes_cbc(secret["k"], secret["i"], base64.b64decode(form["data"]), True))
            if "form=login" in path:
                right = opened(question["params"]["password"]) == "secret" and sign["h"] == hashlib.md5(b"adminsecret").hexdigest()
                answer = {"error_code": 0, "result": {"stok": "token"}} if right else {"error_code": -5002, "result": {}}
            else:
                self.assertTrue(";stok=token/" in path and headers["Cookie"] == "sysauth=x")
                answer = {"error_code": 0, "result": {"device_list": boxes} if "device_list" in path else {"client_list": clients[question["params"]["device_mac"]]}}
            return 200, {"Set-Cookie": "sysauth=x; path=/"}, json.dumps({"data": base64.b64encode(scan.aes_cbc(secret["k"], secret["i"], json.dumps(answer).encode())).decode()})

        address = serve(self, router)
        with self.assertRaises(scan.Refused):
            scan.deco_read(address, None, "wrong")
        view = scan.deco_read(address, None, "secret")
        self.assertEqual(placed(view), {2: (1, "wifi", "5GHz", False), 5: (1, "wired", None, False), 6: (2, "wifi", "2.4GHz", False)})
        self.assertEqual(view["nodes"][1]["name"], "Attic")

    def test_devolo_powerline(self):
        def field(number, value):
            if isinstance(value, int):
                return bytes([number << 3, value])
            value = value.encode() if isinstance(value, str) else value
            size = len(value)
            return bytes([number << 3 | 2]) + (bytes([size]) if size < 128 else bytes([size & 127 | 128, size >> 7])) + value

        bare = lambda n: mac(n).replace(":", "").upper()
        near = field(1, "Magic 2 LAN") + field(7, bare(2)) + field(12, 1) + field(10, bare(1)) + field(10, bare(6))
        far = field(1, "Magic 2 WiFi") + field(5, "Cellar") + field(7, bare(3)) + field(10, bare(5)) + field(10, bare(6)) + field(11, "10.0.0.3")
        overview = field(1, field(1, near) + field(1, far))
        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router", "guess": False}, "d5": device(5),
                   "d4": {**device(4, "ap"), "link": "wired", "guess": False}, "d6": {**device(6, "phone", "d4"), "link": "wifi", "guess": False}}
        found = placed(scan.devolo_view(scan.proto(overview)), devices)
        self.assertEqual(found[3], (2, "powerline", None, False))
        self.assertEqual(found[5], (3, "wired", None, False))
        self.assertEqual(found[6][0], 4, "the access point saw this phone closer by")
        self.assertEqual(devices[mac(3)]["kind"], "powerline")


class MoreMakers(unittest.TestCase):
    """The same for makers that are recognised by how they answer. Each login is checked with a wrong password too."""

    def refuses_then_reads(self, read, address, user="admin"):
        with self.assertRaises(scan.Refused):
            read(address, user, "wrong")
        return read(address, user, "secret")

    def test_omada_with_a_switch_and_a_wireless_access_point(self):
        boxes = [{"mac": mac(n).replace(":", "-").upper(), "type": kind, "name": name, "ip": f"10.0.0.{n}", "statusCategory": state}
                 for n, kind, name, state in [(1, "gateway", "Gate", 1), (2, "switch", "Rack", 1), (3, "ap", "Hall", 1), (4, "ap", "Garden", 1), (8, "ap", "Off", 0)]]
        link = lambda n, kind, port=None, below=(): {"type": kind, "mac": boxes[n - 1]["mac"], "successors": list(below),
                                                     **({"wiredUpInfo": {"port": {"port": "1"}, "upLinkPort": {"port": port}}} if port else {})}
        tree = [link(1, "gateway", None, [link(2, "switch", "4", [link(3, "ap", "7", [link(4, "ap")])])])]
        clients = [{"mac": mac(5), "wireless": True, "apMac": mac(4), "radioId": 1, "name": "Phone"},
                   {"mac": mac(6), "wireless": False, "switchMac": mac(2), "port": 3, "name": "Desk"},
                   {"mac": mac(7), "wireless": True, "apMac": mac(3), "radioId": 3, "name": "Laptop"}]
        seen = []

        def controller(path, body, headers):
            seen.append(path)
            ok = lambda result: (200, {"Set-Cookie": "TPOMADA_SESSIONID=s; Path=/"}, json.dumps({"errorCode": 0, "msg": "Success.", "result": result}))
            if path == "/api/info":
                return ok({"controllerVer": "5.15.24.19", "apiVer": "3", "omadacId": "abc"})
            if path == "/abc/api/v2/login":
                return ok({"token": "t"}) if json.loads(body)["password"] == "secret" else (200, {}, json.dumps({"errorCode": -30109, "msg": "Invalid"}))
            self.assertEqual((headers["Csrf-Token"], headers["Cookie"]), ("t", "TPOMADA_SESSIONID=s"))
            site = "/abc/api/v2/sites/home/"
            if path == "/abc/api/v2/users/current":
                return ok({"privilege": {"sites": [{"name": "Home", "key": "home"}]}})
            if path == site + "topology":
                return ok({"topologyArray": tree})
            if path.startswith(site + "devices"):
                return ok(boxes)
            if path.startswith(site + "eaps/"):
                return ok({"wirelessLinked": path.endswith(boxes[3]["mac"])})
            if path.startswith(site + "clients"):
                return ok({"totalRows": len(clients), "data": clients})
            return ok({})

        address = serve(self, controller)
        self.assertEqual(scan.maker_of(address), "Omada")
        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router", "guess": False}}
        self.assertEqual(placed(self.refuses_then_reads(scan.omada_read, address), devices), {
            2: (1, "wired", None, False), 3: (2, "wired", None, False), 4: (3, "wifi", None, False),
            5: (4, "wifi", "5GHz", False), 6: (2, "wired", None, False), 7: (3, "wifi", "6GHz", False)})
        self.assertEqual((devices[mac(3)]["port"], devices[mac(6)]["port"]), ("7", "3"))
        self.assertEqual(seen[-1], "/abc/api/v2/logout")

    def openwrt(self, n, stations, uplink=None):
        """An access point with one radio (address n, last byte 2), and maybe a second one that is a guest of uplink."""
        radio = f"02:00:00:{n:02X}:00:02"
        calls = {
            ("system", "board"): {"hostname": f"ap{n}", "model": "Test board"},
            ("luci-rpc", "getWirelessDevices"): {"radio0": {"interfaces": [
                {"ifname": "ap0", "config": {"mode": "ap"}}, *([{"ifname": "sta0", "config": {"mode": "sta"}}] if uplink else [])]}},
            ("iwinfo", "info", "ap0"): {"bssid": radio, "frequency": 5180}, ("iwinfo", "info", "sta0"): {"bssid": uplink, "frequency": 2412},
            ("iwinfo", "assoclist", "ap0"): {"results": [{"mac": mac(s).upper(), "signal": -50} for s in stations]},
            ("iwinfo", "assoclist", "sta0"): {"results": [{"mac": uplink}]},
            ("luci-rpc", "getHostHints"): {mac(5).upper(): {"ipaddrs": ["10.0.0.5"], "name": "phone.lan"}, mac(6).upper(): {"ipaddrs": [], "name": "desk"}},
            ("luci-rpc", "getNetworkDevices"): {"br-lan": {"mac": mac(n).upper()}},
        }

        def box(path, body, headers):
            if path != "/ubus":
                return 404, {}, ""
            session, thing, method, values = json.loads(body)["params"]
            if (thing, method) == ("session", "login"):
                result = [0, {"ubus_rpc_session": "s"}] if values["password"] == "secret" else [6]
            elif session != "s":
                return 200, {}, json.dumps({"jsonrpc": "2.0", "id": 1, "error": {"code": -32002, "message": "Access denied"}})
            else:
                result = [0, calls.get((thing, method, values.get("device")), calls.get((thing, method), {}))]
            return 200, {}, json.dumps({"jsonrpc": "2.0", "id": 1, "result": result})

        return serve(self, box)

    def test_openwrt_access_points_are_all_asked(self):
        first, second = self.openwrt(2, [5]), self.openwrt(3, [6], uplink="02:00:00:02:00:02")
        self.assertEqual(scan.maker_of(first), "OpenWrt")
        self.refuses_then_reads(scan.openwrt_read, first, "root")
        system = {"label": "OpenWrt", "ips": [first, second], "user": "root", "read": scan.openwrt_read}
        with mock.patch("builtins.input", lambda _: ""), mock.patch.object(scan.getpass, "getpass", lambda _: "secret"):
            view = scan.ask_each(system, print)
        devices = {"gw": {"id": "gw", "mac": mac(1), "ip": "10.0.0.1", "kind": "router", "parent": None, "guess": False},
                   "d2": {**device(2), "ip": first}, "d3": {**device(3), "ip": second}, "d5": device(5), "d6": device(6)}
        self.assertEqual(placed(view, devices), {2: (1, None, None, True), 3: (2, "wifi", "2.4GHz", False),
                                                 5: (2, "wifi", "5GHz", False), 6: (3, "wifi", "5GHz", False)})
        self.assertEqual((devices["d2"]["kind"], devices["d3"]["kind"], devices["d5"]["name"]), ("ap", "repeater", "phone"))

    def test_only_boxes_that_refused_are_asked_again(self):
        asked, typed = [], iter(["first", "second"])

        def read(ip, user, password):
            asked.append((ip, password))
            if (ip, password) not in (("a", "first"), ("b", "second")):
                raise scan.Refused
            return {"nodes": [{"ip": ip}], "clients": []}

        with mock.patch("builtins.input", lambda _: ""), mock.patch.object(scan.getpass, "getpass", lambda _: next(typed)):
            view = scan.ask_each({"label": "X", "ips": ["a", "b"], "user": "root", "read": read}, lambda _: None)
        self.assertEqual(asked, [("a", "first"), ("b", "first"), ("b", "second")])
        self.assertEqual([n["ip"] for n in view["nodes"]], ["a", "b"])

    def test_mikrotik_radios_and_sockets(self):
        menus = {
            "system/identity": {"name": "Attic"}, "system/resource": {"board-name": "hAP ax2"},
            "interface/ethernet": [{"name": f"ether{i}", "mac-address": mac(2).upper()} for i in (1, 2, 3)],
            "interface/ethernet/poe": [{"name": "ether2", "poe-out-status": "powered-on"}],
            "interface/wifi": [{"name": "wifi1", "mac-address": "02:00:00:02:00:05", "channel.band": "5ghz-ax"}],
            "interface/wifi/registration-table": [{"interface": "wifi1", "mac-address": mac(5).upper(), "signal": "-50"}],
            "interface/bridge/host": [{"mac-address": mac(n).upper(), "on-interface": port, "local": "false"}
                                      for n, port in [(1, "ether1"), (3, "ether2"), (5, "wifi1"), (6, "ether3")]],
            "ip/dhcp-server/lease": [{"mac-address": mac(6).upper(), "address": "10.0.0.6", "host-name": "desk"}],
        }

        def box(path, body, headers):
            if headers["Authorization"] != "Basic " + base64.b64encode(b"admin:secret").decode():
                return 401, {"WWW-Authenticate": 'Basic realm="RouterOS"', "Content-Type": "application/json"}, '{"error":401}'
            menu = path.replace("/rest/", "")
            return (200, {}, json.dumps(menus[menu])) if menu in menus else (400, {}, '{"detail":"no such command","error":400}')

        address = serve(self, box)
        self.assertEqual(scan.maker_of(address), "MikroTik")
        view = self.refuses_then_reads(scan.mikrotik_read, address)
        devices = {"gw": {"id": "gw", "mac": mac(1), "ip": "10.0.0.1", "kind": "router", "parent": None, "guess": False},
                   "d2": {**device(2), "ip": address}, "d3": device(3, "ap"), "d5": device(5), "d6": device(6)}
        self.assertEqual(placed(view, devices)[5], (2, "wifi", "5GHz", False))
        scan.snmp_apply(devices, {"d2": view["tables"][0][1]}, "gw")
        self.assertEqual([(devices[k]["parent"], devices[k].get("port"), devices[k].get("poe")) for k in ("d3", "d5", "d6")],
                         [("d2", "ether2", True), ("d2", None, None), ("d2", "ether3", None)])
        self.assertEqual(devices["d6"]["name"], "desk")

    def test_keenetic_with_an_extender(self):
        hosts = [{"mac": mac(5), "ip": "10.0.0.5", "name": "Phone", "active": "yes", "mws": {"cid": "c2", "ap": "WifiMaster1/AccessPoint0"}},
                 {"mac": mac(6), "ip": "10.0.0.6", "name": "Laptop", "active": True, "ap": "WifiMaster0/AccessPoint0"},
                 {"mac": mac(7), "ip": "10.0.0.7", "name": "Desk", "active": True}, {"mac": mac(8), "active": False}]
        members = [{"cid": "c2", "mac": mac(2), "ip": "10.0.0.2", "known-host": "Attic", "model": "Extender",
                    "backhaul": {"ap": "WifiMaster1/Backhaul0", "root": "8000." + mac(1), "bridge": "8000." + mac(1)}}]
        proof = hashlib.sha256(("ch" + hashlib.md5(b"admin:Router:secret").hexdigest()).encode()).hexdigest()
        inside = []

        def router(path, body, headers):
            if path == "/auth" and body:
                inside.append(json.loads(body) == {"login": "admin", "password": proof} and headers["Cookie"] == "s=1")
                return (200 if inside[-1] else 401), {}, ""
            if path == "/auth":
                return 401, {"X-NDM-Realm": "Router", "X-NDM-Challenge": "ch", "Set-Cookie": "s=1; path=/"}, ""
            return 200, {}, json.dumps({"host": hosts} if "hotspot" in path else members)

        address = serve(self, router)
        self.assertEqual(scan.maker_of(address), "Keenetic")
        view = self.refuses_then_reads(scan.keenetic_read, address)
        view["nodes"][0]["ip"] = "10.0.0.1"
        self.assertEqual(placed(view), {2: (1, "wifi", "5GHz", False), 5: (2, "wifi", "5GHz", False), 6: (1, "wifi", "2.4GHz", False),
                                        7: (1, None, None, True)})

    def test_xiaomi_mesh(self):
        rows = [{"mac": mac(2), "name": "Attic", "isap": 8, "parent": "", "online": 1, "type": 2, "ip": [{"ip": "10.0.0.2"}]},
                {"mac": mac(5), "name": "Phone", "isap": 0, "parent": mac(2), "online": 1, "type": 1, "ip": [{"ip": "10.0.0.5"}]},
                {"mac": mac(6), "name": "Desk", "isap": 0, "parent": "", "online": 1, "type": 0, "ip": []}, {"mac": mac(7), "online": 0}]

        def router(path, body, headers):
            if path.endswith("topo_graph"):
                return 200, {}, '{"graph": {}, "code": 0}'
            if path.endswith("init_info"):
                return 200, {}, '{"newEncryptMode": 1}'
            if path.endswith("login"):
                form = dict(urllib.parse.parse_qsl(body))
                sha = lambda text: hashlib.sha256(text.encode()).hexdigest()
                right = form["password"] == sha(form["nonce"] + sha("secret" + "a2ffa5c9be07488bbb04a3a47d3c5f6a"))
                return 200, {}, '{"code": 0, "token": "t"}' if right else '{"code": 401, "msg": "not auth"}'
            return 200, {}, json.dumps({"list": rows} if ";stok=t/" in path else {"code": 401})

        address = serve(self, router)
        self.assertEqual(scan.maker_of(address), "Xiaomi")
        view = self.refuses_then_reads(scan.xiaomi_read, address)
        view["nodes"][0]["ip"] = "10.0.0.1"
        self.assertEqual(placed(view), {2: (1, "wifi", "5GHz", False), 5: (2, "wifi", "2.4GHz", False), 6: (1, "wired", None, False)})

    def test_huawei_mesh(self):
        tree = [{"MACAddress": mac(2), "HiLinkType": "Device", "ConnectedDevices": [{"MACAddress": mac(5), "HiLinkType": "None"}]},
                {"MACAddress": mac(6), "HiLinkType": "None"}]
        hosts = [{"MACAddress": mac(n), "ActualName": name, "IPAddress": f"10.0.0.{n}", "InterfaceType": way, "Active": True}
                 for n, name, way in [(2, "Attic", "5GHz"), (5, "Phone", "2.4GHz"), (6, "Desk", "LAN2")]]
        salt, state = "aa" * 32, {}

        def router(path, body, headers):
            token = {"csrf_param": "p", "csrf_token": f"t{len(state)}"}
            if path == "/html/index.html":
                return 200, {"Set-Cookie": "s=1; path=/"}, '<meta name="csrf_param" content="p"/><meta name="csrf_token" content="t"/>'
            data = json.loads(body)["data"] if body else {}
            if path.endswith("login_nonce"):
                state.update(first=data["firstnonce"], server=data["firstnonce"] + "ff")
                return 200, {}, json.dumps({"servernonce": state["server"], "salt": salt, "iterations": 100, **token})
            if path.endswith("login_proof"):
                # Checked the way the router does it: only the stored key is known there, never the password.
                salted = hashlib.pbkdf2_hmac("sha256", b"secret", bytes.fromhex(salt), 100, 32)
                stored = hashlib.sha256(hmac.new(b"Client Key", salted, hashlib.sha256).digest()).digest()
                sign = hmac.new(",".join([state["first"], state["server"], state["server"]]).encode(), stored, hashlib.sha256).digest()
                key = bytes(a ^ b for a, b in zip(bytes.fromhex(data["clientproof"]), sign))
                return 200, {}, json.dumps({"err": 0 if hashlib.sha256(key).digest() == stored else 1, **token})
            return 200, {}, "while(1); /*" + json.dumps(tree if "topology" in path else hosts if "HostInfo" in path else {}) + "*/"

        address = serve(self, router)
        self.assertEqual(scan.maker_of(address), "Huawei")
        view = self.refuses_then_reads(scan.huawei_read, address)
        view["nodes"][0]["ip"] = "10.0.0.1"
        self.assertEqual(placed(view), {2: (1, "wifi", "5GHz", False), 5: (2, "wifi", "2.4GHz", False), 6: (1, "wired", None, False)})

    def test_synology_says_when_it_does_not_know(self):
        rows = [{"mac": mac(5), "hostname": "Phone", "ip_addr": "10.0.0.5", "is_online": True, "is_wireless": True, "band": "5G-2", "mesh_node_id": 0},
                {"mac": mac(6), "hostname": "Tablet", "ip_addr": "10.0.0.6", "is_online": True, "is_wireless": True, "band": "2.4G", "mesh_node_id": 3,
                 "mesh_node_name": "Attic"}, {"mac": mac(7), "is_online": False}]

        def router(path, body, headers):
            form = dict(urllib.parse.parse_qsl(body))
            if form["method"] == "login" and form["passwd"] != "secret":
                return 200, {}, '{"success": false, "error": {"code": 400}}'
            data = {"query": {"SYNO.Core.Network.NSM.Device": {"maxVersion": 5}}, "login": {"sid": "s"}, "get": {"devices": rows}}
            return 200, {}, json.dumps({"success": True, "data": data.get(form["method"], {})})

        address = serve(self, router)
        with mock.patch.object(scan, "synology_base", lambda ip: f"http://{ip}/webapi"), mock.patch.object(scan, "NOTES", []) as notes:
            view = self.refuses_then_reads(scan.synology_read, address)
            self.assertIn("Attic", " ".join(notes))
        view["nodes"][0]["ip"] = "10.0.0.1"
        self.assertEqual(placed(view), {5: (1, "wifi", "5GHz", False), 6: (1, "wifi", "2.4GHz", True)})

    def test_ruckus_login_stays_on_this_network(self):
        def box(target):
            def answer(url, *_, **__):
                raise scan.urllib.error.HTTPError(url, 302, "", {"Location": target}, None)
            with mock.patch.object(scan, "ask_box", answer):
                return scan.ruckus_login_page("10.0.0.2")

        self.assertEqual(box("https://10.0.0.3/admin/login.jsp?x=1"), "https://10.0.0.3/admin/login.jsp")
        self.assertIsNone(box("https://example.com/admin/login.jsp"))
        self.assertIsNone(box("http://10.0.0.3/admin/login.jsp"))

    def test_ruckus_devices(self):
        view = scan.ruckus_view([{"mac": mac(2), "ip": "10.0.0.2", "devname": "Hall"}, {"mac": mac(3), "ip": "10.0.0.3", "devname": "Attic"}],
                                [{"mac": mac(5), "ap": mac(3), "hostname": "phone", "radio-band": "5g"}])
        self.assertEqual(placed(view), {2: (1, None, None, True), 3: (1, None, None, True), 5: (3, "wifi", "5GHz", False)})


class Eero(unittest.TestCase):
    """The one system that is read from its maker's servers. Here a made-up server on this computer plays them."""

    def box(self, n, **more):
        return {"url": f"/2.2/eeros/{n}", "serial": f"S{n}", "mac_address": mac(n).upper(), "ip_address": f"10.0.0.{n}",
                "location": f"Room {n}", "model": "eero 6", "heartbeat_ok": True, **more}

    def client(self, n, at, **more):
        return {"mac": mac(n), "ip": f"10.0.0.{n}", "hostname": f"thing-{n}", "connected": True, "connection_type": "wireless",
                "source": {"url": f"/2.2/eeros/{at}"}, "interface": {"frequency": "5", "frequency_unit": "GHz"}, **more}

    def cable(self, *rooms):
        return {"statuses": [{"neighbor": None}, *({"neighbor": {"type": "EERO", "metadata": {"location": f"Room {r}"}}} for r in rooms)]}

    def sign_in(self, typed, codes=("1234",)):
        asked, said, prompts = [], [], []
        boxes = [self.box(1, gateway=True), self.box(2, wireless_upstream_node={"name": "Room 1"})]

        def answer(path, body, headers):
            asked.append(path)
            form = dict(urllib.parse.parse_qsl(body))
            data = lambda d: (200, {}, json.dumps({"meta": {"code": 200}, "data": d}))
            if path == "/2.2/login":
                return data({"user_token": "tok"}) if form == {"login": "me@example.com"} else (404, {}, "{}")
            if headers.get("X-User-Token") != "tok":
                return 401, {}, "{}"
            if path == "/2.2/login/verify":
                return data({}) if form["code"] in codes else (401, {}, "{}")
            return {"/2.2/account": data({"networks": {"count": 2, "data": [{"url": "/2.2/networks/7"}, {"url": "/2.2/networks/8"}]}}),
                    "/2.2/networks/7/eeros": data([self.box(90, gateway=True)]),
                    "/2.2/networks/8/eeros": data(boxes),
                    "/2.2/networks/8/devices": data([self.client(20, 2)]),
                    "/2.2/logout": data({})}.get(path, (500, {}, ""))

        typed = iter(typed)
        where = serve(self, answer)
        with mock.patch.object(scan, "EERO", f"http://{where}"), mock.patch("builtins.input", lambda text: prompts.append(text) or next(typed)):
            view = scan.ask_eero(said.append, {mac(1), mac(2)})
        return view, asked, said

    def test_reads_only_the_network_this_computer_is_on_and_signs_out(self):
        view, asked, _ = self.sign_in(["me@example.com", "1234"])
        self.assertEqual(placed(view), {2: (1, "wifi", None, False), 20: (2, "wifi", "5GHz", False)})
        self.assertNotIn("/2.2/networks/7/devices", asked)
        self.assertEqual(asked[-1], "/2.2/logout")

    def test_nothing_is_sent_when_the_owner_skips_it(self):
        self.assertEqual(self.sign_in([""])[:2], (None, []))

    def test_a_wrong_code_gets_one_more_try(self):
        view, asked, said = self.sign_in(["me@example.com", "9", "1234"])
        self.assertEqual(len(view["clients"]), 1)
        self.assertIn("not accepted", said[0])
        view, asked, _ = self.sign_in(["me@example.com", "9", "9"])
        self.assertIsNone(view)
        self.assertNotIn("/2.2/account", asked)

    def test_an_unknown_account_is_said(self):
        view, _, said = self.sign_in(["you@example.com"])
        self.assertIsNone(view)
        self.assertIn("Amazon", said[0])

    def test_follows_cables_from_the_gateway_down(self):
        # 1 (gateway) - 2 - 3 on cables, 4 by radio on 3, and 5 on a cable behind 4. Each box names all its neighbours.
        boxes = [self.box(3, connection_type="WIRED", ethernet_status=self.cable(2)), self.box(2, connection_type="WIRED", ethernet_status=self.cable(3, 1)),
                 self.box(5, connection_type="WIRED", ethernet_status=self.cable(4)), self.box(1, gateway=True, ethernet_status=self.cable(2)),
                 self.box(4, connection_type="WIRELESS", wireless_upstream_node={"name": "Room 3"})]
        self.assertEqual(placed(scan.eero_view(boxes, [])), {2: (1, "wired", None, False), 3: (2, "wired", None, False),
                                                             4: (3, "wifi", None, False), 5: (4, "wired", None, False)})

    def test_what_eero_does_not_say_stays_a_guess(self):
        boxes = [self.box(1, gateway=True), self.box(2, location="Hall"), self.box(3, location="Hall")]
        clients = [self.client(20, 0, source={"location": "Hall"}), self.client(21, 0, source=None, connection_type="wired"),
                   self.client(22, 0, source={"serial_number": "S3"}, interface={"frequency": "2437", "frequency_unit": "MHz"}),
                   self.client(23, 2, connected=False)]
        result = placed(scan.eero_view(boxes, clients))
        self.assertEqual(result[2], (1, None, None, True))
        self.assertEqual(result[20], (1, "wifi", "5GHz", True))
        self.assertEqual(result[21], (1, "wired", None, True))
        self.assertEqual(result[22], (3, "wifi", "2.4GHz", False))
        self.assertNotIn(23, result)

    def test_its_certificate_is_checked_and_redirects_are_not_followed(self):
        self.assertTrue(scan.EERO.startswith("https://"))
        opened = []
        real = scan.urllib.request.build_opener
        with mock.patch.object(scan.urllib.request, "build_opener", lambda *h: opened.append(h) or real(*h)):
            with mock.patch.object(scan, "EERO", "http://" + serve(self, lambda *_: (302, {"Location": "http://127.0.0.1:1/"}, ""))):
                with self.assertRaises(scan.urllib.error.HTTPError):
                    scan.eero_ask("/2.2/account", "tok")
        self.assertEqual(opened, [(scan.NoRedirect,)])  # no handler that switches the certificate check off


class TwoSystems(unittest.TestCase):
    """A router of one maker and access points of another both know the same devices. The order of asking must not matter."""

    def views(self):
        router = {"nodes": [{"mac": mac(1), "kind": "router", "base": True}], "clients": [
            {"mac": mac(3), "at": mac(1), "link": "wired", "port": "2", "name": "access-point"},
            {"mac": mac(5), "at": mac(1), "link": "wired", "port": "2", "name": "Phone"}, {"mac": mac(6), "at": mac(1), "link": "wired", "port": "1"}]}
        points = {"nodes": [{"mac": mac(3), "macs": ["02:00:00:03:00:02"], "kind": "ap", "name": "Hall"}],
                  "clients": [{"mac": mac(5), "at": "02:00:00:03:00:02", "link": "wifi", "band": "5GHz"}]}
        return router, points

    def test_the_closer_measurement_wins_in_both_orders(self):
        for turned in (False, True):
            devices = {"gw": {"id": "gw", "mac": mac(1), "ip": "10.0.0.1", "kind": "router", "parent": None, "guess": False},
                       **{f"d{n}": device(n) for n in (3, 5, 6)}}
            for view in self.views()[::-1] if turned else self.views():
                found = placed(view, devices)
            self.assertEqual({n: p[:2] + p[3:] for n, p in found.items()},
                             {3: (1, "wired", False), 5: (3, "wifi", False), 6: (1, "wired", False)}, f"turned: {turned}")
            self.assertEqual(devices["d3"]["name"], "Hall")

    def test_a_repeater_with_two_addresses_becomes_one_device(self):
        devices = {"gw": {"id": "gw", "mac": mac(1), "ip": "10.0.0.1", "kind": "router", "parent": None, "guess": False}, "d2": device(2),
                   mac(9): {"id": mac(9), "mac": mac(9), "parent": "gw", "link": "wifi", "band": "5GHz", "guess": False}}
        found = placed({"nodes": [{"ip": "10.0.0.2", "mac": None, "macs": [mac(2), mac(9)], "kind": "repeater"}], "clients": []}, devices)
        self.assertEqual(found, {2: (1, "wifi", "5GHz", False)})

    def test_a_router_used_as_access_point_does_not_become_the_middle(self):
        devices = {"gw": {"id": "gw", "mac": mac(1), "ip": "10.0.0.1", "kind": "router", "parent": None, "guess": False}, "d2": device(2), "d6": device(6)}
        view = {"nodes": [{"ip": "10.0.0.2", "mac": None, "kind": "router", "base": True}],
                "clients": [{"mac": mac(5), "at": "base", "link": "wifi", "band": "5GHz"}]}
        self.assertEqual(scan.apply_view(devices, view, "gw", "gw"), "gw")
        self.assertEqual((devices["d2"]["kind"], devices[mac(5)]["parent"], devices["d6"]["parent"]), ("ap", "d2", "gw"))

    def test_a_port_does_not_beat_the_box_behind_it(self):
        def network(at):
            devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router"}, "d2": device(2, "switch"), "d3": device(3, "powerline"),
                       "d5": {**device(5, "pc", at), "link": "wired", "guess": False}}
            scan.snmp_apply(devices, {"d2": {"ports": {mac(1): 1, mac(3): 2, mac(5): 2 if at == "d3" else 4}}}, "gw")
            return devices["d5"]["parent"], devices["d3"]["parent"]
        self.assertEqual(network("d3"), ("d3", "d2"))
        self.assertEqual(network("gw"), ("d2", "d2"))


class Encryption(unittest.TestCase):
    """Published test values of FIPS 197 and NIST SP 800-38A."""

    def test_aes(self):
        plain = bytes.fromhex("00112233445566778899aabbccddeeff")
        for size, out in [(16, "69c4e0d86a7b0430d8cdb78070b4c55a"), (32, "8ea2b7ca516745bfeafc49904b496089")]:
            keys = scan.aes_keys(bytes(range(size)))
            self.assertEqual(scan.aes_block(keys, plain).hex(), out)
            self.assertEqual(scan.aes_block(keys, bytes.fromhex(out), True), plain)
        key = bytes.fromhex("603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4")
        start = bytes.fromhex("f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff")
        self.assertEqual(scan.aes_ctr(key, start, bytes.fromhex("6bc1bee22e409f96e93d7e117393172a")).hex(), "601ec313775789a5b7a7f504bbf3d228")

    def test_the_tab_gets_it_and_the_server_cannot_read_it(self):
        got = {}

        def server(path, body, headers):
            got.update(path=path, body=body)
            return (200 if len(got["body"]) else 404), {}, "{}"

        site, code = f"http://{serve(self, server)}/my-network", "A" * 22
        result = {"netvizScan": 1, "devices": [{"name": "Secret name"}]}
        self.assertFalse(scan.to_open_tab(result, site, None))
        self.assertTrue(scan.to_open_tab(result, site, code))
        self.assertNotIn(code, got["path"] + got["body"])
        data = json.loads(got["body"])["data"]
        raw = base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))
        derive = lambda use: hmac.new(code.encode(), use, hashlib.sha256).digest()
        self.assertEqual(hmac.new(derive(b"netviz seal"), raw[:-32], hashlib.sha256).digest(), raw[-32:])
        self.assertEqual(json.loads(gzip.decompress(scan.aes_ctr(derive(b"netviz lock"), raw[:16], raw[16:-32]))), result)


class Result(unittest.TestCase):
    def test_types_from_what_devices_say(self):
        for text, kind in [("Philips hue _hue", "hub"), ("Sonos Era 100", "speaker"), ("HP LaserJet _ipp", "printer"),
                           ("RBE870", "mesh_router"), ("Orbi satellite", "mesh_satellite"), ("Dell 5510", "unknown"),
                           ("Sonos Arc _airplay", "speaker"), ("devolo Magic 2 WiFi", "powerline"), ("TL-WPA8631P", "powerline"),
                           ("FRITZ!Repeater 3000", "repeater"), ("RE650", "repeater"), ("Deco X50", "mesh_router"), ("GS308E", "switch"),
                           ("Synology DiskStation", "nas"), ("PlayStation 5", "console")]:
            self.assertEqual(scan.kind_of(text), kind, text)

    def test_link_keeps_the_data_behind_the_hash(self):
        link = scan.link_for({"netvizScan": 1, "devices": []}, "https://example.test/my-network")
        address, packed = link.split("#scan=")
        self.assertEqual(address, "https://example.test/my-network")
        data = gzip.decompress(base64.urlsafe_b64decode(packed + "=" * (-len(packed) % 4)))
        self.assertEqual(json.loads(data)["netvizScan"], 1)


def answers(routes, status=200, headers=None):
    """A fake box: the first route whose text is in the path (and, if given, in the body) answers with its JSON."""
    def answer(path, body, _):
        for key, out in routes:
            where, _, what = key.partition(" ")
            if where in path and what in body:
                if isinstance(out, tuple):
                    return out
                return status, headers or {}, out if isinstance(out, str) else json.dumps(out)
        return 404, {}, "{}"
    return answer


def behind(where):
    """A network whose gateway is the fake box: a reader that gives no hardware address for itself is found by this."""
    return {"gw": {"id": "gw", "mac": mac(1), "ip": where, "kind": "router", "parent": None, "guess": False}}


class HiddenDevices(unittest.TestCase):
    """Switches, access points and extenders that answer nothing, found by what they leave behind."""

    def behind_one_port(self, *devices_, labels=None):
        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router"}, "d2": device(2, "switch")}
        devices.update({d["id"]: d for d in devices_})
        ports = {mac(1): 1, **{d["mac"]: 3 for d in devices_ if d["mac"]}}
        scan.snmp_apply(devices, {"d2": {"ports": ports, "labels": labels or {}}}, "gw")
        return devices, [d for k, d in devices.items() if k.startswith("hidden")]

    def test_two_computers_on_one_socket_mean_a_switch(self):
        devices, hidden = self.behind_one_port(device(3, "pc"), device(4, "pc"))
        self.assertEqual([h["kind"] for h in hidden], ["switch"])
        self.assertEqual({devices["d3"]["parent"], devices["d4"]["parent"]}, {hidden[0]["id"]})

    def test_virtual_machines_are_not_a_switch(self):
        vm = {**device(4, "unknown"), "mac": "00:0c:29:00:00:04"}
        container = {**device(5), "mac": "02:11:22:00:00:05", "weak_kind": True}
        _, hidden = self.behind_one_port(device(3, "pc"), vm, container)
        self.assertEqual(hidden, [])

    def test_a_phone_on_a_socket_means_an_access_point(self):
        devices, hidden = self.behind_one_port(device(3, "phone"))
        self.assertEqual([h["kind"] for h in hidden], ["ap"])
        self.assertEqual((devices["d3"]["parent"], devices["d3"]["link"]), (hidden[0]["id"], "wifi"))

    def test_a_guessed_phone_is_not_enough(self):
        _, hidden = self.behind_one_port({**device(3, "phone"), "weak_kind": True})
        self.assertEqual(hidden, [])

    def test_a_known_access_point_on_the_socket_explains_the_phone(self):
        devices, hidden = self.behind_one_port(device(3, "ap"), device(4, "phone"))
        self.assertEqual(hidden, [])
        self.assertEqual(devices["d4"]["parent"], "d3")

    def test_a_radio_of_the_box_is_not_a_socket(self):
        devices, hidden = self.behind_one_port(device(3, "pc"), device(4, "pc"), labels={3: "wlan0"})
        self.assertEqual(hidden, [])
        self.assertEqual((devices["d3"]["parent"], devices["d3"]["link"], devices["d3"]["guess"]), ("d2", "wifi", True))

    def test_the_socket_of_a_sagemcom_is_not_a_radio(self):
        _, hidden = self.behind_one_port(device(3, "pc"), device(4, "pc"), labels={3: "PHY1"})
        self.assertEqual([h["kind"] for h in hidden], ["switch"])

    def shared(self, *names, weak=False, me=None):
        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router"}}
        for n, name in enumerate(names, 3):
            devices[f"d{n}"] = {**device(n), "mac": mac(9), "name": name, "weak": weak}
        scan.share_addresses(devices, "gw", me)
        return devices

    def test_two_names_behind_one_hardware_address_mean_an_extender(self):
        devices = self.shared("anna-phone", "printer")
        box = devices[f"hidden-{mac(9)}"]
        self.assertEqual((box["kind"], devices["d3"]["parent"], devices["d4"]["parent"]), ("repeater", box["id"], box["id"]))

    def test_the_device_that_owns_the_shared_address_is_the_box(self):
        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router"}}
        for n, name in ((3, "surround"), (4, "soundbar")):
            devices[f"d{n}"] = {**device(n, "speaker"), "mac": mac(9), "name": name, "weak": False}
        scan.share_addresses(devices, "gw", None, {mac(9): "d4"})
        self.assertFalse([k for k in devices if k.startswith("hidden")])
        self.assertEqual((devices["d3"]["parent"], devices["d3"]["mac"], devices["d4"]["mac"]), ("d4", None, mac(9)))

    def test_the_router_moves_the_soundbar_and_its_speakers_stay_on_it(self):
        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router", "ip": "10.0.0.1"}}
        for n, name in ((3, "rear"), (4, "soundbar")):
            devices[f"d{n}"] = {**device(n, "speaker"), "mac": mac(9), "name": name, "weak": False, "ip": f"10.0.0.{n}"}
        scan.share_addresses(devices, "gw", None, {mac(9): "d4"})
        view = {"nodes": [{"mac": mac(2), "kind": "mesh_satellite", "name": "Attic", "parent": None, "ip": None}],
                "clients": [{"mac": mac(9), "at": mac(2), "link": "wifi", "name": None, "ip": None}], "names": {}, "tables": []}
        scan.apply_view(devices, view, "gw", "gw")
        self.assertNotEqual(devices["d4"]["parent"], "gw")
        self.assertEqual(devices["d3"]["parent"], "d4")

    def test_one_device_with_two_addresses_is_no_extender(self):
        self.assertFalse([k for k in self.shared("nas.local", "nas.fritz.box") if k.startswith("hidden")])
        self.assertFalse([k for k in self.shared("a", "b", weak=True) if k.startswith("hidden")])
        self.assertFalse([k for k in self.shared("a", "b", me="d3") if k.startswith("hidden")])


class Livebox(unittest.TestCase):
    def box(self, password="right", tree=None):
        def answer(path, body, headers):
            asked = json.loads(body)
            if asked["method"] == "createContext":
                ok = asked["parameters"]["password"] == password
                return 200, {"Set-Cookie": "sid=1"}, json.dumps({"data": {"contextID": "c"}} if ok else {"errors": [{"error": 1}]})
            if asked["method"] == "buildTopology":
                return 200, {}, json.dumps({"status": tree or []})
            return 200, {}, "{}"
        return serve(self, answer)

    def test_a_wrong_password(self):
        with self.assertRaises(scan.Refused):
            scan.livebox_read(self.box(), None, "wrong")

    def test_places_devices_on_the_box_and_on_the_repeater(self):
        node = lambda n, tags, children=(), **more: {"Key": mac(n), "Tags": tags, "Children": list(children), "Name": f"n{n}", **more}
        interface = lambda tags, children, **more: {"Key": "if", "Tags": f"interface {tags}", "Children": children, **more}
        radio = lambda *children: interface("vap", list(children), OperatingFrequencyBand="5GHz")
        tree = [{"Key": "root", "Tags": "physical", "Children": [
            interface("eth", [node(2, "physical", [radio(node(3, "physical", Active=True))], Active=True)], Name="eth1"),
            interface("eth", [node(4, "physical", Active=True), node(5, "physical", Active=False)], Name="eth2"),
            radio(node(6, "physical", Active=True)),
            {"Key": "phone", "Tags": "voice", "Children": [node(7, "physical", Active=True)]},
        ]}]
        where = self.box(tree=tree)
        view = scan.livebox_read(where, None, "right")
        self.assertEqual(placed(view, behind(where)), {2: (1, "wired", None, False), 3: (2, "wifi", "5GHz", False),
                                        4: (1, "wired", None, False), 6: (1, "wifi", "5GHz", False)})
        self.assertEqual(view["tables"][0][1]["ports"], {mac(2): "eth1", mac(4): "eth2"})


class Freebox(unittest.TestCase):
    def read(self, state="granted"):
        def host(n, point=None, **more):
            return {"l2ident": {"id": mac(n), "type": "mac_address"}, "primary_name": f"n{n}", "active": True,
                    "access_point": point, **more}
        gateway = {"type": "gateway", "mac": mac(1), "connectivity_type": "wifi", "wifi_information": {"band": "5g"}}
        hosts = [host(2, {"type": "gateway", "connectivity_type": "ethernet"}), host(3, {"type": "repeater", "mac": mac(2), "connectivity_type": "wifi"}),
                 host(4, gateway), host(5, gateway, active=False), host(6)]
        ok = lambda result: {"success": True, "result": result}
        where = serve(self, answers([
            ("/api_version", {"api_base_url": "/api/", "api_version": "11.0"}),
            ("/login/authorize/7", ok({"status": state})), ("/login/authorize/", ok({"app_token": "t", "track_id": 7})),
            ("/login/session/", ok({"session_token": "s"})), ("/login/logout/", ok(None)), ("/login/", ok({"challenge": "c"})),
            ("/lan/browser/pub/", ok(hosts)), ("/repeater/", ok([{"main_mac": mac(2), "name": "Upstairs"}])),
            ("/lan/browser/wifiguest/", (403, {}, json.dumps({"success": False, "error_code": "insufficient_rights"}))),
        ]))
        with mock.patch("builtins.input", lambda _: "y"), mock.patch.object(scan, "NOTES", []):
            return scan.ask_freebox({"ips": [where]}, lambda _: None), behind(where)

    def test_places_devices_and_keeps_an_unknown_one_a_guess(self):
        self.assertEqual(placed(*self.read()), {2: (1, "wired", None, False), 3: (2, "wifi", None, False),
                                               4: (1, "wifi", "5GHz", False), 6: (1, None, None, True)})

    def test_not_allowed_on_the_box(self):
        self.assertIsNone(self.read("denied")[0])


class Sagemcom(unittest.TestCase):
    def box(self, password="right"):
        self.logins = []

        def answer(path, body, headers):
            if path != "/cgi/json-req":
                return 404, {}, "{}"
            request = json.loads(urllib.parse.parse_qs(body)["req"][0])["request"]
            reply = lambda error, value=None: (200, {}, json.dumps({"reply": {"error": {"description": error}, "actions": [
                {"callbacks": [{"parameters": {"id": 5, "nonce": "n", "value": value}}]}]}}))
            if not request["actions"]:
                return reply("XMO_INVALID_SESSION_ERR")
            if request["actions"][0]["method"] == "logIn":
                self.logins.append(request["auth-key"])
                digest = lambda text: hashlib.md5(text.encode()).hexdigest()
                right = digest(f"{digest(f'admin::{digest(password)}')}:0:{request['cnonce']}:JSON:/cgi/json-req")
                return reply("XMO_REQUEST_NO_ERR" if request["auth-key"] == right else "XMO_AUTHENTICATION_ERR")
            wifi = lambda n, ssid, **more: {"PhysAddress": mac(n), "InterfaceType": "WiFi", "Active": True, "Layer1Interface": "Device/WiFi/Radios/Radio[RADIO5G]",
                                           "AssociatedDevice": f"Device/WiFi/AccessPoints/AccessPoint[Alias='{ssid}']/AssociatedDevices/AssociatedDevice[1]", **more}
            return reply("XMO_REQUEST_NO_ERR", [wifi(2, "PRIV0"), wifi(3, "VID1_BH"), wifi(4, "PRIV0", Active=False),
                                                {"PhysAddress": mac(5), "InterfaceType": "Ethernet", "Layer1Interface": "Device/Ethernet/Interfaces/Interface[PHY1]"}])
        return serve(self, answer)

    def setUp(self):
        scan.SAGEMCOM_OTHER_WAY.clear()

    def test_only_its_own_wifi_is_sure(self):
        where = self.box()
        view = scan.sagemcom_read(where, "admin", "right")
        self.assertEqual(placed(view, behind(where)), {2: (1, "wifi", "5GHz", False), 3: (1, "wifi", "5GHz", True), 5: (1, "wired", None, True)})
        self.assertEqual(view["tables"][0][1]["ports"], {mac(5): "LAN 1"})

    def test_a_wrong_password_is_tried_once(self):
        with self.assertRaises(scan.Refused), mock.patch("sys.stderr", io.StringIO()):
            scan.sagemcom_read(self.box(), "admin", "wrong")
        self.assertEqual(len(self.logins), len(set(self.logins)))  # md5 and sha512 once each, never the same twice
        self.assertLessEqual(len(self.logins), 2)

    def test_newer_firmware(self):
        asked = []

        def answer(path, body, headers):
            asked.append(path)
            if path == "/api/v1/login":
                return (200, {"Set-Cookie": "s=1"}, "{}") if "password=right" in body else (401, {}, "{}")
            if path == "/api/v1/home" and "s=1" in (headers.get("Cookie") or ""):
                return 200, {}, json.dumps([{"wirelessListDevice": [{"physAddress": mac(2), "active": True}],
                                              "ethernetListDevice": [{"macAddress": mac(3)}, {"macAddress": mac(4), "active": False}]}])
            if path == "/api/v1/home":
                return 401, {}, "{}"
            return (200, {}, "{}") if path == "/api/v1/logout" else (404, {}, "{}")

        where = serve(self, answer)
        view = scan.sagemcom_read_new(where, "admin", "right")
        self.assertEqual({c["mac"]: c["link"] for c in view["clients"]}, {mac(2): "wifi", mac(3): "wired"})
        self.assertIn("/api/v1/logout", asked)
        asked.clear()
        with self.assertRaises(scan.Refused):
            scan.sagemcom_read_new(where, "admin", "wrong")
        self.assertEqual(asked.count("/api/v1/login"), 1)

    def test_two_computers_on_one_socket_of_the_router_itself(self):
        where = serve(self, lambda *_: (404, {}, "{}"))
        view = scan.sagemcom_view([{"PhysAddress": mac(n), "InterfaceType": "Ethernet",
                                    "Layer1Interface": "Device/Ethernet/Interfaces/Interface[PHY2]"} for n in (3, 4)], where)
        devices = behind(where)
        scan.apply_view(devices, view, "gw", "gw")
        for key, d in devices.items():
            if key != "gw":
                d["kind"] = "pc"
        scan.snmp_apply(devices, {"gw": view["tables"][0][1]}, "gw")
        box = next(d for k, d in devices.items() if k.startswith("hidden"))
        self.assertEqual((box["kind"], box["parent"], box["port"]), ("switch", "gw", "LAN 2"))
        self.assertEqual({d["parent"] for d in devices.values() if d.get("mac") in (mac(3), mac(4))}, {box["id"]})


class Vodafone(unittest.TestCase):
    def setUp(self):
        scan.vodafone_kind.cache_clear()

    def read(self, routes, password="pw"):
        with mock.patch.object(scan, "NOTES", []):
            self.where = serve(self, answers(routes))
            return scan.vodafone_read(self.where, "vodafone", password)

    def found(self, view):
        return {c["mac"]: (c["link"], c["band"], c["at"]) for c in view["clients"]}

    def technicolor(self, result="ok"):
        row = lambda n, layer, active="true": {"physaddress": mac(n), "layer1interface": layer, "active": active}
        return [("/login_conf", {"data": {"ModelName": "CGA"}}), ("/session/login seeksalthash", {"salt": "a", "saltwebui": "b"}),
                ("/session/login", {"error": result}), ("/session/", {}), ("/wifi/", {"token": "t"}),
                ("/host/hostTbl", {"data": {"hostTbl": [row(2, "Device.WiFi.1"), row(3, "Ethernet"), row(4, "Ethernet", "false")]}})]

    def test_technicolor(self):
        self.assertEqual(self.found(self.read(self.technicolor())), {mac(2): ("wifi", None, None), mac(3): ("wired", None, None)})
        with self.assertRaises(scan.Refused):
            self.read(self.technicolor("error"))

    def sercomm(self, login="1"):
        overview = [{"wifi_user": f"on|laptop|Anna|{mac(2)}|10.0.0.2|x|x|5GHz;off|laptop|Old|{mac(4)}|10.0.0.4"},
                    {"wifi_guest": ""}, {"ethernet": f"pc|Desk|{mac(3)}|10.0.0.3"}]
        return [("/login.html", "var csrf_token = 'abc';"), ("/user_lang.json", [{"encryption_key": "k"}, {"delay_time": "0"}]),
                ("/reset.json", "1"), ("/login.json", login), ("/overview.json", overview)]

    def test_sercomm(self):
        self.assertEqual(self.found(self.read(self.sercomm())), {mac(2): ("wifi", "5GHz", None), mac(3): ("wired", None, None)})
        with self.assertRaises(scan.Refused):
            self.read(self.sercomm("3"))

    def test_ultrahub_names_an_extender_when_it_says_so(self):
        row = lambda n, **more: {"PhysAddress": mac(n), "Active": "true", "Layer1Interface": "Device.WiFi.SSID.1", **more}
        rows = [row(2, X_RDKCENTRAL_COM_DeviceType="x"), row(3, **{"X_RDKCENTRAL-COM_DeviceType": "extender"}),
                row(4, **{"X_RDKCENTRAL-COM_Parent": mac(3)}), row(5, Active="false")]
        view = self.read([("X_VODAFONE_ServiceStatus_1", {"X_VODAFONE_ServiceStatus_1": "1"}), ("/config/details.jst", {"csrf_token": "t"}),
                          ("/users/details.jst", {"X_VODAFONE_WebUISecret": "x" * 20}), ("/users/login.jst", {}),
                          ("/device/bulk/details.jst", {"hosts": rows}), ("/users/logout.jst", {})])
        self.assertEqual(placed(view, behind(self.where)), {2: (1, "wifi", None, True), 3: (1, "wifi", None, True), 4: (3, "wifi", None, False)})

    def test_ultrahub_wrong_password(self):
        with self.assertRaises(scan.Refused):
            self.read([("X_VODAFONE_ServiceStatus_1", {"X_VODAFONE_ServiceStatus_1": "1"}), ("/config/details.jst", {"csrf_token": "t"}),
                       ("/users/details.jst", {"X_VODAFONE_WebUISecret": "x" * 20}),
                       ("/users/login.jst", {"X_INTERNAL_Password_Status": "Invalid_PWD"})])

    def test_homeware_wrong_password(self):
        with self.assertRaises(scan.Refused):
            self.read([("getSessionStatus", {"status": "alive"}), ("getcsrf", "token"), ("/authenticate &M=", {"error": "failed"}),
                       ("/authenticate", {"s": "00ff", "B": "1234"})])

    def test_homeware(self):
        routes = [("getSessionStatus", {"status": "alive"}), ("getcsrf", "token"), ("/authenticate &M=", {"M": "ok"}),
                  ("/authenticate", {"s": "00ff", "B": "1234"}), ("/home.lp", {}),
                  ("/overview.lp", {"ethList": [{"MACAddress": mac(2), "State": "1", "InterfaceType": "ethernet"},
                                                {"MACAddress": mac(3), "State": "0"}],
                                    "wifiList24": [{"MACAddress": mac(4), "State": "1", "InterfaceType": "wireless"}]})]
        self.assertEqual(self.found(self.read(routes)), {mac(2): ("wired", None, None), mac(4): ("wifi", "2.4GHz", None)})


class Nest(unittest.TestCase):
    def test_a_nest_point_says_what_it_is_and_nothing_else(self):
        where = serve(self, answers([("/api/v1/status", {"system": {"modelId": "AC-1304", "groupRole": "root"}})]))
        with mock.patch.object(scan, "port_open", lambda *_: True):
            self.assertEqual(scan.nest_status(where), {"model": "AC-1304", "main": True})


if __name__ == "__main__":
    unittest.main()
