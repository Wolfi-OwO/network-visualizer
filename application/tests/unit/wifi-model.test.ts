/// <reference types="mocha" />
import { assert } from './common.ts';
import { computeWifiLinks, rssiAt, signalBars } from '../../client/src/pages/network/wifi-model.ts';

type Cfg = Record<string, unknown>;
const n = (id: string, type: string, x: number, y: number, config: Cfg = {}) => ({ id, type, position: { x, y }, config });
const links = (nodes: ReturnType<typeof n>[], wired: string[] = []) => computeWifiLinks(nodes, new Set(wired));

describe('wifi coverage', () => {
  it('joins a laptop inside the radius to the access point and leaves one outside', () => {
    const l = links([n('ap', 'wifiap', 0, 0), n('near', 'laptop', 100, 0), n('far', 'phone', 900, 0)]);
    assert.deepEqual(l.map((x) => x.clientId), ['near']);
    assert.equal(l[0]?.apId, 'ap');
  });

  it('picks the access point with the stronger signal', () => {
    const l = links([n('a', 'wifiap', 0, 0), n('b', 'wifiap', 400, 0), n('l', 'laptop', 300, 0)]);
    assert.equal(l[0]?.apId, 'b');
  });

  it('does not use an access point that is switched off or has no power', () => {
    assert.equal(links([n('ap', 'wifiap', 0, 0, { powered: false }), n('l', 'laptop', 10, 0)]).length, 0);
    assert.equal(links([n('ap', 'wifiap', 0, 0, { gridOff: true }), n('l', 'laptop', 10, 0)]).length, 0);
  });

  it('keeps a device with a cable wired, and ignores wired-only device types', () => {
    const nodes = [n('ap', 'wifiap', 0, 0), n('l', 'laptop', 10, 0), n('pc', 'pc', 10, 10)];
    assert.equal(links(nodes, ['l']).length, 0);
    assert.equal(links(nodes).length, 1);
  });

  it('honours a custom radius', () => {
    assert.equal(links([n('ap', 'wifiap', 0, 0, { wifiRadius: 50 }), n('l', 'laptop', 100, 0)]).length, 0);
  });

  it('runs at the older generation when an old device meets a new access point', () => {
    const l = links([n('ap', 'wifiap', 0, 0, { wifiStandard: 'wifi7' }), n('old', 'printer', 20, 0), n('new', 'laptop', 20, 20, { wifiStandard: 'wifi7' })]);
    const old = l.find((x) => x.clientId === 'old');
    const fresh = l.find((x) => x.clientId === 'new');
    assert.equal(old?.standard, 'wifi4');
    assert.equal(fresh?.standard, 'wifi7');
    assert.ok((fresh?.mbps ?? 0) > (old?.mbps ?? 0) * 3);
  });

  it('gets slower and weaker towards the edge of the cell', () => {
    const l = links([n('ap', 'wifiap', 0, 0), n('close', 'laptop', 20, 0), n('edge', 'laptop', 250, 0)]);
    const close = l.find((x) => x.clientId === 'close');
    const edge = l.find((x) => x.clientId === 'edge');
    assert.ok((close?.rssi ?? -100) > (edge?.rssi ?? 0));
    assert.ok((close?.mbps ?? 0) > (edge?.mbps ?? 1));
    assert.ok(rssiAt(0, 260) > rssiAt(260, 260));
    assert.ok(signalBars(-50) > signalBars(-80));
  });

  it('extends the cell through a repeater at half the speed', () => {
    const nodes = [n('ap', 'wifiap', 0, 0), n('rep', 'wifi_repeater', 220, 0), n('far', 'laptop', 380, 0)];
    const l = links(nodes);
    const rep = l.find((x) => x.clientId === 'rep');
    const far = l.find((x) => x.clientId === 'far');
    assert.equal(rep?.apId, 'ap');
    assert.equal(far?.apId, 'rep');
    assert.equal(far?.hops, 2);
    assert.ok((far?.mbps ?? 0) <= (rep?.mbps ?? 0) / 2);
    // Without the repeater the laptop is out of reach.
    assert.equal(links([nodes[0] as ReturnType<typeof n>, nodes[2] as ReturnType<typeof n>]).length, 0);
  });

  it('serves clients from a repeater that has a cable, at the full speed of its generation', () => {
    const l = links([n('ap', 'wifiap', 0, 0), n('rep', 'wifi_repeater', 900, 0), n('c', 'laptop', 1000, 0)], ['rep']);
    assert.deepEqual(l.map((x) => [x.apId, x.clientId]), [['rep', 'c']]);
    assert.equal(l[0]?.hops, 1);
  });

  it('can chain a repeater off another repeater and leaves an unreachable one unlinked', () => {
    const l = links([n('ap', 'wifiap', 0, 0), n('r1', 'wifi_repeater', 200, 0), n('r2', 'wifi_repeater', 340, 0), n('lost', 'wifi_repeater', 2000, 0)]);
    assert.equal(l.find((x) => x.clientId === 'r2')?.apId, 'r1');
    assert.equal(l.find((x) => x.clientId === 'lost'), undefined);
  });
});

