// Three sites in a row (head office, branch, depot), each with its own router. The faults are in routing and addressing.

import type { Sketch } from '../example-kit.js';
import { address, cableDown, gateway, host, mask, ping, powerOff, router, routeTo, ticket } from './kit.js';

function sites(s: Sketch): void {
  router(s, 'r1', 'HQ-Router', -360, 0, [['lan', '10.10.1.1', 24], ['srv', '10.10.2.1', 24], ['wan', '10.255.0.1', 30]], [
    ['10.20.1.0', 24, '10.255.0.2'],
    ['10.30.1.0', 24, '10.255.0.2'],
  ]);
  router(s, 'r2', 'Branch-Router', 0, 0, [['west', '10.255.0.2', 30], ['lan', '10.20.1.1', 24], ['east', '10.255.0.5', 30]], [
    ['10.10.0.0', 16, '10.255.0.1'],
    ['10.30.1.0', 24, '10.255.0.6'],
  ]);
  router(s, 'r3', 'Depot-Router', 360, 0, [['wan', '10.255.0.6', 30], ['lan', '10.30.1.1', 24]], [['0.0.0.0', 0, '10.255.0.5']]);
  s.add('sw1', 'switch', 'HQ-Switch', -520, -160);
  s.add('sw4', 'switch', 'Server-Switch', -520, 160);
  s.add('sw2', 'switch', 'Branch-Switch', 0, -190);
  s.add('sw3', 'switch', 'Depot-Switch', 520, -160);
  host(s, 'pca', 'pc', 'Anna-PC', -720, -230, '10.10.1.10', '10.10.1.1');
  host(s, 'lapa', 'laptop', 'Ben-Laptop', -720, -90, '10.10.1.11', '10.10.1.1');
  host(s, 'files', 'server', 'File-Server', -720, 90, '10.10.2.10', '10.10.2.1');
  host(s, 'wiki', 'server', 'Wiki-Server', -720, 230, '10.10.2.11', '10.10.2.1');
  host(s, 'pcb', 'pc', 'Cara-PC', -130, -330, '10.20.1.10', '10.20.1.1');
  host(s, 'prn', 'printer', 'Branch-Printer', 130, -330, '10.20.1.20', '10.20.1.1');
  host(s, 'pcc', 'pc', 'Depot-PC', 720, -230, '10.30.1.10', '10.30.1.1');
  host(s, 'scan', 'iot', 'Depot-Scanner', 720, -90, '10.30.1.30', '10.30.1.1');
  for (const [a, b] of [['pca', 'sw1'], ['lapa', 'sw1'], ['sw1', 'r1'], ['files', 'sw4'], ['wiki', 'sw4'], ['sw4', 'r1'], ['r1', 'r2'], ['pcb', 'sw2'], ['prn', 'sw2'], ['sw2', 'r2'], ['r2', 'r3'], ['pcc', 'sw3'], ['scan', 'sw3'], ['sw3', 'r3']]) s.link(a, b);
}

