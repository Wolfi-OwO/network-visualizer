import assert from 'node:assert/strict';
import { ADVENT_DOORS } from '../../src/services/advent-service.js';
import { buildNetwork } from '../../src/db/challenges.js';
import { checkNetwork } from '../../src/services/challenge-service.js';
import type { NetworkTopology } from '../../src/types/index.js';

type Door = (typeof ADVENT_DOORS)[number];
const load = (door: Door, faulty: boolean) => ({ id: 't', name: 't', createdAt: 0, updatedAt: 0, ...buildNetwork(door, faulty) }) as NetworkTopology;
const failed = (door: Door, t: NetworkTopology) => checkNetwork(door, t).goals.filter((g) => !g.passed).map((g) => `${g.text}: ${g.detail}`);

// CI runs this on the sample doors. Point ADVENT_DOORS_FILE at the real file to prove the real ones.
describe('advent doors', () => {
  it('there is one door for each of the 24 days, each with its own name and key', () => {
    assert.deepEqual(ADVENT_DOORS.map((d) => d.day), Array.from({ length: 24 }, (_, i) => i + 1));
    assert.equal(new Set(ADVENT_DOORS.map((d) => d.name)).size, 24);
    assert.equal(new Set(ADVENT_DOORS.map((d) => d.key)).size, 24);
  });

  for (const door of ADVENT_DOORS) {
    it(`door ${door.day}: healthy solves it, as shipped does not, and every fault counts on its own`, () => {
      assert.deepEqual(failed(door, load(door, false)), [], 'healthy network');
      assert.equal(checkNetwork(door, load(door, false)).sameWiring, true);
      const broken = checkNetwork(door, load(door, true));
      assert.equal(broken.solved, false);
      const symptom = door.goals.findIndex((g) => !g.blocked);
      assert.equal(broken.goals[symptom].passed, false, `symptom still works: ${broken.goals[symptom].text}`);
      door.faults!.forEach((fault, index) => {
        const healthy = load(door, false);
        fault(healthy as never);
        assert.equal(checkNetwork(door, healthy).solved, false, `fault ${index} alone breaks nothing`);
      });
    });
  }

  it('never draws two devices on top of each other', () => {
    for (const door of ADVENT_DOORS) {
      const { nodes } = buildNetwork(door);
      for (const a of nodes)
        for (const b of nodes)
          if (a.id < b.id && Math.abs(a.position.x - b.position.x) < 180 && Math.abs(a.position.y - b.position.y) < 90)
            assert.fail(`${door.key}: ${a.label} covers ${b.label}`);
    }
  });
});