describe('mesh systems', () => {
  it('joins satellites to the router over a dedicated backhaul and passes most of the speed on', () => {
    const l = links([n('r', 'mesh_router', 0, 0), n('s1', 'mesh_satellite', 250, 0), n('lap', 'laptop', 330, 0)]);
    const back = l.find((x) => x.clientId === 's1');
    const lap = l.find((x) => x.clientId === 'lap');
    assert.ok(back?.backhaul);
    assert.equal(lap?.apId, 's1');
    // A repeater would halve it; the dedicated radio keeps it well above half the backhaul.
    assert.ok((lap?.mbps ?? 0) > (back?.mbps ?? 0) * 0.6);
  });

  it('serves a far client faster with a satellite near it than the router alone', () => {
    const alone = links([n('r', 'mesh_router', 0, 0), n('lap', 'laptop', 330, 0)]);
    const meshed = links([n('r', 'mesh_router', 0, 0), n('s', 'mesh_satellite', 280, 0), n('lap', 'laptop', 330, 0)]);
    assert.equal(alone.length, 0, 'out of range of the router alone');
    assert.equal(meshed.find((x) => x.clientId === 'lap')?.apId, 's');
  });

  it('chains satellites and lets only four join one system', () => {
    const sats = [1, 2, 3, 4, 5].map((i) => n(`s${i}`, 'mesh_satellite', i * 220, 0));
    const l = links([n('r', 'mesh_router', 0, 0), ...sats]);
    assert.equal(l.filter((x) => x.backhaul).length, 4);
    assert.equal(l.find((x) => x.clientId === 's5'), undefined);
  });

  it('runs a satellite with a cable at the full speed of its generation', () => {
    const l = links([n('s', 'mesh_satellite', 0, 0, { wifiStandard: 'wifi7' }), n('lap', 'laptop', 50, 0, { wifiStandard: 'wifi7' })], ['s']);
    assert.equal(l.find((x) => x.clientId === 'lap')?.mbps, 2880);
  });
});


describe('radios', () => {
  const nb = (id: string, type: string, x: number, bands?: 1 | 2 | 3 | 4) => ({
    ...n(id, type, x, 0),
    config: { ...n(id, type, x, 0).config, wifiBands: bands },
  });

  it('gives a quad band access point more speed than a solo band one', () => {
    const solo = links([nb('ap', 'wifiap', 0, 1), n('c', 'laptop', 100, 0)])[0]?.mbps ?? 0;
    const quad = links([nb('ap', 'wifiap', 0, 4), n('c', 'laptop', 100, 0)])[0]?.mbps ?? 0;
    assert.ok(quad > solo);
  });

  it('halves a satellite backhaul that has to share a client band, and keeps it with a tri band mesh', () => {
    const run = (bands?: 1 | 2 | 3 | 4) => {
      const l = links([nb('r', 'mesh_router', 0, bands), nb('s', 'mesh_satellite', 250, bands), n('lap', 'laptop', 330, 0)]);
      return l.find((x) => x.clientId === 'lap')?.mbps ?? 0;
    };
    assert.ok(run(3) > run(2));
  });
});
