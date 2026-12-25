/// <reference types="mocha" />
// Two people without an account must never see or touch each other's networks. Uses raw supertest on purpose:
// the shared `request` helper gives every caller the same guest.
import supertest from 'supertest';
import { assert, app } from '../common.js';
import { TopologyModel } from '../../src/db/models/topology.model.js';

/** One browser: keeps its cookies, and has loaded the page once (which is when it learns who it is). */
async function visitor() {
  const agent = supertest.agent(app);
  await agent.get('/auth/me');
  return agent;
}

async function networkOf(agent: Awaited<ReturnType<typeof visitor>>) {
  const net = (await agent.post('/api/networks').send({ name: 'private net' })).body;
  const base = `/api/networks/${net.id}`;
  const node = (
    await agent
      .post(`${base}/nodes`)
      .send({ type: 'pc', label: 'mine', position: { x: 0, y: 0 }, config: {} })
  ).body;
  const peer = (
    await agent
      .post(`${base}/nodes`)
      .send({ type: 'pc', label: 'peer', position: { x: 9, y: 0 }, config: {} })
  ).body;
  const edge = (await agent.post(`${base}/edges`).send({ source: node.id, target: peer.id })).body;
  assert.ok(edge.id, 'no edge to protect');
  const version = (await agent.post(`${base}/versions`).send({ label: 'v' })).body;
  return {
    id: net.id as string,
    base,
    node: node.id as string,
    edge: edge.id as string,
    version: version.id as string,
  };
}

describe('guest isolation', () => {
  it("does not list another guest's network", async () => {
    const alice = await visitor();
    const bob = await visitor();
    const net = await networkOf(alice);
    const ids = (await bob.get('/api/networks')).body.items.map((n: { id: string }) => n.id);
    assert.ok(!ids.includes(net.id));
  });

  it("answers 404 for every read and write on another guest's network", async () => {
    const alice = await visitor();
    const bob = await visitor();
    const { base, node, edge, version } = await networkOf(alice);
    const body = { type: 'pc', label: 'x', position: { x: 1, y: 1 }, config: {} };

    const attempts = [
      bob.get(base),
      bob.get(`${base}/validation`),
      bob.get(`${base}/config`),
      bob.get(`${base}/nodes/${node}/config`),
      bob.get(`${base}/nodes/${node}/control-plane`),
      bob.get(`${base}/versions/${version}`),
      bob.put(base).send({ name: 'taken over' }),
      bob.post(`${base}/nodes`).send(body),
      bob.put(`${base}/nodes/${node}`).send({ label: 'taken over' }),
      bob.delete(`${base}/nodes/${node}`),
      bob.post(`${base}/edges`).send({ source: node, target: node }),
      bob.put(`${base}/edges/${edge}`).send({ source: node, target: node }),
      bob.delete(`${base}/edges/${edge}`),
      bob.post(`${base}/versions`).send({}),
      bob.post(`${base}/versions/${version}/restore`),
      bob.post(`${base}/traces`).send({ srcNodeId: node, dstNodeId: node, protocol: 'ICMP' }),
      bob.delete(base),
    ];
    for (const res of await Promise.all(attempts))
      assert.equal(res.status, 404, `${res.request.method} ${res.request.url}`);
    assert.equal((await bob.get(`${base}/versions`)).body.items?.length ?? 0, 0);

    const after = (await alice.get(base)).body;
    assert.equal(after.name, 'private net');
    assert.deepEqual(
      after.nodes.map((n: { label: string }) => n.label),
      ['mine', 'peer'],
    );
    assert.deepEqual(
      after.edges.map((e: { id: string }) => e.id),
      [edge],
    );
  });

  it("refuses another guest's update and delete, and leaves the network as it was", async () => {
    const alice = await visitor();
    const bob = await visitor();
    const { base } = await networkOf(alice);
    assert.equal((await bob.put(base).send({ name: 'taken over', nodes: [] })).status, 404);
    assert.equal((await bob.delete(base)).status, 404);
    assert.equal((await supertest(app).put(base).send({ name: 'taken over' })).status, 404);
    assert.equal((await supertest(app).delete(base)).status, 404);
    const after = await alice.get(base);
    assert.equal(after.status, 200);
    assert.equal(after.body.name, 'private net');
    assert.equal(after.body.nodes.length, 2);
    assert.equal((await alice.put(base).send({ name: 'renamed by owner' })).status, 200);
    assert.equal((await alice.delete(base)).status, 204);
  });

  it('gives no access for a made-up or borrowed cookie value', async () => {
    const alice = await visitor();
    const { base, id } = await networkOf(alice);
    const stored = await TopologyModel.findOne({ id });
    const owner = String(stored?.ownerId);
    for (const value of ['local', owner, owner.replace('guest:', ''), 'a'.repeat(43), '']) {
      const res = await supertest(app).get(base).set('Cookie', `netviz_guest=${value}`);
      assert.equal(res.status, 404, value);
    }
  });

  it('keeps a returning guest on their own network', async () => {
    const alice = await visitor();
    const first = (await alice.get('/api/networks/default')).body.id;
    assert.equal((await alice.get('/api/networks/default')).body.id, first);
  });

  it('creates one starter network when a new guest asks twice at once', async () => {
    const guest = await visitor();
    const [list, one] = await Promise.all([
      guest.get('/api/networks'),
      guest.get('/api/networks/default'),
    ]);
    assert.equal(list.body.items[0].id, one.body.id);
    assert.equal((await guest.get('/api/networks')).body.items.length, 1);
  });

  it('stores nothing for a visitor who sends no cookie', async () => {
    const before = await TopologyModel.countDocuments();
    assert.equal((await supertest(app).get('/api/networks')).body.items.length, 1);
    assert.equal((await supertest(app).get('/api/networks/default')).status, 200);
    assert.equal(await TopologyModel.countDocuments(), before);
  });

  it('lets guest data expire and leaves account data alone', async () => {
    const guest = await visitor();
    const { id } = await networkOf(guest);
    const user = supertest.agent(app);
    await user.post('/auth/dev-login').send({ email: 'keeper@example.com' });
    const kept = (await user.post('/api/networks').send({ name: 'kept' })).body.id;
    assert.ok((await TopologyModel.findOne({ id }))?.expiresAt);
    assert.equal((await TopologyModel.findOne({ id: kept }))?.expiresAt, undefined);
  });
});
