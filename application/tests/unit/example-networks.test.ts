/// <reference types="mocha" />
import { assert } from './common.ts';
import { EXAMPLES, buildExample, type ExampleKey } from '../../src/db/example-networks.ts';
import { validateTopology } from '../../src/services/validation-service.ts';

describe('example networks', () => {
  for (const ex of EXAMPLES) {
    describe(ex.name, () => {
      const topo = buildExample(ex.key as ExampleKey);

      it('builds with unique ids and edges that point at real devices', () => {
        assert.ok(topo);
        const ids = topo!.nodes.map((n) => n.id);
        assert.equal(new Set(ids).size, ids.length, 'duplicate node ids');
        const edgeIds = topo!.edges.map((e) => e.id);
        assert.equal(new Set(edgeIds).size, edgeIds.length, 'duplicate edge ids');
        for (const e of topo!.edges) {
          assert.ok(ids.includes(e.source) && ids.includes(e.target), `dangling edge ${e.id}`);
        }
      });

      it('gives no device the same IP address twice', () => {
        const seen = new Map<string, string>();
        for (const n of topo!.nodes) {
          for (const i of n.config.interfaces ?? []) {
            if (!i.ipAddress) continue;
            assert.ok(!seen.has(i.ipAddress), `${i.ipAddress} on ${n.id} and ${seen.get(i.ipAddress)}`);
            seen.set(i.ipAddress, n.id);
          }
        }
      });

      it('passes the design validation without errors', () => {
        const report = validateTopology(topo!);
        const errors = report.findings.filter((f) => f.severity === 'error');
        assert.deepEqual(errors.map((f) => f.message), []);
      });
    });
  }

  it('the world holds all three networks', () => {
    const ids = buildExample('world')!.nodes.map((n) => n.id);
    for (const id of ['home-gw', 'co-fw', 'cafe-gw', 'isp-core', 'co-dmz']) assert.ok(ids.includes(id), id);
  });

  it('refuses an unknown key', () => {
    assert.equal(buildExample('nope' as ExampleKey), null);
  });
});
