/// <reference types="mocha" />
import { assert } from './common.ts';
import {
  computePower,
  offNodeIds,
  withPowerApplied,
} from '../../client/src/pages/network/power-model.ts';

type Cfg = Record<string, unknown>;
const n = (id: string, type: string, config: Cfg = {}) => ({ id, type, label: id, config });
const e = (a: string, b: string, config: Cfg = {}) => ({
  id: `${a}-${b}`,
  source: a,
  target: b,
  config,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (nodes: any[], edges: any[]) => computePower({ nodes, edges });

describe('power model', () => {
  it('powers a device through a grid feed, a transformer and a PDU, and adds up the draw', () => {
    const r = run(
      [
        n('grid', 'power_grid'),
        n('t', 'transformer', { power: { from: 'hv', to: 'lv' } }),
        n('pdu', 'pdu'),
        n('pc', 'pc'),
        n('sw', 'switch'),
      ],
      [e('grid', 't'), e('t', 'pdu'), e('pdu', 'pc'), e('pdu', 'sw')],
    );
    assert.equal(r.nodes.pc?.state, 'on');
    assert.equal(r.nodes.sw?.state, 'on');
    assert.equal(r.consumptionW, 180 + 45);
    assert.ok(r.generationW >= r.consumptionW);
    assert.equal(r.alarms.length, 0);
  });

  it('leaves a device with no power line off, and one switched off by hand draws nothing', () => {
    const r = run(
      [
        n('grid', 'power_grid', { power: { from: 'lv' } }),
        n('pdu', 'pdu'),
        n('a', 'pc', { powered: false }),
        n('b', 'pc'),
      ],
      [e('grid', 'pdu'), e('pdu', 'a')],
    );
    assert.equal(r.nodes.a?.state, 'off');
    assert.equal(r.nodes.b?.state, 'no_feed');
    assert.equal(r.consumptionW, 0);
  });

  it('keeps a laptop and a phone running on their battery without a power line', () => {
    const nodes = [n('l', 'laptop'), n('p', 'phone')];
    assert.deepEqual(offNodeIds(run(nodes, []), nodes), []);
  });

  it('does not ask a router in the ISP cloud for a power line', () => {
    const r = run([n('isp', 'isp'), n('www', 'www')], []);
    assert.deepEqual(offNodeIds(r, [n('isp', 'isp'), n('www', 'www')]), []);
  });

  it('trips a PDU whose demand is above its rating and cuts what is behind it', () => {
    const servers = Array.from({ length: 8 }, (_, i) => n(`s${i}`, 'server')); // 8 x 350 W = 2800 W
    const r = run(
      [n('grid', 'power_grid', { power: { from: 'lv' } }), n('pdu', 'pdu'), ...servers],
      [e('grid', 'pdu'), ...servers.map((s) => e('pdu', s.id))],
    );
    assert.equal(r.nodes.pdu?.state, 'tripped');
    assert.equal(r.nodes.s0?.state, 'no_feed');
    assert.ok(r.alarms.some((a) => a.nodeId === 'pdu' && a.severity === 'error'));
  });

  it('shuts down an overloaded generator and moves its load to the next source, which may overload too', () => {
    const nodes = [
      n('gen1', 'generator', { power: { capacityW: 300 } }),
      n('gen2', 'generator', { power: { capacityW: 1000 } }),
      n('bus', 'breaker', { power: { ratingW: 5000 } }),
      n('pc1', 'pc'),
      n('pc2', 'pc'),
    ];
    const edges = [e('gen1', 'bus'), e('gen2', 'bus'), e('bus', 'pc1'), e('bus', 'pc2')];
    const r = run(nodes, edges);
    // Both PCs (360 W) are above gen1's 300 W, so gen1 shuts down and gen2 takes them.
    assert.equal(r.nodes.gen1?.state, 'overload');
    assert.equal(r.nodes.gen2?.state, 'on');
    assert.equal(r.nodes.pc1?.state, 'on');
  });

  it('feeds a UPS output from the battery when the grid is out, and reports the runtime', () => {
    const r = run(
      [
        n('grid', 'power_grid', { powered: false, power: { from: 'lv' } }),
        n('ups', 'ups', { power: { batteryWh: 600, chargePercent: 100 } }),
        n('sw', 'switch'),
      ],
      [e('grid', 'ups'), e('ups', 'sw')],
    );
    assert.equal(r.nodes.ups?.state, 'battery');
    assert.equal(r.nodes.sw?.state, 'on');
    assert.ok(Math.abs((r.nodes.ups?.runtimeMin ?? 0) - (600 / 45) * 60) <= 3); // the line loss trims it slightly
    assert.equal(r.nodes.grid?.state, 'standby');
  });

  it('does not power a device from a UPS with an empty battery', () => {
    const r = run(
      [
        n('grid', 'power_grid', { powered: false, power: { from: 'lv' } }),
        n('ups', 'ups', { power: { chargePercent: 0 } }),
        n('sw', 'switch'),
      ],
      [e('grid', 'ups'), e('ups', 'sw')],
    );
    assert.equal(r.nodes.sw?.state, 'no_feed');
  });

  it('does not power a device that sits on a high-voltage line', () => {
    const r = run([n('grid', 'power_grid'), n('pc', 'pc')], [e('grid', 'pc')]);
    assert.equal(r.nodes.pc?.state, 'wrong_voltage');
  });

  it('blocks a transformer that is fed the wrong voltage', () => {
    const r = run(
      [
        n('grid', 'power_grid'),
        n('t', 'transformer', { power: { from: 'mv', to: 'lv' } }),
        n('pc', 'pc'),
      ],
      [e('grid', 't'), e('t', 'pc')],
    );
    assert.equal(r.nodes.t?.state, 'wrong_voltage');
    assert.equal(r.nodes.pc?.state, 'no_feed');
  });

  it('loses more over a long low-voltage line than over a long high-voltage line', () => {
    const lv = run([n('g', 'generator'), n('pc', 'pc')], [e('g', 'pc', { lengthM: 5000 })]);
    const hv = run(
      [
        n('g', 'power_grid'),
        n('t', 'transformer', { power: { from: 'hv', to: 'lv' } }),
        n('pc', 'pc'),
      ],
      [e('g', 't', { lengthM: 5000 }), e('t', 'pc')],
    );
    assert.ok(lv.lossW > hv.lossW);
  });

  it('stamps powered:false on devices without power and leaves the rest alone', () => {
    const nodes = [n('grid', 'power_grid', { power: { from: 'lv' } }), n('a', 'pc'), n('b', 'pc')];
    const topology = { nodes, edges: [e('grid', 'a')] };
    const out = withPowerApplied(topology, computePower(topology));
    assert.equal(out.nodes.find((x) => x.id === 'a')?.config.powered, undefined);
    assert.equal(out.nodes.find((x) => x.id === 'b')?.config.powered, false);
  });
});

describe('auto-built power plant', () => {
  it('powers every device of a network without any alarm', async () => {
    const { buildPowerPlant } = await import('../../client/src/pages/network/power-model.ts');
    const devices = [
      { ...n('router', 'router'), position: { x: 0, y: 0 } },
      { ...n('sw', 'switch'), position: { x: 200, y: 0 } },
      ...Array.from({ length: 9 }, (_, i) => ({ ...n(`srv${i}`, 'server'), position: { x: 400 + i * 100, y: 200 } })),
      { ...n('lap', 'laptop'), position: { x: 0, y: 300 } },
      { ...n('isp', 'isp'), position: { x: 600, y: 0 } },
    ];
    const plant = buildPowerPlant(devices);
    const topology = { nodes: [...devices, ...plant.nodes], edges: plant.edges };
    const report = computePower(topology as never);
    assert.deepEqual(report.alarms, []);
    for (const d of devices.filter((x) => x.type !== 'isp' && x.type !== 'laptop')) {
      assert.equal(report.nodes[d.id]?.state, 'on', d.id);
    }
    assert.ok(plant.nodes.filter((x) => x.type === 'pdu').length >= 2);
    assert.ok(plant.nodes.every((x) => x.position.y < 0));
  });
});
