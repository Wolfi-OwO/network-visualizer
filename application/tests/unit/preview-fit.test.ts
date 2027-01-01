/// <reference types="mocha" />
import { assert } from './common.ts';
import { labelRect, layoutPlan } from '../../client/src/pages/network/plan-layout.ts';
import { fitCamera, modelScales, project, type Solid } from '../../client/src/pages/network/preview-fit.ts';

const atLeast = (v: number, min: number) => assert.ok(v >= min, `${v} is below ${min}`);
const atMost = (v: number, max: number) => assert.ok(v <= max, `${v} is above ${max}`);
const below = (v: number, max: number) => assert.ok(v < max, `${v} is not below ${max}`);

const INSET = { left: 0.04, right: 0.1, top: 0.06, bottom: 0.06 };
const FOV = 32;
const networks: Record<string, { x: number; y: number }[]> = {
  'one device': [{ x: 0, y: 0 }],
  'four devices': [{ x: 0, y: 0 }, { x: 150, y: 150 }, { x: 300, y: 150 }, { x: 450, y: 150 }],
  'a tall chain': Array.from({ length: 8 }, (_, i) => ({ x: 0, y: i * 180 })),
  'a wide chain': Array.from({ length: 12 }, (_, i) => ({ x: i * 200, y: 0 })),
  '200 devices': Array.from({ length: 200 }, (_, i) => ({ x: (i % 20) * 150, y: Math.floor(i / 20) * 160 })),
  'devices on one spot': [{ x: 5, y: 5 }, { x: 5, y: 5 }],
  // Dense houses on the left, a few far-off devices on the right, like the sample network.
  'a lopsided neighbourhood': Array.from({ length: 100 }, (_, i) => i < 85 ? { x: (i % 12) * 190, y: Math.floor(i / 12) * 210 } : { x: 3000 + (i % 5) * 600, y: 400 + (i - 85) * 260 }),
};

describe('home card framing', () => {
  for (const [name, points] of Object.entries(networks)) {
    for (const aspect of [0.8, 1.33, 2, 3]) {
      it(`keeps ${name} inside the 3D view at aspect ${aspect} and uses the room`, () => {
        const at = points.map((p) => ({ x: p.x / 48, y: p.y / 48 }));
        const scale = modelScales(at);
        const solids: Solid[] = at.map((p, i) => ({ x: p.x, z: p.y, h: 1.4 * scale[i]!, r: 0.9 * scale[i]! }));
        const seen = project(solids, fitCamera(solids, aspect, FOV, INSET), aspect, FOV);
        const [x0, x1] = [Math.min(...seen.map((p) => p.x)), Math.max(...seen.map((p) => p.x))];
        const [y0, y1] = [Math.min(...seen.map((p) => p.y)), Math.max(...seen.map((p) => p.y))];
        const slack = 1e-3;
        atLeast(x0, -1 + INSET.left * 2 - slack);
        atMost(x1, 1 - INSET.right * 2 + slack);
        atLeast(y0, -1 + INSET.bottom * 2 - slack);
        atMost(y1, 1 - INSET.top * 2 + slack);
        // Small networks keep a minimum distance instead of filling the card.
        if (points.length > 4) atLeast(Math.max((x1 - x0) / 1.72, (y1 - y0) / 1.76), 0.97);
      });
    }

    for (const [w, h] of [[288, 216], [578, 430], [1300, 520]] as const) {
      it(`draws the plan of ${name} inside ${w}x${h} without names on top of each other`, () => {
        const plan = layoutPlan(points.map((p, i) => ({ id: `n${i}`, name: `device-${i}`, weight: i % 7, ...p })), w, h);
        assert.equal(plan.at.size, points.length);
        for (const p of plan.at.values()) {
          atLeast(p.x - plan.size / 2, 0);
          atMost(p.x + plan.size / 2, w);
          atLeast(p.y - plan.size / 2, 0);
          atMost(p.y + plan.size / 2, h);
        }
        const rects = plan.labels.map((l) => labelRect(l));
        rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => {
          assert.ok(!(a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0), 'two names overlap');
        }));
      });
    }
  }

  it('names the best connected device when there is room for only some', () => {
    const plan = layoutPlan(networks['200 devices']!.map((p, i) => ({ id: `n${i}`, name: 'a-long-host-name', weight: i === 105 ? 50 : 1, ...p })), 1300, 700);
    below(plan.labels.length, 200);
    assert.equal(plan.labels[0]?.id, 'n105');
  });

  it('draws nothing for an empty network', () => {
    assert.equal(layoutPlan([], 500, 300).at.size, 0);
    assert.deepEqual(modelScales([]), []);
  });
});
