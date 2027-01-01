// Two buildings with access VLANs on the ports and IPv6 next to IPv4.

import { iface, type Sketch } from '../example-kit.js';
import { address, cableDown, gateway, host, mask, ping, ping6, powerOff, router, routeTo, ticket, v6, v6Gateway, vlan } from './kit.js';

const OFFICE = '2001:db8:a::';
const WAN = '2001:db8:f::';
const DATA = '2001:db8:b::';

function floors(s: Sketch): void {
  router(s, 'r1', 'Building-A-Router', -60, 0, [['office', '10.5.10.1', 24, `${OFFICE}1/64`], ['voice', '10.5.20.1', 24], ['wan', '10.255.5.1', 30, `${WAN}1/64`]], [
    ['10.6.0.0', 24, '10.255.5.2'],
  ]);
  router(s, 'r2', 'Data-Centre-Router', 240, 0, [['wan', '10.255.5.2', 30, `${WAN}2/64`], ['data', '10.6.0.1', 24, `${DATA}1/64`]], [
    ['10.5.0.0', 16, '10.255.5.1'],
  ]);
  s.add('core', 'switch', 'Core-Switch', -300, -100);
  s.add('sw1', 'switch', 'Floor-1', -520, -230);
  s.add('sw2', 'switch', 'Floor-2', -520, 60);
  s.add('swV', 'switch', 'Voice-Switch', -300, 160);
  s.add('swD', 'switch', 'Rack-Switch', 440, 0);
  const tagged = (id: string, type: 'pc' | 'printer' | 'laptop' | 'phone', label: string, x: number, y: number, ip: string, gw: string, tag: number) => {
    host(s, id, type, label, x, y, ip, gw);
    const node = s.nodes.find((n) => n.id === id)!;
    node.config.interfaces = [{ ...node.config.interfaces![0], vlan: tag }];
  };
  tagged('fin', 'pc', 'Finance-PC', -760, -300, '10.5.10.11', '10.5.10.1', 10);
  tagged('finp', 'printer', 'Finance-Printer', -760, -160, '10.5.10.12', '10.5.10.1', 10);
  tagged('dev', 'laptop', 'Dev-Laptop', -760, -10, '10.5.10.13', '10.5.10.1', 10);
  tagged('design', 'pc', 'Design-PC', -760, 130, '10.5.10.14', '10.5.10.1', 10);
  tagged('ph1', 'phone', 'Desk-Phone-1', -520, 250, '10.5.20.11', '10.5.20.1', 20);
  tagged('ph2', 'phone', 'Desk-Phone-2', -300, 320, '10.5.20.12', '10.5.20.1', 20);
  s.add('git', 'server', 'Git-Server', 660, -110, {
    interfaces: [{ ...iface('eth0', '10.6.0.10', 24), ipv6: `${DATA}10/64`, ipv6Gateway: `${DATA}1` }],
    routingTable: [{ id: 'git-default', destination: '0.0.0.0', mask: '0.0.0.0', gateway: '10.6.0.1', interface: 'eth0', metric: 1, type: 'default' }],
  });
  s.add('pbx', 'server', 'Phone-System', 660, 110, {
    interfaces: [{ ...iface('eth0', '10.6.0.20', 24), ipv6: `${DATA}20/64`, ipv6Gateway: `${DATA}1` }],
    routingTable: [{ id: 'pbx-default', destination: '0.0.0.0', mask: '0.0.0.0', gateway: '10.6.0.1', interface: 'eth0', metric: 1, type: 'default' }],
  });
  for (const [a, b] of [['fin', 'sw1'], ['finp', 'sw1'], ['dev', 'sw2'], ['design', 'sw2'], ['sw1', 'core'], ['sw2', 'core'], ['core', 'r1'], ['ph1', 'swV'], ['ph2', 'swV'], ['swV', 'r1'], ['r1', 'r2'], ['r2', 'swD'], ['swD', 'git'], ['swD', 'pbx']]) s.link(a, b);
}

