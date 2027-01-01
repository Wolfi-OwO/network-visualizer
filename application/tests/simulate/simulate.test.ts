/// <reference types="mocha" />
import { app, request, assert, loginAgent } from './common.ts';
import { ShareModel } from '../../src/db/models/share.model.js';
import { buildChallenge, CHALLENGES } from '../../src/db/challenges.js';
import { checkChallenge } from '../../src/services/challenge-service.js';
import { runCommand } from '../../src/services/shell-service.js';
import { formatIpv6, linkLocal, parseIpv6 } from '../../src/lib/ipv6.js';
import type { NetworkTopology } from '../../src/types/index.js';

const load = (key: string) => ({ id: 't', name: 't', createdAt: 0, updatedAt: 0, ...buildChallenge(key)! }) as NetworkTopology;
const output = (r: ReturnType<typeof runCommand>) => r.steps.flatMap((s) => s.lines).join('\n');
const config = (t: NetworkTopology, id: string) => t.nodes.find((n) => n.id === id)!.config;

const REPAIRS: Record<string, (t: NetworkTopology) => void> = {
  mask: (t) => Object.assign(config(t, 'pc1').interfaces![0], { subnetMask: '255.255.255.0', cidr: '/24' }),
  gateway: (t) => (config(t, 'pc1').routingTable![0].gateway = '192.168.1.1'),
  duplicate: (t) => (config(t, 'pc2').interfaces![0].ipAddress = '192.168.1.11'),
  firewall: (t) => (config(t, 'fw').firewallRules![0].enabled = false),
  route: (t) => (config(t, 'r1').routingTable![0].destination = '10.2.0.0'),
  ipv6: (t) => (config(t, 'r1').interfaces![0].ipv6 = '2001:db8:1::1/64'),
};

describe('simulate: challenges', () => {
  // Tickets built from a fault list are proved in tickets.test.ts.
  for (const { key } of CHALLENGES.filter((c) => !c.faults)) {
    it(`${key} starts broken and the intended repair solves it`, () => {
      const t = load(key);
      assert.equal(checkChallenge(key, t)!.solved, false);
      REPAIRS[key](t);
      const after = checkChallenge(key, t)!;
      assert.equal(after.solved, true, JSON.stringify(after.goals));
    });
  }

  it('opening the whole firewall does not count: SSH has to stay closed', () => {
    const t = load('firewall');
    config(t, 'fw').firewallRules = [{ ...config(t, 'fw').firewallRules![0], action: 'allow' }];
    assert.equal(checkChallenge('firewall', t)!.solved, false);
  });
});

describe('simulate: command line', () => {
  it('ping asks by ARP first, gets four replies and learns the gateway', () => {
    const r = runCommand(load('ipv6'), 'pc1', 'ping 192.168.2.10');
    assert.match(output(r), /Received = 4, Lost = 0/);
    assert.equal(r.steps.find((s) => s.flight)!.flight!.kind, 'arp');
    assert.ok(r.learned.some((n) => n.nodeId === 'pc1' && n.ip === '192.168.1.1'));
    assert.ok(r.frames.length >= 10);
  });

  it('a wrong gateway reads like Windows: host unreachable, with a reason behind it', () => {
    const r = runCommand(load('gateway'), 'pc1', 'ping File-Server');
    assert.match(output(r), /Destination host unreachable/);
    assert.match(r.why!, /192\.168\.1\.254/);
  });

  it('tracert lists the router and the target', () => {
    assert.match(output(runCommand(load('ipv6'), 'pc1', 'tracert 192.168.2.10')), /192\.168\.1\.1[\s\S]*192\.168\.2\.10/);
  });

  it('arp -a is empty until something was sent', () => {
    assert.match(output(runCommand(load('mask'), 'pc2', 'arp -a')), /No ARP Entries Found/);
  });

  it('IPv6 comes from the router advertisement and ping -6 uses neighbor discovery', () => {
    const t = load('ipv6');
    REPAIRS.ipv6(t);
    assert.match(output(runCommand(t, 'pc1', 'ipconfig')), /2001:db8:1::5eff:fe00:\w+ {2}\(from router advertisement\)/);
    const r = runCommand(t, 'pc1', 'ping -6 File-Server');
    assert.match(output(r), /Received = 4/);
    assert.ok(r.learned.some((n) => n.family === 6));
    assert.equal((r.frames[0][12] << 8) | r.frames[0][13], 0x86dd);
  });

  it('writes and reads addresses in canonical form', () => {
    assert.equal(formatIpv6(parseIpv6('2001:0DB8:0000:0000:0001:0000:0000:0001')!), '2001:db8::1:0:0:1');
    assert.equal(linkLocal('02:00:5e:00:00:01'), 'fe80::5eff:fe00:1');
    assert.equal(parseIpv6('1::2::3'), null);
  });
});

