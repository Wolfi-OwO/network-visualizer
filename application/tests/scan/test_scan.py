"""The network scanner against made-up networks: no real device is contacted."""
import argparse
import base64
import gzip
import http.server
import importlib.util
import io
import json
import os
import socket
import threading
import unittest
from unittest import mock

PATH = os.path.join(os.path.dirname(__file__), "../../client/public/netviz-scan.py")
spec = importlib.util.spec_from_file_location("scan", PATH)
scan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scan)


def mac(n):
    return f"02:00:00:{n:02x}:00:01"


def device(n, kind="unknown", parent="gw"):
    return {"id": f"d{n}", "mac": mac(n), "ip": f"10.0.0.{n}", "kind": kind, "parent": parent, "guess": True}


class WholeScan(unittest.TestCase):
    """scan() from start to end; everything that would touch the network is replaced."""

    def run_scan(self, hosts, hops=()):
        def web_page(ip):
            netgear = {"Model": "RBE870"} if hosts[ip][1].startswith("netgear") else {}
            return {"netgear": netgear, "hue": None, "title": hosts[ip][0], "realm": ""}

        table = {ip: mac_ for ip, (_, _, mac_) in hosts.items()}
        fakes = {
            "gateway_and_interface": lambda: ("10.0.0.1", None), "own_address": lambda _: "10.0.0.9",
            "upstream_routers": lambda _: list(hops), "sweep": lambda _: None, "neighbours": lambda: dict(table),
            "mdns": lambda _: {}, "ssdp": lambda: {}, "web_page": web_page, "reverse_dns": lambda _: None,
            "netbios": lambda _: None, "vendor_table": lambda: {}, "own_access_point": lambda _: None,
        }
        args = argparse.Namespace(subnet=[], snmp=None, no_password=True)
        with mock.patch.multiple(scan, **fakes), mock.patch("sys.stderr", io.StringIO()):
            return {d["ip"]: d for d in scan.scan(args)["devices"]}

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
            "10.0.0.1": ("Box", "plain", mac(1)), "10.0.0.2": ("Orbi router", "netgear", "a0:04:60:00:00:02"),
            "10.0.0.3": ("Orbi satellite", "plain", "a0:04:60:00:00:03"), "10.0.0.9": ("Desk", "plain", mac(9)),
            "192.168.100.1": ("Modem", "plain", mac(4)),
        }, hops=["192.168.100.1"])
        parent = {ip: d.get("parent") for ip, d in devices.items()}
        self.assertEqual(parent["10.0.0.2"], "10.0.0.1")
        self.assertEqual(parent["10.0.0.3"], "10.0.0.2")
        self.assertEqual(parent["10.0.0.9"], "10.0.0.2")
        self.assertEqual(parent["10.0.0.1"], "192.168.100.1")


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
    def test_login_then_clients_hang_on_their_node(self):
        answers = {
            "SOAPLogin": "",
            "GetAttachDevice2": "<m:GetAttachDevice2Response xmlns:m='x'><NewAttachDevice>"
            "<Device><IP>10.0.0.5</IP><Name>Desk</Name><MAC>02:00:00:05:00:01</MAC><ConnectionType>wired</ConnectionType>"
            "<ConnAPMAC>02:00:00:02:00:09</ConnAPMAC></Device>"
            "<Device><IP>10.0.0.6</IP><Name>Some Phone</Name><MAC>02:00:00:06:00:01</MAC><ConnectionType>5GHz</ConnectionType>"
            "<ConnAPMAC>02:00:00:03:00:09</ConnAPMAC></Device></NewAttachDevice></m:GetAttachDevice2Response>",
            "GetAllSatellites": "<r><CurrentSatellites><satellite><IP>10.0.0.3</IP><MAC>02:00:00:03:00:01</MAC>"
            "<DeviceName>Upstairs</DeviceName><ModelName>RBE870</ModelName></satellite></CurrentSatellites></r>",
        }
        seen = []

        class Router(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"])).decode()
                method = self.headers["SOAPAction"].split("#")[1]
                seen.append((method, body))
                ok = method != "SOAPLogin" or "<Password>a&amp;b&lt;</Password>" in body
                self.send_response(200)
                self.send_header("Set-Cookie", "s=1")
                self.end_headers()
                xml = answers[method].replace("<r>", "").replace("</r>", "")
                self.wfile.write(f"<Envelope><Body>{xml}<ResponseCode>{'000' if ok else '401'}</ResponseCode></Body></Envelope>".encode())

            def log_message(self, *args):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Router)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        address = f"127.0.0.1:{server.server_port}"
        self.assertIsNone(scan.netgear_read(address, "wrong"))
        attached, satellites = scan.netgear_read(address, "a&b<")

        devices = {"gw": {"id": "gw", "mac": mac(1), "kind": "router"}, "d2": device(2, "router"), "d3": device(3), "d5": device(5)}
        scan.netgear_apply(devices, attached, satellites, "d2", "gw")
        self.assertEqual((devices["d3"]["kind"], devices["d3"]["parent"], devices["d3"]["name"]), ("repeater", "d2", "Upstairs"))
        self.assertEqual((devices["d5"]["parent"], devices["d5"]["link"], devices["d5"]["guess"]), ("d2", "wired", False))
        phone = devices[mac(6)]
        self.assertEqual((phone["parent"], phone["link"], phone["kind"]), ("d3", "wifi", "phone"))


class Result(unittest.TestCase):
    def test_types_from_what_devices_say(self):
        for text, kind in [("Philips hue _hue", "hub"), ("Sonos Era 100", "speaker"), ("HP LaserJet _ipp", "printer"),
                           ("RBE870", "mesh_satellite"), ("Synology DiskStation", "nas"), ("PlayStation 5", "console")]:
            self.assertEqual(scan.kind_of(text), kind, text)

    def test_link_keeps_the_data_behind_the_hash(self):
        link = scan.link_for({"netvizScan": 1, "devices": []}, "https://example.test/my-network")
        address, packed = link.split("#scan=")
        self.assertEqual(address, "https://example.test/my-network")
        data = gzip.decompress(base64.urlsafe_b64decode(packed + "=" * (-len(packed) % 4)))
        self.assertEqual(json.loads(data)["netvizScan"], 1)


if __name__ == "__main__":
    unittest.main()
