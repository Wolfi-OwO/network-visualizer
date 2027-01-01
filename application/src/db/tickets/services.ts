// A campus where addresses come from DHCP over a relay and people use names from DNS.

import type { Sketch } from '../example-kit.js';
import { address, byName, cableDown, dhcpPool, dnsOff, gateway, host, listening, mask, ping, powerOff, record, recordAdd, relayOff, router, ticket } from './kit.js';

const scope = (net: string, first = 100, last = 150) => ({
  enabled: true,
  poolStart: `${net}.${first}`,
  poolEnd: `${net}.${last}`,
  subnetMask: '255.255.255.0',
  gateway: `${net}.1`,
  dnsServers: '10.4.2.53',
  leaseHours: 8,
});
const rec = (hostname: string, value: string) => ({ id: `dns-${hostname}`, hostname, type: 'A' as const, value, ttl: 3600 });
const INTRANET = 'intranet.corp.lan';
const PRINT = 'print.corp.lan';

function campus(s: Sketch): void {
  // First in the list, so that a server switched on by mistake answers before the real one.
  s.add('old', 'dhcp', 'Old-DHCP', -460, -330, {
    interfaces: [{ name: 'eth0', ipAddress: '10.4.1.2', subnetMask: '255.255.255.0', cidr: '/24', macAddress: '02:00:5e:00:0f:01', status: 'up', speed: '1 Gbps' }],
    dhcp: { ...scope('10.4.1', 20, 40), enabled: false, gateway: '10.4.1.254' },
  });
  s.add('dns0', 'dns', 'Spare-DNS', 420, -260, {
    interfaces: [{ name: 'eth0', ipAddress: '10.4.2.54', subnetMask: '255.255.255.0', cidr: '/24', macAddress: '02:00:5e:00:0f:02', status: 'up', speed: '1 Gbps' }],
    dns: { enabled: true, forwarders: '', records: [] },
  });
  router(s, 'r1', 'Campus-Router', 0, 0, [['office', '10.4.1.1', 24], ['lab', '10.4.3.1', 24], ['servers', '10.4.2.1', 24]], [], { dhcpRelay: true });
  s.add('swO', 'switch', 'Office-Switch', -260, -150);
  s.add('swL', 'switch', 'Lab-Switch', -260, 190);
  s.add('swS', 'switch', 'Server-Switch', 260, 0);
  s.host('pc1', 'pc', 'Dana-PC', -520, -190, {}, { dhcpClient: true });
  s.host('pc2', 'laptop', 'Emil-Laptop', -520, -60, {}, { dhcpClient: true });
  host(s, 'prn', 'printer', 'Office-Printer', -260, -330, '10.4.1.200', '10.4.1.1');
  s.host('lab1', 'pc', 'Lab-PC', -520, 130, {}, { dhcpClient: true });
  s.host('lab2', 'pc', 'Lab-Bench', -520, 270, {}, { dhcpClient: true });
  host(s, 'dhcp1', 'dhcp', 'DHCP-Office', 500, -140, '10.4.2.5', '10.4.2.1', { dhcp: scope('10.4.1') });
  host(s, 'dhcp2', 'dhcp', 'DHCP-Lab', 500, -30, '10.4.2.6', '10.4.2.1', { dhcp: scope('10.4.3') });
  host(s, 'dns1', 'dns', 'DNS-Server', 500, 90, '10.4.2.53', '10.4.2.1', {
    dns: { enabled: true, forwarders: '', records: [rec(INTRANET, '10.4.2.80'), rec(PRINT, '10.4.1.200')] },
  });
  host(s, 'web', 'server', 'Intranet', 500, 210, '10.4.2.80', '10.4.2.1', listening(['HTTP', 80]));
  for (const [a, b] of [['old', 'swO'], ['dns0', 'swS'], ['pc1', 'swO'], ['pc2', 'swO'], ['prn', 'swO'], ['swO', 'r1'], ['lab1', 'swL'], ['lab2', 'swL'], ['swL', 'r1'], ['swS', 'r1'], ['dhcp1', 'swS'], ['dhcp2', 'swS'], ['dns1', 'swS'], ['web', 'swS']]) s.link(a, b);
}

const danaIntranet = byName('Dana opens http://intranet.corp.lan', 'pc1', 'web', INTRANET, 80);
const emilIntranet = byName('Emil opens http://intranet.corp.lan', 'pc2', 'web', INTRANET, 80);