export const FLOOR_TICKETS = [
  ticket('desk-move', 'Two desks swapped floors', 'Hard', 'After a desk move, finance cannot print and the designer cannot reach the developer.', floors,
    [ping('Finance PC pings the printer', 'fin', 'finp'), ping('Design PC pings the developer', 'design', 'dev')],
    [vlan('finp', 30), vlan('design', 20)]),
  ticket('silent-phones', 'The desk phones are silent', 'Hard', 'No desk phone reaches the phone system. One cannot even call the other.', floors,
    [ping('Phone 1 pings the phone system', 'ph1', 'pbx'), ping('Phone 1 pings phone 2', 'ph1', 'ph2')],
    [vlan('ph2', 10), routeTo('r2', '10.5.0.0', { prefix: 24, destination: '10.5.10.0' })]),
  ticket('six-is-missing', 'IPv6 stopped at the door', 'Hard', 'The developer reaches the Git server over IPv4, but not over IPv6.', floors,
    [ping6('Developer pings Git over IPv6', 'dev', 'git'), ping('Developer pings Git over IPv4', 'dev', 'git')],
    [v6('r1', `${OFFICE}1/48`), v6Gateway('git', `${DATA}ff`)]),
  ticket('rack-renumber', 'The rack got new IPv6 addresses', 'Hard', 'Over IPv6 nothing in the data centre answers the office any more.', floors,
    [ping6('Finance PC pings Git over IPv6', 'fin', 'git'), ping6('Design PC pings the phone system over IPv6', 'design', 'pbx')],
    [v6('git', '2001:db8:bb::10/64'), v6Gateway('pbx', undefined)]),
  ticket('floor-two-dark', 'Floor two is dark', 'Hard', 'Everyone on floor two lost the network, and the designer is still offline when the others return.', floors,
    [ping('Developer pings Git', 'dev', 'git'), ping('Design PC pings Git', 'design', 'git')],
    [cableDown('sw2', 'core'), gateway('design', '10.5.20.1')]),
  ticket('payday', 'Payday', 'Hard', 'Finance needs the printer and the Git server today. They have neither.', floors,
    [ping('Finance PC pings the printer', 'fin', 'finp'), ping('Finance PC pings Git', 'fin', 'git')],
    [powerOff('finp'), address('fin', '10.5.10.13')]),
  ticket('dual-trouble', 'Half the protocols, half the people', 'Expert', 'Some reach Git over IPv4 only, some over neither, and the phones complain too.', floors,
    [ping6('Developer pings Git over IPv6', 'dev', 'git'), ping('Finance PC pings Git', 'fin', 'git'), ping('Phone 1 pings the phone system', 'ph1', 'pbx')],
    [v6('r2', '2001:db8:b1::1/64', 1), mask('fin', 29), gateway('ph1', '10.5.20.254')]),
  ticket('night-maintenance', 'Night maintenance', 'Expert', 'The night shift changed the routers. By morning the office, the phones and IPv6 all have complaints.', floors,
    [ping('Developer pings Git', 'dev', 'git'), ping('Phone 2 pings the phone system', 'ph2', 'pbx'), ping6('Finance PC pings the phone system over IPv6', 'fin', 'pbx')],
    [routeTo('r1', '10.6.0.0', { gateway: '10.255.5.3' }), address('r1', '10.5.20.2', 1), v6('r1', undefined, 0)]),
  ticket('everything-tagged', 'Everything got a tag', 'Expert', 'Someone set VLAN numbers on ports "by the new scheme" and left for the day.', floors,
    [ping('Finance PC pings the printer', 'fin', 'finp'), ping('Developer pings the design PC', 'dev', 'design'), ping('Phone 1 pings phone 2', 'ph1', 'ph2'), ping('Developer pings the finance printer', 'dev', 'finp')],
    [vlan('fin', 100), vlan('dev', 200), vlan('ph1', 30)]),
  ticket('the-long-weekend', 'The long weekend', 'Expert', 'Four days of small changes nobody wrote down. Office, phones and both protocols are affected.', floors,
    [ping6('Design PC pings Git over IPv6', 'design', 'git'), ping('Developer pings Git', 'dev', 'git'), ping('Phone 1 pings the phone system', 'ph1', 'pbx'), ping('Finance PC pings the developer', 'fin', 'dev')],
    [v6Gateway('git', undefined), mask('git', 29), cableDown('ph1', 'swV'), vlan('dev', 20), routeTo('r2', '10.5.0.0', null)]),
];
