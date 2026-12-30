/// <reference types="mocha" />
import supertest from 'supertest';
import { app, assert, loginAgent } from './common.ts';
import { RunModel } from '../../src/db/models/run.model.js';
import { UserModel } from '../../src/db/models/user.model.js';
import { readDisplayName } from '../../src/lib/display-name.js';

async function solveMask(agent: ReturnType<typeof supertest.agent>) {
  const { body } = await agent.post('/api/challenges/mask/runs').expect(201);
  Object.assign(body.nodes.find((n: { id: string }) => n.id === 'pc1').config.interfaces[0], { subnetMask: '255.255.255.0', cidr: '/24' });
  return { nodes: body.nodes, edges: body.edges };
}
const check = (agent: ReturnType<typeof supertest.agent>, network: object) => agent.post('/api/challenges/mask/checks').send(network).expect(201);

describe('leaderboard', () => {
  beforeEach(() => RunModel.deleteMany({}));

  it('times the first solve from the first time the ticket was opened', async () => {
    const guest = supertest.agent(app);
    const network = await solveMask(guest);
    await RunModel.updateMany({}, { startedAt: Date.now() - 60_000 });
    await guest.post('/api/challenges/mask/runs'); // opening it again must not restart the clock
    const first = (await check(guest, network)).body.run;
    assert.ok(first.ms >= 60_000);
    assert.equal(first.first, true);
    const again = (await check(guest, network)).body.run;
    assert.equal(again.ms, first.ms);
    assert.equal(again.first, false);
  });

  it('shows an entry only once it has a name, and never gives out who owns it', async () => {
    const guest = supertest.agent(app);
    await check(guest, await solveMask(guest));
    assert.deepEqual((await guest.get('/api/leaderboard')).body.overall, []);
    await guest.put('/api/leaderboard/name').send({ name: '  Robin   R ' }).expect(200);
    const board = (await guest.get('/api/leaderboard')).body;
    assert.equal(board.overall[0].name, 'Robin R');
    assert.equal(board.overall[0].you, true);
    assert.equal(board.tickets.find((t: { key: string }) => t.key === 'mask').entries.length, 1);
    assert.ok(!JSON.stringify(board).includes('guest:'));
    await guest.delete('/api/leaderboard/name').expect(204);
    assert.deepEqual((await guest.get('/api/leaderboard')).body.overall, []);
  });

  it('does not rank a repair that rewires the network', async () => {
    const guest = supertest.agent(app);
    const { nodes, edges } = await solveMask(guest);
    const extra = { ...edges[0], id: 'cheat', source: 'pc1', target: 'srv' };
    const res = await check(guest, { nodes, edges: [...edges, extra] });
    assert.equal(res.body.sameWiring, false);
    assert.equal(res.body.run, undefined);
  });

  it('lets only an admin remove a name, for good', async () => {
    const guest = supertest.agent(app);
    await check(guest, await solveMask(guest));
    await guest.put('/api/leaderboard/name').send({ name: 'Rude one' });
    const id = (await guest.get('/api/leaderboard')).body.overall[0].id;
    await guest.delete(`/api/leaderboard/entries/${id}`).expect(401);
    const admin = await loginAgent('board-admin@example.com');
    await UserModel.updateOne({ email: 'board-admin@example.com' }, { role: 'admin' });
    await admin.delete(`/api/leaderboard/entries/${id}`).expect(204);
    await guest.put('/api/leaderboard/name').send({ name: 'Another' });
    assert.deepEqual((await guest.get('/api/leaderboard')).body.overall, []);
  });

  it('refuses names that are too long, rude, reserved or look like an address', () => {
    for (const bad of ['x', 'a'.repeat(21), 'F u c k', 'sh1t head', 'Admin', 'me@host.at', '<b>', 7]) {
      assert.throws(() => readDisplayName(bad), JSON.stringify(bad));
    }
    assert.equal(readDisplayName('Jürgen_7'), 'Jürgen_7');
  });

  it('exports and erases the times with the account', async () => {
    const user = await loginAgent('runner@example.com');
    await check(user, await solveMask(user));
    assert.equal((await user.get('/api/me/export')).body.repairTimes.length, 1);
    await user.delete('/api/me').expect(204);
    assert.equal(await RunModel.countDocuments({}), 0);
  });
});
