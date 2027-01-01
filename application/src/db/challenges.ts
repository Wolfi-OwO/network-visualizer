// Broken networks to repair. Each is built from code like the examples, and its goals are the whole
// definition of "fixed": they are checked against whatever the player hands back.

import type { NetworkEdge, NetworkInterface, NetworkNode } from '../types/index.js';
import { Sketch, iface, resetMacs, route, rule, service } from './example-kit.js';
import { SITE_TICKETS } from './tickets/sites.js';
import { EDGE_TICKETS } from './tickets/edge.js';
import { SERVICE_TICKETS } from './tickets/services.js';
import { FLOOR_TICKETS } from './tickets/floor.js';

export interface Goal {
  text: string;
  from: string;
  to: string;
  /** Absent: a ping (there and back). Present: a TCP connection to this port. */
  port?: number;
  family?: 4 | 6;
  /** The goal is met when the connection does not get through. */
  blocked?: boolean;
  /** `from` must get `to`'s address for this name from a DNS server before it connects. */
  name?: string;
}

export interface Challenge {
  key: string;
  name: string;
  level: 'Easy' | 'Medium' | 'Hard' | 'Expert';
  /** The complaint, as a user would report it. */
  story: string;
  goals: Goal[];
  build: (s: Sketch) => void;
  /** What is broken, applied to the healthy network `build` draws. Each one alone must break a goal. */
  faults?: ((s: Sketch) => void)[];
  area?: 'sites' | 'edge' | 'services' | 'floors';
}

const v6 = (i: NetworkInterface, address: string): NetworkInterface => ({ ...i, ipv6: address });

/** One router between an office LAN (192.168.1.0/24) and a server LAN (192.168.2.0/24). */
function office(s: Sketch, pc1: { prefix?: number; gw?: string }, pc2Ip = '192.168.1.11'): void {
  s.add('r1', 'router', 'Router', 0, 0, {
    interfaces: [iface('eth0', '192.168.1.1', 24, 'Office'), iface('eth1', '192.168.2.1', 24, 'Servers')],
  });
  s.add('sw1', 'switch', 'Office-Switch', -260, 0);
  s.host('pc1', 'pc', 'PC-1', -470, -120, { ip: '192.168.1.10', prefix: pc1.prefix ?? 24, gw: pc1.gw ?? '192.168.1.1' });
  s.host('pc2', 'pc', 'PC-2', -470, 130, { ip: pc2Ip, prefix: 24, gw: '192.168.1.1' });
  s.host('srv', 'server', 'File-Server', 280, 0, { ip: '192.168.2.10', prefix: 24, gw: '192.168.2.1' });
  s.link('pc1', 'sw1');
  s.link('pc2', 'sw1');
  s.link('sw1', 'r1');
  s.link('r1', 'srv');
}

