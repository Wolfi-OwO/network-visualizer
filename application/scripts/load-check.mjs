// Local load check: N concurrent visitors, each with their own guest cookie, editing their own network and keeping a
// packet stream open the way the dashboard does. Fails on any error, any foreign network seen, or a slow p95.
//
//   API_RATE_LIMIT=10000000 CREATE_RATE_LIMIT=10000000 MAX_STREAMS_PER_CLIENT=100000 NODE_ENV=production npm start        # in one shell
//   node scripts/load-check.mjs http://localhost:8080 50 500 1000 # in another
//
// Local targets only: this is deliberately heavy and writes data.
const [base = 'http://localhost:8080', ...args] = process.argv.slice(2);
const levels = args.length ? args.map(Number) : [50, 500, 1000];
const SECONDS = Number(process.env.SECONDS_PER_LEVEL) || 60;
const P95_LIMIT_MS = Number(process.env.P95_LIMIT_MS) || 1000;
// Average pause between one person's actions. Lower it to stress the server instead of imitating people.
const THINK_MS = Number(process.env.THINK_MS) || 10_000;
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname)) {
  console.error('load-check only runs against this machine');
  process.exit(2);
}

const ARRIVAL_MS = 10_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function level(users) {
  const times = [];
  const arriving = [];
  const steady = [];
  const start = Date.now();
  const routes = {};
  const errors = new Map();
  let foreign = 0;
  let streamed = 0;
  const stop = new AbortController();
  const end = Date.now() + SECONDS * 1000;
  const fail = (what) => errors.set(what, (errors.get(what) ?? 0) + 1);

  async function visitor() {
    let cookie = '';
    async function call(method, path, body) {
      const started = performance.now();
      try {
        const res = await fetch(base + path, {
          method,
          headers: { cookie, 'content-type': 'application/json' },
          body: body && JSON.stringify(body),
          signal: AbortSignal.timeout(20_000),
        });
        const set = res.headers.get('set-cookie');
        if (set) cookie = set.split(';')[0];
        const json = res.status === 204 ? {} : await res.json();
        const ms = performance.now() - started;
        times.push(ms);
        // Visitors arrive over the first 5 seconds; their first requests are reported apart from the rest.
        (Date.now() - start < ARRIVAL_MS ? arriving : steady).push(ms);
        (routes[`${method} ${path.replace(/[0-9a-f-]{36}/g, ':id')}`] ??= []).push(ms);
        if (res.ok) return json;
        fail(`${res.status} ${method}`);
      } catch (error) {
        fail(error.cause?.code ?? error.name);
      }
    }

    // Arrive spread over a few seconds, as people do.
    await sleep(Math.random() * 5000);
    // Without an identity nothing is kept, and the rest of this visit would only report follow-on errors.
    if ((await call('GET', '/auth/me')) === undefined) return;
    const own = (await call('GET', '/api/networks'))?.items?.[0]?.id;
    if (!own) return;
    const stream = process.env.NO_STREAM ? null : fetch(`${base}/api/packets/stream?summary=1`, { signal: stop.signal })
      ?.then(async (res) => {
        for await (const chunk of res.body) streamed += chunk.length;
      })
      .catch((error) => error.name !== 'AbortError' && fail('stream'));

    while (Date.now() < end) {
      const list = await call('GET', '/api/networks');
      if (list && (list.items.length !== 1 || list.items[0].id !== own)) foreign++;
      await call('GET', `/api/networks/${own}/validation`);
      const node = await call('POST', `/api/networks/${own}/nodes`, {
        type: 'pc',
        label: 'load',
        position: { x: 0, y: 0 },
        config: {},
      });
      if (node) await call('DELETE', `/api/networks/${own}/nodes/${node.id}`).catch(() => {});
      await sleep(THINK_MS * (0.5 + Math.random()));
    }
    stop.abort();
    await stream;
    await call('DELETE', `/api/networks/${own}`);
  }

  await Promise.all(Array.from({ length: users }, visitor));
  for (const list of [times, arriving, steady]) list.sort((a, b) => a - b);
  const p95 = (list) => Math.round(list[Math.floor((list.length - 1) * 0.95)] ?? 0);
  const at = (q) => Math.round(times[Math.floor((times.length - 1) * q)] ?? 0);
  const ok = errors.size === 0 && foreign === 0 && at(0.95) <= P95_LIMIT_MS;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} users=${users} requests=${times.length} rps=${Math.round(times.length / SECONDS)} ` +
      `p50=${at(0.5)}ms p95=${at(0.95)}ms p99=${at(0.99)}ms foreign=${foreign} ` +
      `arrivalP95=${p95(arriving)}ms steadyP95=${p95(steady)}ms ` +
      `streamMB/s=${(streamed / 1e6 / SECONDS).toFixed(1)} errors=${JSON.stringify(Object.fromEntries(errors))}`,
  );
  if (process.env.VERBOSE)
    for (const [route, list] of Object.entries(routes)) {
      list.sort((a, b) => a - b);
      const q = (n) => Math.round(list[Math.floor((list.length - 1) * n)]);
      console.log(`  ${route}: n=${list.length} p50=${q(0.5)}ms p95=${q(0.95)}ms`);
    }
  return ok;
}

let passed = true;
await fetch(`${base}/api/capture`, {
  method: 'PATCH',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ capturing: true }),
});
for (const users of levels) passed = (await level(users)) && passed;
process.exit(passed ? 0 : 1);
