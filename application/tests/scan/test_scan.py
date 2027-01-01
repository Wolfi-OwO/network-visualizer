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

    def run_scan(self, hosts, hops=(), **other):
        def web_page(ip):
            page = {"plain": {}, "netgear": {"Model": "RBE870"}, "netgear base": {"Model": "RBE871", "InternetConnectionStatus": "Up"}}
            return {"netgear": page[hosts[ip][1]], "hue": None, "title": hosts[ip][0], "realm": "", "body": ""}

        table = {ip: mac_ for ip, (_, _, mac_) in hosts.items()}
        fakes = {
            "gateway_and_interface": lambda: ("10.0.0.1", None), "own_address": lambda _: "10.0.0.9",
            "upstream_routers": lambda _: list(hops), "sweep": lambda _: None, "neighbours": lambda: dict(table),
            "mdns": lambda _: {}, "ssdp": lambda: {}, "web_page": web_page, "reverse_dns": lambda _: None,
            "netbios": lambda _: None, "vendor_table": lambda: {}, "own_access_point": lambda *_: (False, None, None),
            "own_link": lambda _: None, "systems": lambda *_: [], "NOTES": [], **other,
        }
        args = argparse.Namespace(subnet=[], snmp=None, no_password=True)
        with mock.patch.multiple(scan, **fakes), mock.patch("sys.stderr", io.StringIO()):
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


if __name__ == "__main__":
    unittest.main()
