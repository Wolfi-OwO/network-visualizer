/// <reference types="mocha" />
// One block per finding of the security review.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { assert, request, app, loginAgent } from '../common.js';
import { UserModel } from '../../src/db/models/user.model.js';
import { takeStreamSlot } from '../../src/handlers/packets.handlers.js';
import { EXAMPLES, buildExample, type ExampleKey } from '../../src/db/example-networks.js';
import { LIMITS, assertListWithinLimits } from '../../src/lib/limits.js';
import { logger } from '../../src/lib/logger.js';

const newNetwork = async () =>
  (await request(app).post('/api/networks').send({ name: 'limits' })).body.id as string;
const node = (config: object = {}) => ({ id: 'n', type: 'pc', position: { x: 0, y: 0 }, config });

describe('security: subnet calculation is bounded', () => {
  for (const body of [
    { network: '0.0.0.0/0', prefixLength: 32 },
    { network: '0.0.0.0/0', count: 4e9 },
    { network: '10.0.0.0/24', prefixLength: '32' },
    { network: '10.0.0.0/24', count: -1 },
    { network: '10.0.0.0/24', prefixLength: 8 },
  ]) {
    it(`refuses ${JSON.stringify(body)}`, async () => {
      assert.equal((await request(app).post('/api/cidr/subnets').send(body)).status, 400);
    });
  }
  it('still lists an ordinary split', async () => {
    const res = await request(app)
      .post('/api/cidr/subnets')
      .send({ network: '10.0.0.0/16', prefixLength: 24 });
    assert.equal(res.body.count, 256);
  });
  it('refuses an endless list of networks to summarise', async () => {
    const networks = Array.from({ length: 1025 }, () => '10.0.0.0/24');
    assert.equal((await request(app).post('/api/cidr/supernets').send({ networks })).status, 400);
  });
});

describe('security: role and account come from the database, not the token', () => {
  it('a demoted administrator loses access at once, and a deleted one is signed out', async () => {
    const agent = await loginAgent('revoke@example.com');
    await UserModel.updateOne({ email: 'revoke@example.com' }, { role: 'admin' });
    assert.equal((await agent.get('/api/users')).status, 200);
    await UserModel.updateOne({ email: 'revoke@example.com' }, { role: 'viewer' });
    assert.equal((await agent.get('/api/users')).status, 403);
    assert.equal((await agent.patch('/api/capture').send({ capturing: false })).status, 403);
    assert.equal((await agent.delete('/api/packets')).status, 403);
    await UserModel.deleteOne({ email: 'revoke@example.com' });
    assert.equal((await agent.get('/api/users')).status, 401);
  });
});

describe('security: stored networks are bounded', () => {
  it('refuses too many nodes, oversized lists, too many bytes and long names', async () => {
    const id = await newNetwork();
    const put = (body: object) => request(app).put(`/api/networks/${id}`).send(body);
    const many = Array.from({ length: LIMITS.nodes + 1 }, () => node());
    assert.equal((await put({ nodes: many })).status, 400);
    const rules = Array.from({ length: LIMITS.listLength + 1 }, () => ({}));
    assert.equal((await put({ nodes: [node({ firewallRules: rules })] })).status, 400);
    assert.equal((await put({ nodes: [node({ note: 'x'.repeat(LIMITS.bytes) })] })).status, 400);
    assert.equal((await put({ name: 'x'.repeat(LIMITS.nameLength + 1) })).status, 400);
    assert.equal(
      (
        await request(app)
          .post('/api/networks')
          .send({ name: { a: 1 } })
      ).status,
      400,
    );
    const added = await request(app)
      .post(`/api/networks/${id}/nodes`)
      .send({ type: 'pc', position: { x: 0, y: 0 }, config: { firewallRules: rules } });
    assert.equal(added.status, 400);
  });

  it('caps the number of networks of one owner', async () => {
    const guest = supertest.agent(app).set('Cookie', `netviz_guest=${'q'.repeat(43)}`);
    for (let i = 0; i < LIMITS.networksPerOwner; i++)
      await guest.post('/api/networks').send({ name: `n${i}` });
    assert.equal((await guest.post('/api/networks').send({ name: 'one more' })).status, 400);
  });

  it('keeps only the newest versions', async () => {
    const id = await newNetwork();
    for (let i = 0; i <= LIMITS.versionsPerNetwork; i++)
      await request(app).post(`/api/networks/${id}/versions`).send({});
    const list = await request(app).get(`/api/networks/${id}/versions`);
    assert.equal(list.body.count, LIMITS.versionsPerNetwork);
    assert.equal(list.body.items[0].version, LIMITS.versionsPerNetwork + 1);
  });

  it('accepts every ready-made example', () => {
    for (const key of Object.keys(EXAMPLES) as ExampleKey[]) {
      const example = buildExample(key);
      if (!example) continue;
      assertListWithinLimits('nodes', example.nodes);
      assertListWithinLimits('edges', example.edges);
    }
  });
});

