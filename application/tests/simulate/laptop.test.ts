/// <reference types="mocha" />
import { assert } from './common.ts';
import type { NetworkNode, NetworkTopology, NetworkNodeConfig } from '../../src/types/index.js';
import { loadPage } from '../../src/services/laptop-service.js';
import { runCommand } from '../../src/services/shell-service.js';

const iface = (id: string, ip?: string) => ({ id, name: 'eth0', macAddress: `02:00:00:00:00:${id}`, ipAddress: ip, subnetMask: ip ? '255.255.255.0' : undefined, status: 'up' as const });
const node = (id: string, type: string, label: string, config: NetworkNodeConfig): NetworkNode =>
  ({ id, type, label, position: { x: 0, y: 0 }, config }) as NetworkNode;

function lan(laptop: Partial<NetworkNodeConfig> = {}, dhcp = false): NetworkTopology {
  const nodes = [
    node('l', 'laptop', 'Laptop', { interfaces: [iface('01', dhcp ? undefined : '192.168.1.10')], dnsServers: dhcp ? undefined : '192.168.1.2', dhcpClient: dhcp, ...laptop }),
    node('s', 'switch', 'Switch', {}),
    node('d', 'dns', 'Names', { interfaces: [iface('02', '192.168.1.2')], dns: { enabled: true, forwarders: '', records: [{ id: 'r', hostname: 'intranet.lan', type: 'A', value: '192.168.1.3', ttl: 60 }] }, dhcp: { enabled: false, poolStart: '', poolEnd: '', subnetMask: '', gateway: '', dnsServers: '', leaseHours: 1 } }),
    node('r', 'router', 'Router', { interfaces: [iface('04', '192.168.1.1')], dhcp: { enabled: dhcp, poolStart: '192.168.1.50', poolEnd: '192.168.1.60', subnetMask: '255.255.255.0', gateway: '192.168.1.1', dnsServers: '192.168.1.2', leaseHours: 1 } }),
    node('w', 'server', 'Web', { interfaces: [iface('03', '192.168.1.3')], services: [{ id: 'h', name: 'HTTP', port: 80, protocol: 'tcp', enabled: true }], webPage: { title: 'Welcome', body: '<b>hello</b>' } }),
  ];
  const edges = ['l', 'd', 'r', 'w'].map((id) => ({ id: `e-${id}`, source: id, target: 's', config: {} }));
  return { id: 't', name: 't', createdAt: 0, updatedAt: 0, nodes, edges } as unknown as NetworkTopology;
}

describe('laptop browser', () => {
  it('loads a page by name through the DNS server set on the laptop', () => {
    const result = loadPage(lan(), 'l', 'intranet.lan');
    assert.equal(result.problem, undefined);
    assert.deepEqual(result.page, { title: 'Welcome', body: '<b>hello</b>', server: 'Web' });
  });

  it('uses the DNS server that came with the DHCP lease', () => {
    assert.equal(loadPage(lan({}, true), 'l', 'http://intranet.lan/').page?.title, 'Welcome');
  });

  it('fails with a DNS problem when the DNS address is wrong, in the browser and in ping', () => {
    const broken = lan({ dnsServers: '192.168.1.99' });
    assert.equal(loadPage(broken, 'l', 'intranet.lan').problem?.kind, 'dns');
    assert.ok(runCommand(broken, 'l', 'ping intranet.lan').steps[0].lines.join().includes('could not find host'));
  });

  it('says so when nothing listens on the port', () => {
    assert.equal(loadPage(lan(), 'l', 'https://192.168.1.3').problem?.kind, 'refused');
    assert.equal(loadPage(lan(), 'l', '192.168.1.2').problem?.kind, 'refused');
  });

  it('has no page without an address of its own', () => {
    assert.equal(loadPage(lan({ interfaces: [iface('01')] }), 'l', '192.168.1.3').problem?.kind, 'network');
  });

  it('still finds names on a computer with no DNS server set, like ping does', () => {
    const plain = lan({ dnsServers: undefined });
    assert.equal(loadPage(plain, 'l', 'intranet.lan').page?.title, 'Welcome');
    assert.ok(!runCommand(plain, 'l', 'ping intranet.lan').steps[0].lines.join().includes('could not find host'));
  });

  it('answers nslookup with the server it asked', () => {
    assert.ok(runCommand(lan(), 'l', 'nslookup intranet.lan').steps[0].lines.includes('Address: 192.168.1.3'));
  });
});