export const SITE_TICKETS = [
  ticket('depot-files', 'The depot cannot fetch the stock list', 'Hard', 'The depot PC cannot reach the file server at head office. The scanner next to it has the same trouble.', sites,
    [ping('Depot PC pings the file server', 'pcc', 'files'), ping('Scanner pings the file server', 'scan', 'files')],
    [routeTo('r1', '10.30.1.0', null), routeTo('r2', '10.10.0.0', { prefix: 24 })]),
  ticket('branch-one-way', 'Calls go out, nothing comes back', 'Hard', 'Cara at the branch cannot reach the wiki. Ben at head office cannot reach Cara either.', sites,
    [ping('Cara pings the wiki', 'pcb', 'wiki'), ping('Ben pings Cara', 'lapa', 'pcb')],
    [routeTo('r2', '10.10.0.0', { gateway: '10.255.0.6' }), gateway('wiki', '10.10.2.254')]),
  ticket('printer-from-hq', 'Nobody can print at the branch from head office', 'Hard', 'Head office sends paperwork to the branch printer. Since yesterday nothing arrives there.', sites,
    [ping('Anna pings the branch printer', 'pca', 'prn'), ping('Cara pings the branch printer', 'pcb', 'prn')],
    [gateway('prn', '10.20.1.254'), mask('prn', 28)]),
  ticket('depot-island', 'The depot went quiet', 'Hard', 'No one at the depot can reach the rest of the company since the electrician was there.', sites,
    [ping('Depot PC pings Anna', 'pcc', 'pca'), ping('Depot PC pings the scanner', 'pcc', 'scan')],
    [cableDown('r2', 'r3'), powerOff('sw3')]),
  ticket('two-of-a-kind', 'The laptop drops in and out', 'Hard', 'Ben’s laptop reaches the servers one moment and not the next, and Anna complains about the same.', sites,
    [ping('Ben pings the file server', 'lapa', 'files'), ping('Anna pings the wiki', 'pca', 'wiki'), ping('Anna pings Ben', 'pca', 'lapa')],
    [address('lapa', '10.10.1.10'), mask('pca', 16)]),
  ticket('server-room-move', 'After the server room move', 'Hard', 'The servers were moved to a new rack. Head office reaches them only partly, the branch not at all.', sites,
    [ping('Anna pings the file server', 'pca', 'files'), ping('Anna pings the wiki', 'pca', 'wiki'), ping('Cara pings the file server', 'pcb', 'files')],
    [cableDown('sw4', 'r1'), address('wiki', '10.10.3.11')]),
  ticket('renumbered-branch', 'The branch was renumbered', 'Expert', 'The branch moved to a new address plan over the weekend and half of the company cannot reach it.', sites,
    [ping('Anna pings Cara', 'pca', 'pcb'), ping('Depot PC pings the branch printer', 'pcc', 'prn'), ping('Cara pings the file server', 'pcb', 'files')],
    [routeTo('r1', '10.20.1.0', { destination: '10.2.1.0' }), address('r2', '10.20.2.1', 1), gateway('pcb', '10.20.1.254')]),
  ticket('monday-everything', 'Monday, and everything is broken', 'Expert', 'Tickets from all three sites at once: printing, files and the depot scanner.', sites,
    [ping('Cara pings the file server', 'pcb', 'files'), ping('Anna pings the branch printer', 'pca', 'prn'), ping('Scanner pings the wiki', 'scan', 'wiki'), ping('Depot PC pings Cara', 'pcc', 'pcb')],
    [gateway('files', '10.10.2.100'), powerOff('prn'), routeTo('r3', '0.0.0.0', { gateway: '10.255.0.1' }), routeTo('r2', '10.30.1.0', { prefix: 32 })]),
  ticket('wrong-cables-wrong-numbers', 'The new WAN links', 'Expert', 'The provider changed the links between the sites and someone typed the new settings in by hand.', sites,
    [ping('Anna pings the depot PC', 'pca', 'pcc'), ping('Cara pings the wiki', 'pcb', 'wiki'), ping('Depot PC pings the branch printer', 'pcc', 'prn')],
    [address('r2', '10.255.0.9', 0), routeTo('r2', '10.30.1.0', { gateway: '10.255.0.2' }), address('r3', '10.255.0.10', 0)]),
  ticket('quiet-scanner', 'The scanner books nothing', 'Expert', 'Goods are scanned at the depot, but the file server never receives a thing. The depot PC is no better.', sites,
    [ping('Scanner pings the file server', 'scan', 'files'), ping('File server pings the depot PC', 'files', 'pcc'), ping('Scanner pings the depot PC', 'scan', 'pcc')],
    [mask('scan', 28), gateway('files', '10.10.1.1'), routeTo('r1', '10.30.1.0', { gateway: '10.255.0.6' }), address('pcc', '10.30.1.30')]),
  ticket('audit-night', 'The night before the audit', 'Expert', 'The auditors need the wiki and the file server from every site. Neither works from everywhere.', sites,
    [ping('Anna pings the wiki', 'pca', 'wiki'), ping('Cara pings the file server', 'pcb', 'files'), ping('Depot PC pings the wiki', 'pcc', 'wiki'), ping('Ben pings the file server', 'lapa', 'files')],
    [mask('wiki', 30), routeTo('r2', '10.10.0.0', { destination: '10.11.0.0' }), gateway('lapa', '10.10.2.1'), cableDown('pcc', 'sw3')]),
  ticket('new-intern', 'The intern tidied up', 'Expert', 'A helpful intern "cleaned up" routers and desks. Complaints now arrive from every floor.', sites,
    [ping('Anna pings Cara', 'pca', 'pcb'), ping('Ben pings the depot PC', 'lapa', 'pcc'), ping('Cara pings the scanner', 'pcb', 'scan'), ping('Wiki pings the branch printer', 'wiki', 'prn')],
    [routeTo('r1', '10.20.1.0', null), routeTo('r1', '10.30.1.0', null), routeTo('r3', '0.0.0.0', null), gateway('wiki', '10.10.2.10'), cableDown('prn', 'sw2')]),
];