describe('security: writes from another site are refused', () => {
  it('refuses a foreign or opaque Origin and takes its own', async () => {
    const post = (origin: string) =>
      request(app).post('/api/networks').set('Origin', origin).send({ name: 'x' });
    assert.equal((await post('https://evil.woofi-developments.at')).status, 403);
    assert.equal((await post('null')).status, 403);
    const own = await request(app)
      .post('/api/networks')
      .set('Host', 'netviz.example')
      .set('Origin', 'https://netviz.example')
      .send({ name: 'x' });
    assert.equal(own.status, 201);
  });
});

describe('security: open packet streams are bounded', () => {
  it('limits streams per client and in total, and frees them again', () => {
    const first = takeStreamSlot('a', 1, 2);
    assert.ok(first);
    assert.equal(takeStreamSlot('a', 1, 2), null);
    const second = takeStreamSlot('b', 1, 2);
    assert.ok(second);
    assert.equal(takeStreamSlot('c', 1, 2), null);
    first();
    second();
    const again = takeStreamSlot('a', 1, 2);
    assert.ok(again);
    again();
  });
});

describe('security: sign-in errors and logs carry nothing from the URL', () => {
  it('redirects with the provider name only', async () => {
    const res = await request(app).get(
      '/auth/google/callback?error=x&error_description=Call+this+number',
    );
    assert.equal(res.headers.location, '/login?error=google');
  });
  it('logs a request without its query string (it carries the authorization code)', async () => {
    const lines: string[] = [];
    const info = logger.info;
    logger.info = ((message: string) => lines.push(message)) as unknown as typeof logger.info;
    try {
      await request(app).get('/api/info?code=secret-code');
    } finally {
      logger.info = info;
    }
    assert.ok(lines.some((line) => line.startsWith('GET /api/info ->')));
    assert.ok(!lines.join().includes('secret-code'));
  });
});

// The limits and the CORS default only exist in production, which is fixed at import time: run it as its own process.
describe('security: production behaviour', () => {
  it('has no localhost CORS default, limits creating and limits streams', async function () {
    this.timeout(30000);
    const { host, port } = mongoose.connection;
    const script = `
      const mongoose = (await import('mongoose')).default;
      const app = (await import('./src/app.ts')).default;
      await mongoose.connect('mongodb://${host}:${port}/netviz_prodcheck');
      const server = app.listen(0, '127.0.0.1', async () => {
        const base = 'http://127.0.0.1:' + server.address().port;
        const cors = (await fetch(base + '/api', { headers: { Origin: 'http://localhost:5173' } }))
          .headers.get('access-control-allow-origin');
        const create = [];
        for (let i = 0; i < 3; i++) create.push((await fetch(base + '/api/networks', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"a"}' })).status);
        const stop = new AbortController();
        const stream = async () => (await fetch(base + '/api/packets/stream', { signal: stop.signal })).status;
        const streams = [await stream(), await stream()];
        console.log('RESULT ' + JSON.stringify({ cors, create, streams }));
        stop.abort();
        await mongoose.connection.dropDatabase();
        process.exit(0);
      });`;
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', script],
      {
        env: {
          PATH: process.env.PATH,
          // Node passes the coverage directory on by itself; the child's differently compiled copy would skew the report.
          NODE_V8_COVERAGE: '',
          NODE_ENV: 'production',
          JWT_SECRET: 'x'.repeat(40),
          CREATE_RATE_LIMIT: '2',
          MAX_STREAMS_PER_CLIENT: '1',
          LOG_LEVEL: 'error',
        },
      },
    );
    const result = JSON.parse(stdout.split('RESULT ')[1]);
    assert.deepEqual(result, { cors: null, create: [201, 201, 429], streams: [200, 429] });
  });
});

describe('security: container settings', () => {
  const read = (file: string) => readFile(new URL(`../../../infrastructure/${file}`, import.meta.url), 'utf8');
  it('publishes the password-less database on loopback only', async () => {
    assert.match(await read('docker-compose.yml'), /- '127\.0\.0\.1:27017:27017'/);
  });
  it('runs the app without capabilities or privilege gain', async () => {
    for (const file of ['docker-compose.yml', 'docker-compose.prod.yml', 'deploy/staging/docker-compose.yml']) {
      const compose = await read(file);
      assert.match(compose, /cap_drop: \[ALL\]/, file);
      assert.match(compose, /no-new-privileges:true/, file);
    }
  });
});
