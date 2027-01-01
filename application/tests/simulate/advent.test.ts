import assert from 'node:assert/strict';
import supertest from 'supertest';
import { app, request } from './common.ts';
import { RunModel } from '../../src/db/models/run.model.js';
import { adventDay, adventNow } from '../../src/services/advent-service.js';
import { ADVENT_DOORS } from '../../src/services/advent-service.js';
import { buildNetwork } from '../../src/db/challenges.js';
import { PAGES } from '../../src/seo/pages.js';

const at = (iso: string) => Date.parse(iso);

describe('advent calendar: the gate', () => {
  it('does not exist before 1 December or after 24 December, Vienna time', () => {
    assert.equal(adventDay(at('2027-11-30T23:59:59+01:00')), 0);
    assert.equal(adventDay(at('2027-12-01T00:00:00+01:00')), 1);
    assert.equal(adventDay(at('2027-12-04T23:59:59+01:00')), 4);
    assert.equal(adventDay(at('2027-12-05T00:00:00+01:00')), 5);
    assert.equal(adventDay(at('2027-12-24T23:59:59+01:00')), 24);
    assert.equal(adventDay(at('2027-12-25T00:00:00+01:00')), 0);
  });

  it('a pretend date counts only in development and test', () => {
    const pretend = '2027-12-10T12:00:00+01:00';
    for (const NODE_ENV of ['development', 'test']) assert.equal(adventNow({ NODE_ENV, ADVENT_NOW: pretend }), at(pretend));
    for (const env of [{ NODE_ENV: 'production', ADVENT_NOW: pretend }, { ADVENT_NOW: pretend }]) {
      assert.ok(Math.abs(adventNow(env) - Date.now()) < 5000);
    }
  });
});

describe('advent calendar: the API', () => {
  const saved = { env: process.env.NODE_ENV, now: process.env.ADVENT_NOW };
  const pretend = (iso: string) => {
    process.env.NODE_ENV = 'test';
    process.env.ADVENT_NOW = iso;
  };
  beforeEach(() => RunModel.deleteMany({}));
  afterEach(() => {
    process.env.NODE_ENV = saved.env;
    if (saved.now === undefined) delete process.env.ADVENT_NOW;
    else process.env.ADVENT_NOW = saved.now;
    if (saved.env === undefined) delete process.env.NODE_ENV;
  });

  it('is not found outside the season, doors included', async () => {
    pretend('2027-11-30T23:59:59+01:00');
    assert.equal((await request(app).get('/api/advent')).status, 404);
    assert.equal((await request(app).post('/api/challenges/advent-2027-01/runs')).status, 404);
  });

  it('is announced to the shell only in season', async () => {
    pretend('2027-11-30T23:59:59+01:00');
    assert.equal((await request(app).get('/auth/me')).headers['x-advent-open'], '0');
    pretend('2027-12-01T00:00:00+01:00');
    assert.equal((await request(app).get('/auth/me')).headers['x-advent-open'], '1');
  });

  it('tells nothing about a locked door but its number', async () => {
    pretend('2027-12-03T10:00:00+01:00');
    const res = await request(app).get('/api/advent');
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.today, 3);
    assert.equal(res.body.doors.length, 24);
    assert.equal(res.body.doors.filter((d: { open: boolean }) => d.open).length, 3);
    for (const d of res.body.doors.slice(3)) assert.deepEqual(Object.keys(d).sort(), ['day', 'open']);
    // No answer travels: the card has the devices and cables, not their settings.
    assert.ok(!JSON.stringify(res.body).includes('10.24.'));
  });

  it('a locked door is refused for opening and for checking, an open one is timed and ranked on its own board', async () => {
    pretend('2027-12-01T00:00:00+01:00');
    const guest = supertest.agent(app);
    const locked = ADVENT_DOORS[1];
    assert.equal((await guest.post(`/api/challenges/${locked.key}/runs`)).status, 404);
    assert.equal((await guest.post(`/api/challenges/${locked.key}/checks`).send(buildNetwork(locked, false))).status, 404);

    const first = ADVENT_DOORS[0];
    assert.equal((await guest.post(`/api/challenges/${first.key}/runs`)).status, 201);
    const check = await guest.post(`/api/challenges/${first.key}/checks`).send(buildNetwork(first, false));
    assert.equal(check.body.solved, true);
    assert.equal(check.body.run.rank, 1);
    const calendar = await guest.get('/api/advent');
    assert.equal(typeof calendar.body.doors[0].solvedMs, 'number');

    const tickets = await guest.get('/api/challenges');
    assert.ok(!JSON.stringify(tickets.body).includes('advent-'));
    const board = await guest.get('/api/leaderboard');
    assert.ok(!JSON.stringify(board.body).includes('advent-'));
  });

  it('is not listed for search engines', () => {
    assert.equal(PAGES['/advent'], undefined);
  });
});
