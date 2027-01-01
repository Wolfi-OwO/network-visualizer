// A company edge: staff and guest networks behind a router, a firewall, and a DMZ with web, mail and database
// servers. Every ticket also says what must stay closed, so opening everything never counts.

import { rule, type Sketch } from '../example-kit.js';
import { address, closed, gateway, host, listening, mask, open, ping, router, routeTo, ruleAdd, ruleChange, ticket } from './kit.js';

const STAFF = '192.168.10.0/24';
const GUEST = '192.168.20.0/24';
const ADMIN = '192.168.10.5/32';
const WEB = '192.168.50.10/32';
const MAIL = '192.168.50.25/32';
const DB = '192.168.50.30/32';
const DMZ = '192.168.50.0/24';

function edge(s: Sketch): void {
  router(s, 'r1', 'Core-Router', -200, 0, [['staff', '192.168.10.1', 24], ['guest', '192.168.20.1', 24], ['up', '192.168.0.2', 30]], [
    ['192.168.50.0', 24, '192.168.0.1'],
  ]);
  router(s, 'fw', 'Firewall', 120, 0, [['inside', '192.168.0.1', 30], ['dmz', '192.168.50.1', 24]], [
    ['192.168.10.0', 24, '192.168.0.2'],
    ['192.168.20.0', 24, '192.168.0.2'],
  ], {
    firewallRules: [
      rule(10, 'allow', 'tcp', STAFF, WEB, '80', 'both', 'Staff to website'),
      rule(15, 'allow', 'tcp', STAFF, WEB, '443', 'both', 'Staff to website (TLS)'),
      rule(20, 'allow', 'tcp', STAFF, MAIL, '25', 'both', 'Staff to mail'),
      rule(30, 'allow', 'tcp', ADMIN, DMZ, '22', 'both', 'Admin SSH'),
      rule(35, 'allow', 'tcp', ADMIN, DB, '5432', 'both', 'Admin database'),
      rule(40, 'allow', 'tcp', GUEST, WEB, '443', 'both', 'Guests to website'),
      rule(50, 'allow', 'icmp', 'any', 'any', 'any', 'both', 'Ping'),
      rule(900, 'deny', 'any', 'any', 'any', 'any', 'both', 'Everything else'),
    ],
  }, 'firewall');
  s.add('swS', 'switch', 'Staff-Switch', -440, -150);
  s.add('swG', 'switch', 'Guest-Switch', -440, 150);
  s.add('swD', 'switch', 'DMZ-Switch', 360, 0);
  host(s, 'admin', 'laptop', 'Admin-Laptop', -660, -230, '192.168.10.5', '192.168.10.1');
  host(s, 'staff', 'pc', 'Staff-PC', -660, -80, '192.168.10.20', '192.168.10.1');
  host(s, 'guest', 'phone', 'Guest-Phone', -660, 150, '192.168.20.30', '192.168.20.1');
  host(s, 'web', 'server', 'Web-Server', 580, -170, '192.168.50.10', '192.168.50.1', listening(['HTTP', 80], ['HTTPS', 443], ['SSH', 22]));
  host(s, 'mail', 'mailserver', 'Mail-Server', 580, 0, '192.168.50.25', '192.168.50.1', listening(['SMTP', 25], ['SSH', 22]));
  host(s, 'db', 'database', 'Database', 580, 170, '192.168.50.30', '192.168.50.1', listening(['PostgreSQL', 5432], ['SSH', 22]));
  for (const [a, b] of [['admin', 'swS'], ['staff', 'swS'], ['swS', 'r1'], ['guest', 'swG'], ['swG', 'r1'], ['r1', 'fw'], ['fw', 'swD'], ['swD', 'web'], ['swD', 'mail'], ['swD', 'db']]) s.link(a, b);
}

