/// <reference types="mocha" />
import { assert } from './common.ts';
import { EXAMPLES, buildExample, type ExampleKey } from '../../src/db/example-networks.ts';
import { validateTopology } from '../../src/services/validation-service.ts';
import { computePower, needsPower } from '../../client/src/pages/network/power-model.ts';
import { computeWifiLinks } from '../../client/src/pages/network/wifi-model.ts';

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

  describe('the starting neighbourhood', () => {
    const topo = buildExample('start')!;
    const power = computePower(topo);

    it('holds the company, three homes, two providers and a power line', () => {
      const ids = topo.nodes.map((n) => n.id);
      for (const id of ['co-router', 'co-fw', 'co-lb', 'co-dmz', 'h1-router', 'h2-router', 'h3-router', 'isp-magenta', 'isp-a1', 'pub-video', 'pub-iot', 'pw-plant', 'pw-p1', 'pw-co-xfmr', 'pw-h1-xfmr', 'pw-h2-xfmr', 'pw-h3-xfmr']) {
        assert.ok(ids.includes(id), id);
      }
    });

    it('runs the power grid without an alarm', () => {
      assert.deepEqual(power.alarms.map((a) => a.text), []);
    });

    it('gives every device that needs mains power a live feed', () => {
      const dark = topo.nodes.filter((n) => needsPower(n.type) && power.nodes[n.id]?.state !== 'on').map((n) => `${n.id}:${power.nodes[n.id]?.state}`);
      assert.deepEqual(dark, []);
    });

    it('puts every wireless device inside the cell of an access point', () => {
      const wired = new Set<string>();
      for (const e of topo.edges) {
        if (e.config?.medium === 'power') continue;
        wired.add(e.source);
        wired.add(e.target);
      }
      const wifiNodes = topo.nodes.map((n) => ({ id: n.id, type: n.type, position: n.position, config: n.config }));
      const joined = new Set(computeWifiLinks(wifiNodes, wired).map((l) => l.clientId));
      const wireless = ['laptop', 'phone', 'printer', 'iot', 'mesh_satellite'];
      const lost = topo.nodes.filter((n) => wireless.includes(n.type) && !wired.has(n.id) && !joined.has(n.id)).map((n) => n.id);
      assert.deepEqual(lost, []);
    });

    it('lets only a broker receive MQTT', () => {
      const brokers = topo.nodes.filter((n) => (n.config.services ?? []).some((s) => s.port === 1883 || s.port === 8883)).map((n) => n.id);
      assert.deepEqual(brokers, ['pub-iot']);
    });

    it('cuts every home beyond a switched-off pylon, and the company falls back on its generator', () => {
      // The line runs from the substation past pylon 4, 3, 2 and 1, so turning off pylon 3 cuts homes 2 and 1,
      // while home 3 (tapped at pylon 4) keeps its power. The company loses the line too but runs on its generator.
      const cut = computePower({
        ...topo,
        nodes: topo.nodes.map((n) => (n.id === 'pw-p3' ? { ...n, config: { ...n.config, powered: false } } : n)),
      });
      assert.equal(cut.nodes['h3-router']?.state, 'on');
      for (const id of ['h2-router', 'h1-router']) assert.notEqual(cut.nodes[id]?.state, 'on', id);
      assert.notEqual(cut.nodes['pw-co-xfmr']?.state, 'on');
      assert.equal(cut.nodes['co-router']?.state, 'on');
    });
  });

  it('refuses an unknown key', () => {
    assert.equal(buildExample('nope' as ExampleKey), null);
  });
});