describe('simulate: API without an account', () => {
  it('lists the challenges, loads one and checks it', async () => {
    const list = await request(app).get('/api/challenges');
    assert.equal(list.body.items.length, CHALLENGES.length);
    const one = await request(app).post('/api/challenges/mask/runs');
    const res = await request(app).post('/api/challenges/mask/checks').send({ nodes: one.body.nodes, edges: one.body.edges });
    assert.equal(res.status, 201);
    assert.equal(res.body.solved, false);
    assert.equal((await request(app).post('/api/challenges/nope/runs')).status, 404);
  });

  it('runs a command and refuses a malformed network', async () => {
    const network = buildChallenge('mask')!;
    const res = await request(app).post('/api/simulate/commands').send({ ...network, nodeId: 'pc1', line: 'ipconfig' });
    assert.equal(res.status, 201);
    for (const body of [{}, { nodes: [null], edges: [] }, { nodes: [{ id: 'a', type: 'pc', label: 'a', config: { interfaces: 'x' } }], edges: [] }]) {
      assert.equal((await request(app).post('/api/simulate/commands').send({ ...body, nodeId: 'a', line: 'ipconfig' })).status, 400);
    }
  });
});

describe('simulate: unsaved traces', () => {
  it('traces a network that exists only in the request', async () => {
    const { body } = await request(app).post('/api/challenges/mask/runs');
    const network = { nodes: body.nodes, edges: body.edges };
    const res = await request(app)
      .post('/api/simulate/traces')
      .send({ ...network, srcNodeId: 'pc1', dstNodeId: 'pc2', protocol: 'icmp' });
    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
  });
});

describe('share links', () => {
  const network = async () => {
    const { body } = await request(app).post('/api/challenges/mask/runs');
    return { name: 'Office', nodes: body.nodes, edges: body.edges };
  };

  it('stores a network anyone can open, and only its owner can list or delete', async () => {
    const owner = request.agent(app);
    const made = await owner.post('/api/shares').send(await network());
    assert.equal(made.status, 201);
    assert.match(made.body.id, /^[\w-]{12}$/);

    const opened = await request(app).get(`/api/shares/${made.body.id}`);
    assert.equal(opened.status, 200);
    assert.equal(opened.body.name, 'Office');
    assert.equal(opened.body.nodes.length, (await network()).nodes.length);
    assert.equal(opened.body.ownerId, undefined);

    assert.equal((await owner.get('/api/shares')).body.items.length, 1);
    const stranger = request.agent(app);
    assert.equal((await stranger.get('/api/shares')).body.items.length, 0);
    assert.equal((await stranger.delete(`/api/shares/${made.body.id}`)).status, 404);
    assert.equal((await owner.delete(`/api/shares/${made.body.id}`)).status, 204);
    assert.equal((await request(app).get(`/api/shares/${made.body.id}`)).status, 404);
  });

  it('limits a guest to a date within 90 days', async () => {
    const guest = request.agent(app);
    const body = await network();
    assert.equal((await guest.post('/api/shares').send({ ...body, expiresInDays: 90 })).status, 201);
    for (const long of [null, 91, 365])
      assert.equal((await guest.post('/api/shares').send({ ...body, expiresInDays: long })).status, 400, String(long));
  });

  it('expires after the chosen number of days, or never for an account', async () => {
    const owner = await loginAgent('sharer@netviz.local');
    const body = await network();
    const day = 24 * 60 * 60 * 1000;
    const week = await owner.post('/api/shares').send({ ...body, expiresInDays: 7 });
    assert.ok(Math.abs(new Date(week.body.expiresAt).getTime() - Date.now() - 7 * day) < 60_000);
    const never = await owner.post('/api/shares').send({ ...body, expiresInDays: null });
    assert.equal(never.status, 201);
    assert.equal(never.body.expiresAt, undefined);
    assert.equal((await request(app).get(`/api/shares/${never.body.id}`)).status, 200);
    for (const bad of [0, -1, 1.5, 3651, '7'])
      assert.equal((await owner.post('/api/shares').send({ ...body, expiresInDays: bad })).status, 400, String(bad));

    // Past its date a link is gone at once, not only when the database sweeps it.
    await ShareModel.updateOne({ id: week.body.id }, { expiresAt: new Date(Date.now() - 1000) });
    assert.equal((await request(app).get(`/api/shares/${week.body.id}`)).status, 404);
    assert.equal((await owner.get('/api/shares')).body.items.length, 1);
  });

  it('refuses a malformed network and a twenty-first link', async () => {
    const owner = request.agent(app);
    assert.equal((await owner.post('/api/shares').send({ nodes: 'x' })).status, 400);
    const body = await network();
    for (let i = 0; i < 20; i++) assert.equal((await owner.post('/api/shares').send(body)).status, 201);
    assert.equal((await owner.post('/api/shares').send(body)).status, 409);
  });
});

describe('simulate: unsupported switches', () => {
  it('names the switch instead of looking up its value as a host', async () => {
    const { body } = await request(app).post('/api/challenges/mask/runs');
    const res = await request(app)
      .post('/api/simulate/commands')
      .send({ nodes: body.nodes, edges: body.edges, nodeId: 'pc1', line: 'ping -n 3 PC-2' });
    assert.match(JSON.stringify(res.body.steps), /-n is not supported/);
  });
});