export const EDGE_TICKETS = [
  ticket('secure-site', 'Only the padlock page fails', 'Hard', 'Staff say the website works over plain HTTP but not over HTTPS, and guests see nothing at all. Guests must stay away from the database.', edge,
    [open('Staff PC opens HTTPS', 'staff', 'web', 443), open('Guest phone opens HTTPS', 'guest', 'web', 443), closed('Guest phone cannot reach the database', 'guest', 'db', 5432)],
    [ruleChange('fw', 15, { dstPort: '8443' }), ruleChange('fw', 40, { enabled: false })]),
  ticket('mail-stuck', 'Mail is stuck in the outbox', 'Hard', 'Nobody in the office can send mail. The admin cannot log in to the mail server either.', edge,
    [open('Staff PC reaches mail', 'staff', 'mail', 25), open('Admin logs in to mail by SSH', 'admin', 'mail', 22), closed('Staff PC cannot use SSH', 'staff', 'mail', 22)],
    [ruleChange('fw', 20, { protocol: 'udp' }), ruleChange('fw', 30, { srcIp: '192.168.10.50/32' })]),
  ticket('rule-order', 'A new block rule', 'Hard', 'A block rule was added yesterday to keep guests out. Now staff lost the website too.', edge,
    [open('Staff PC opens the website', 'staff', 'web', 80), open('Guest phone opens HTTPS', 'guest', 'web', 443), closed('Guest phone cannot reach the database', 'guest', 'db', 5432)],
    [ruleAdd('fw', rule(5, 'deny', 'tcp', 'any', WEB, 'any', 'both', 'Keep guests out')), ruleChange('fw', 40, { dstIp: DB, dstPort: 'any' })]),
  ticket('dmz-dark', 'The whole DMZ is dark', 'Hard', 'Web and mail stopped answering for everyone in the office at the same time.', edge,
    [open('Staff PC opens the website', 'staff', 'web', 80), open('Staff PC reaches mail', 'staff', 'mail', 25), closed('Staff PC cannot reach the database', 'staff', 'db', 5432)],
    [routeTo('r1', '192.168.50.0', { gateway: '192.168.0.5' }), routeTo('fw', '192.168.10.0', null)]),
  ticket('admin-locked-out', 'The admin is locked out', 'Hard', 'The admin cannot reach the database or log in to the web server. Everyone else is fine.', edge,
    [open('Admin opens the database', 'admin', 'db', 5432), open('Admin logs in to the web server', 'admin', 'web', 22), closed('Staff PC cannot reach the database', 'staff', 'db', 5432)],
    [address('admin', '192.168.10.55'), ruleChange('fw', 35, { dstIp: '192.168.50.3/32' })]),
  ticket('guest-leak', 'Guests can see too much', 'Hard', 'A visitor showed the boss a database prompt on their phone. At the same time, staff cannot send mail.', edge,
    [closed('Guest phone cannot reach the database', 'guest', 'db', 5432), closed('Guest phone cannot use SSH on the web server', 'guest', 'web', 22), open('Staff PC reaches mail', 'staff', 'mail', 25), open('Guest phone still opens HTTPS', 'guest', 'web', 443)],
    [ruleAdd('fw', rule(25, 'allow', 'tcp', GUEST, DMZ, 'any', 'both', 'Temporary test')), ruleChange('fw', 20, { dstIp: '192.168.50.26/32' })]),
  ticket('firewall-migration', 'The firewall was replaced', 'Expert', 'The rules were copied to the new firewall by hand. The helpdesk phone has not stopped since.', edge,
    [open('Staff PC opens the website', 'staff', 'web', 80), open('Staff PC reaches mail', 'staff', 'mail', 25), open('Admin opens the database', 'admin', 'db', 5432), closed('Staff PC cannot use SSH', 'staff', 'web', 22)],
    [ruleChange('fw', 10, { srcIp: GUEST }), ruleChange('fw', 20, { dstPort: '52' }), ruleChange('fw', 35, { action: 'deny' }), ruleChange('fw', 30, { srcIp: STAFF })]),
  ticket('two-walls', 'Office and guests, both cut off', 'Expert', 'Neither the office nor the guest Wi-Fi reaches the website. Somebody "optimised" the addressing.', edge,
    [open('Staff PC opens the website', 'staff', 'web', 80), open('Guest phone opens HTTPS', 'guest', 'web', 443), closed('Guest phone cannot reach the database', 'guest', 'db', 5432)],
    [routeTo('fw', '192.168.20.0', { gateway: '192.168.0.1' }), mask('staff', 16), gateway('web', '192.168.50.254')]),
  ticket('backup-night', 'The nightly backup failed', 'Expert', 'The admin laptop runs the backup. Last night it reached neither the database nor the mail server.', edge,
    [open('Admin opens the database', 'admin', 'db', 5432), open('Admin logs in to mail', 'admin', 'mail', 22), ping('Admin pings the database', 'admin', 'db'), closed('Staff PC cannot use SSH on the database', 'staff', 'db', 22)],
    [gateway('admin', '192.168.10.2'), ruleChange('fw', 30, { srcIp: 'any' }), ruleChange('fw', 35, { dstPort: '3306' }), mask('db', 28)]),
  ticket('readdressed-dmz', 'The DMZ got new addresses', 'Expert', 'The web server was given a new address during maintenance. Nothing quite matches any more.', edge,
    [open('Staff PC opens the website', 'staff', 'web', 80), open('Guest phone opens HTTPS', 'guest', 'web', 443), open('Staff PC reaches mail', 'staff', 'mail', 25), closed('Staff PC cannot reach the database', 'staff', 'db', 5432)],
    [address('web', '192.168.50.11'), address('fw', '192.168.51.1', 1), ruleChange('fw', 20, { enabled: false })]),
  ticket('ping-works-nothing-else', 'Ping works, nothing else does', 'Expert', 'Every ping succeeds, yet no page loads and no mail leaves. The database must stay private.', edge,
    [open('Staff PC opens the website', 'staff', 'web', 80), open('Staff PC reaches mail', 'staff', 'mail', 25), open('Guest phone opens HTTPS', 'guest', 'web', 443), closed('Guest phone cannot reach the database', 'guest', 'db', 5432)],
    [ruleAdd('fw', rule(1, 'deny', 'tcp', 'any', 'any', '25', 'both', 'Stop spam')), ruleChange('fw', 10, { protocol: 'udp' }), ruleChange('fw', 40, { srcIp: '192.168.2.0/24' })]),
  ticket('the-audit-findings', 'Audit findings', 'Expert', 'The auditor found doors open that should be shut, and the admin reports that a needed one is shut.', edge,
    [closed('Staff PC cannot reach the database', 'staff', 'db', 5432), closed('Guest phone cannot use SSH on the web server', 'guest', 'web', 22), closed('Staff PC cannot use SSH on mail', 'staff', 'mail', 22), open('Admin logs in to the database', 'admin', 'db', 22), open('Admin opens the database', 'admin', 'db', 5432)],
    [ruleChange('fw', 35, { srcIp: STAFF }), ruleChange('fw', 40, { dstPort: 'any' }), ruleAdd('fw', rule(22, 'allow', 'tcp', STAFF, MAIL, 'any', 'both', 'Mail trouble workaround')), ruleChange('fw', 30, { dstPort: '23' })]),
];