export const SERVICE_TICKETS = [
  ticket('no-addresses', 'No addresses this morning', 'Hard', 'The office and lab computers came up without a network. The printer, which has a fixed address, still works.', campus,
    [ping('Dana pings the intranet server', 'pc1', 'web'), ping('Lab PC pings the intranet server', 'lab1', 'web')],
    [relayOff('r1'), dhcpPool('dhcp2', { enabled: false })]),
  ticket('wrong-name', 'The intranet opens the wrong thing', 'Hard', 'Typing the intranet name shows an error. Printing by name fails as well.', campus,
    [danaIntranet, byName('Dana pings print.corp.lan', 'pc1', 'prn', PRINT)],
    [record('dns1', INTRANET, { value: '10.4.2.8' }), record('dns1', PRINT, { hostname: 'printer.corp.lan' })]),
  ticket('second-come', 'The second laptop gets nothing', 'Hard', 'Whoever starts first works. The one who starts second has no network, in the office and in the lab.', campus,
    [ping('Emil pings the intranet server', 'pc2', 'web'), ping('Dana pings the intranet server', 'pc1', 'web'), ping('Lab bench pings the intranet server', 'lab2', 'web')],
    [dhcpPool('dhcp1', { poolEnd: '10.4.1.100' }), dhcpPool('dhcp2', { poolEnd: '10.4.3.100' })]),
  ticket('forgotten-box', 'The box in the cupboard', 'Hard', 'Someone plugged in an old server to "help". Office computers have addresses now, but go nowhere.', campus,
    [danaIntranet, emilIntranet],
    [dhcpPool('old', { enabled: true }), recordAdd('dns0', INTRANET, '10.4.2.90')]),
  ticket('names-gone', 'Numbers work, names do not', 'Hard', 'The intranet answers by its address, not by its name.', campus,
    [danaIntranet, ping('Dana pings the intranet server', 'pc1', 'web')],
    [dnsOff('dns1'), gateway('web', '10.4.2.254')]),
  ticket('lab-scope', 'The lab lives in another world', 'Hard', 'Lab computers get no usable address since the scopes were edited.', campus,
    [ping('Lab PC pings the intranet server', 'lab1', 'web'), ping('Lab PC pings Dana', 'lab1', 'pc1')],
    [dhcpPool('dhcp2', { gateway: '10.4.3.254' }), dhcpPool('dhcp1', { subnetMask: '255.255.0.0' })]),
  ticket('exam-day', 'Exam day in the lab', 'Expert', 'The exam starts in ten minutes. The lab cannot open the intranet and the office cannot reach the lab.', campus,
    [byName('Lab PC opens http://intranet.corp.lan', 'lab1', 'web', INTRANET, 80), byName('Lab bench opens http://intranet.corp.lan', 'lab2', 'web', INTRANET, 80), ping('Dana pings the lab bench', 'pc1', 'lab2')],
    [relayOff('r1'), dhcpPool('dhcp2', { poolEnd: '10.4.3.100' }), record('dns1', INTRANET, { value: '10.4.3.80' })]),
  ticket('resolver-rack', 'The DNS rack', 'Expert', 'After work in the server rack, names fail everywhere and the spare server does not save you.', campus,
    [danaIntranet, byName('Lab PC opens http://intranet.corp.lan', 'lab1', 'web', INTRANET, 80), byName('Emil pings print.corp.lan', 'pc2', 'prn', PRINT)],
    [recordAdd('dns0', PRINT, '10.4.1.20'), gateway('dns1', '10.4.2.2'), mask('web', 28), dhcpPool('dhcp1', { gateway: '10.4.1.100' })]),
  ticket('holiday-handover', 'The handover note was wrong', 'Expert', 'A colleague changed several settings before going on holiday. Nothing by name works, and printing is dead.', campus,
    [danaIntranet, byName('Dana pings print.corp.lan', 'pc1', 'prn', PRINT), ping('Lab PC pings the printer', 'lab1', 'prn')],
    [cableDown('dns1', 'swS'), gateway('prn', '10.4.2.1'), address('web', '10.4.2.81'), dhcpPool('dhcp1', { poolStart: '10.4.1.200', poolEnd: '10.4.1.100' })]),
  ticket('power-cut', 'After the power cut', 'Expert', 'The building lost power for a second. Not everything came back the way it was.', campus,
    [danaIntranet, byName('Lab bench opens http://intranet.corp.lan', 'lab2', 'web', INTRANET, 80), ping('Emil pings the lab PC', 'pc2', 'lab1')],
    [powerOff('dhcp1'), powerOff('swL'), dhcpPool('old', { enabled: true }), record('dns1', INTRANET, { type: 'CNAME' })]),
];
