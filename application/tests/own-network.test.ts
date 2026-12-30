import assert from 'node:assert';
import { readOwnNetwork } from '../client/src/lib/own-network.js';

const ips = (r: ReturnType<typeof readOwnNetwork>) => r!.nodes.map((n) => n.config.interfaces?.[0].ipAddress).filter(Boolean);

describe('own network from pasted command output', () => {
  it('reads Linux ip addr, ip route and ip neigh, and leaves other subnets out', () => {
    const r = readOwnNetwork(`inet 127.0.0.1/8 scope host lo
    inet 172.17.0.1/16 brd 172.17.255.255 scope global docker0
    inet 192.168.1.20/24 brd 192.168.1.255 scope global wlan0
default via 192.168.1.1 dev wlan0
192.168.1.1 dev wlan0 lladdr aa:bb:cc:00:00:01 REACHABLE
192.168.1.30 dev wlan0 lladdr aa:bb:cc:00:00:30 STALE
192.168.1.31 dev wlan0  FAILED
172.17.0.2 dev docker0 lladdr aa:bb:cc:00:00:02 STALE`);
    assert.deepStrictEqual(ips(r), ['192.168.1.1', '192.168.1.20', '192.168.1.30']);
    assert.strictEqual(r!.otherSubnets, 1);
    assert.strictEqual(r!.nodes.find((n) => n.id === 'own-self')!.config.routingTable![0].gateway, '192.168.1.1');
  });

  it('reads German Windows ipconfig and arp -a, skipping broadcast and multicast', () => {
    const r = readOwnNetwork(`   IPv4-Adresse  . . . . . . . . . . : 10.0.0.5(Bevorzugt)
   Subnetzmaske  . . . . . . . . . . : 255.255.254.0
   Standardgateway . . . . . . . . . : fe80::1%4
                                       10.0.0.254
   DHCP-Server . . . . . . . . . . . : 10.0.0.2
  10.0.0.254            aa-bb-cc-00-00-fe     dynamisch
  10.0.1.9              aa-bb-cc-00-01-09     dynamisch
  10.0.1.255            ff-ff-ff-ff-ff-ff     statisch
  224.0.0.22            01-00-5e-00-00-16     statisch`);
    assert.deepStrictEqual(ips(r), ['10.0.0.254', '10.0.0.5', '10.0.1.9']);
    assert.strictEqual(r!.nodes.find((n) => n.id === 'own-self')!.config.interfaces![0].subnetMask, '255.255.254.0');
  });

  it('reads macOS output with short MAC bytes and host names, guessing .1 as the router', () => {
    const r = readOwnNetwork(`inet 192.168.0.7 netmask 0xffffff00 broadcast 192.168.0.255
router.lan (192.168.0.1) at a:b:c:d:e:f on en0 ifscope [ethernet]
printer.lan (192.168.0.9) at 0:11:22:33:44:55 on en0 ifscope [ethernet]
? (192.168.0.50) at (incomplete) on en0`);
    assert.deepStrictEqual(ips(r), ['192.168.0.1', '192.168.0.7', '192.168.0.9']);
    assert.strictEqual(r!.nodes[1].config.interfaces![0].macAddress, '0a:0b:0c:0d:0e:0f');
    assert.ok(r!.nodes.some((n) => n.label === 'printer.lan'));
  });

  it('gives null for text without addresses', () => {
    assert.strictEqual(readOwnNetwork('hello\nworld 999.999.999.999'), null);
  });
});