const BASIC: Challenge[] = [
  {
    key: 'mask',
    name: 'Only one PC is affected',
    level: 'Easy',
    story: 'PC-1 can reach the other PC, but not the file server. PC-2 reaches the server without trouble.',
    goals: [
      { text: 'PC-1 pings the file server', from: 'pc1', to: 'srv' },
      { text: 'PC-1 still pings PC-2', from: 'pc1', to: 'pc2' },
    ],
    build: (s) => office(s, { prefix: 16 }),
  },
  {
    key: 'gateway',
    name: 'Stuck in the office',
    level: 'Easy',
    story: 'PC-1 was set up by hand this morning. Since then nothing outside the office answers.',
    goals: [{ text: 'PC-1 pings the file server', from: 'pc1', to: 'srv' }],
    build: (s) => office(s, { gw: '192.168.1.254' }),
  },
  {
    key: 'duplicate',
    name: 'Replies to the wrong door',
    level: 'Easy',
    story: 'A second PC was plugged in, and now the connection to the server is unreliable for both.',
    goals: [
      { text: 'PC-1 pings the file server', from: 'pc1', to: 'srv' },
      { text: 'PC-2 pings the file server', from: 'pc2', to: 'srv' },
    ],
    build: (s) => office(s, {}, '192.168.1.10'),
  },
  {
    key: 'firewall',
    name: 'The website is down',
    level: 'Medium',
    story: 'Staff cannot open the intranet site. Somebody tightened the firewall last week. Remote login to that server must stay closed.',
    goals: [
      { text: 'The PC opens the web page (TCP 80)', from: 'pc1', to: 'web', port: 80 },
      { text: 'The PC still cannot log in by SSH (TCP 22)', from: 'pc1', to: 'web', port: 22, blocked: true },
    ],
    build: (s) => {
      s.add('fw', 'firewall', 'Firewall', 0, 0, {
        interfaces: [iface('inside', '192.168.1.1', 24), iface('dmz', '192.168.50.1', 24)],
        firewallRules: [
          rule(10, 'deny', 'tcp', 'any', '192.168.50.10/32', 'any', 'both', 'Block the server'),
          rule(20, 'allow', 'tcp', '192.168.1.0/24', '192.168.50.10/32', '80', 'both', 'Staff to intranet'),
          rule(30, 'allow', 'icmp', 'any', 'any', 'any', 'both', 'Ping'),
        ],
      });
      s.host('pc1', 'pc', 'Staff-PC', -330, 0, { ip: '192.168.1.20', prefix: 24, gw: '192.168.1.1' });
      s.host('web', 'server', 'Intranet', 330, 0, { ip: '192.168.50.10', prefix: 24, gw: '192.168.50.1' }, {
        services: [service('HTTP', 80), service('SSH', 22)],
        webPage: { title: 'Intranet', body: 'Welcome' },
      });
      s.link('pc1', 'fw');
      s.link('fw', 'web');
    },
  },
  {
    key: 'route',
    name: 'The branch office is gone',
    level: 'Medium',
    story: 'Two sites, two routers. Since the new routing table was typed in, head office cannot reach the branch.',
    goals: [
      { text: 'The head office PC pings the branch server', from: 'pc1', to: 'srv' },
      { text: 'The branch server pings the head office PC', from: 'srv', to: 'pc1' },
    ],
    build: (s) => {
      s.add('r1', 'router', 'HQ-Router', -150, 0, {
        interfaces: [iface('eth0', '10.1.0.1', 24), iface('wan', '10.0.0.1', 30)],
        staticRouting: true,
        routingTable: [route('10.20.0.0', 24, '10.0.0.2', 'wan')],
      });
      s.add('r2', 'router', 'Branch-Router', 150, 0, {
        interfaces: [iface('eth0', '10.2.0.1', 24), iface('wan', '10.0.0.2', 30)],
        staticRouting: true,
        routingTable: [route('10.1.0.0', 24, '10.0.0.1', 'wan')],
      });
      s.host('pc1', 'pc', 'HQ-PC', -440, 0, { ip: '10.1.0.10', prefix: 24, gw: '10.1.0.1' });
      s.host('srv', 'server', 'Branch-Server', 440, 0, { ip: '10.2.0.10', prefix: 24, gw: '10.2.0.1' });
      s.link('pc1', 'r1');
      s.link('r1', 'r2');
      s.link('r2', 'srv');
    },
  },
  {
    key: 'ipv6',
    name: 'No IPv6 on this floor',
    level: 'Hard',
    story: 'The server has a new IPv6 address. PC-1 reaches it over IPv4 but has no global IPv6 address at all.',
    goals: [
      { text: 'PC-1 pings the file server over IPv6', from: 'pc1', to: 'srv', family: 6 },
      { text: 'PC-1 still pings it over IPv4', from: 'pc1', to: 'srv' },
    ],
    build: (s) => {
      office(s, {});
      const router = s.nodes.find((n) => n.id === 'r1')!;
      const [lan, servers] = router.config.interfaces!;
      router.config.interfaces = [lan, v6(servers, '2001:db8:2::1/64')];
      const srv = s.nodes.find((n) => n.id === 'srv')!;
      srv.config.interfaces = [{ ...v6(srv.config.interfaces![0], '2001:db8:2::10/64'), ipv6Gateway: '2001:db8:2::1' }];
    },
  },
];

/** Which part of the company a ticket is about. The board picks its icon by it; it says nothing about the fault. */
function inArea(area: NonNullable<Challenge['area']>, tickets: Challenge[]): Challenge[] {
  return tickets.map((t) => ({ ...t, area }));
}

export const CHALLENGES: Challenge[] = [
  ...BASIC,
  ...inArea('sites', SITE_TICKETS),
  ...inArea('edge', EDGE_TICKETS),
  ...inArea('services', SERVICE_TICKETS),
  ...inArea('floors', FLOOR_TICKETS),
];

export function buildChallenge(key: string, faulty = true): { nodes: NetworkNode[]; edges: NetworkEdge[] } | null {
  const challenge = CHALLENGES.find((c) => c.key === key);
  return challenge ? buildNetwork(challenge, faulty) : null;
}

export function buildNetwork(challenge: Challenge, faulty = true): { nodes: NetworkNode[]; edges: NetworkEdge[] } {
  resetMacs();
  const sketch = new Sketch(0, 0);
  challenge.build(sketch);
  if (faulty) for (const fault of challenge.faults ?? []) fault(sketch);
  return { nodes: sketch.nodes, edges: sketch.edges };
}
