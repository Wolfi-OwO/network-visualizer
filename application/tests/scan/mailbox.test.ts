import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { app, assert } from '../common.js';
import { boxId, unlock } from '../../client/src/lib/scan-tab.js';

const code = 'AbCdEfGhIjKlMnOpQrStUv';

describe('Scan back to its tab', () => {
  let base = '';
  let server: ReturnType<typeof app.listen>;
  before((done) => {
    server = app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/scans/`;
      done();
    });
  });
  after(() => {
    server.closeAllConnections();
    server.close();
  });
  const post = (id: string, body: unknown) =>
    fetch(base + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const soon = () => new Promise((resolve) => setTimeout(resolve, 100));

  it('hands a result to the waiting tab, once', async () => {
    const id = 'a'.repeat(32);
    const tab = fetch(base + id);
    await soon();
    assert.equal((await post(id, { data: 'abc' })).status, 200);
    assert.deepEqual(await (await tab).json(), { data: 'abc' });
    assert.equal((await post(id, { data: 'abc' })).status, 404);
  });

  it('refuses a result no tab waits for, also after the tab was closed', async () => {
    const id = 'b'.repeat(32);
    assert.equal((await post(id, { data: 'abc' })).status, 404);
    const closed = new AbortController();
    const tab = fetch(base + id, { signal: closed.signal }).catch(() => null);
    await soon();
    closed.abort();
    await tab;
    await soon();
    assert.equal((await post(id, { data: 'abc' })).status, 404);
  });

  it('refuses anything that is not an encrypted scan', async () => {
    assert.equal((await post('short', { data: 'abc' })).status, 400);
    assert.equal((await post('c'.repeat(32), { data: '<b>' })).status, 400);
    assert.equal((await post('c'.repeat(32), { data: 'a'.repeat(400_001) })).status, 413);
  });

  it('the page opens what the scanner locked', async () => {
    const script = fileURLToPath(new URL('../../client/public/netviz-scan.py', import.meta.url));
    const python = `import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("scan", sys.argv[1]); scan = importlib.util.module_from_spec(spec); spec.loader.exec_module(scan)
result = {"netvizScan": 1, "devices": [{"name": "Küche", "n": list(range(3000))}]}
print(json.dumps([*scan.sealed(result, sys.argv[2]), scan.url64(scan.packed(result))]))`;
    const out = execFileSync('python3', ['-B', '-c', python, script, code], { encoding: 'utf8' });
    const [id, data, packed] = JSON.parse(out) as string[];
    assert.equal(await boxId(code), id);
    // gzip writes the time into bytes 4 to 7, which may differ between the two calls.
    const bytes = Buffer.from(await unlock(code, data), 'base64url');
    const wanted = Buffer.from(packed, 'base64url');
    assert.deepEqual(bytes.subarray(8), wanted.subarray(8));
    await assert.rejects(unlock('x'.repeat(22), data));
  });
});
