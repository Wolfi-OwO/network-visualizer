import assert from 'node:assert/strict';
import { buildChallenge, CHALLENGES } from '../../src/db/challenges.js';
import { checkChallenge } from '../../src/services/challenge-service.js';
import type { NetworkTopology } from '../../src/types/index.js';

const load = (key: string, faulty = true) => ({ id: 't', name: 't', createdAt: 0, updatedAt: 0, ...buildChallenge(key, faulty)! }) as NetworkTopology;
const failed = (key: string, t: NetworkTopology) => checkChallenge(key, t)!.goals.filter((g) => !g.passed).map((g) => `${g.text}: ${g.detail}`);
const built = CHALLENGES.filter((c) => c.faults);

describe('tickets built from faults', () => {
  it('there are at least fifty tickets, with unique keys and names', () => {
    assert.ok(CHALLENGES.length >= 50, String(CHALLENGES.length));
    assert.equal(new Set(CHALLENGES.map((c) => c.key)).size, CHALLENGES.length);
    assert.equal(new Set(CHALLENGES.map((c) => c.name)).size, CHALLENGES.length);
    for (const c of built) assert.ok(c.faults!.length >= 2 && c.goals.length >= 2, c.key);
  });

  for (const challenge of built) {
    const { key } = challenge;
    it(`${key}: healthy solves it, as shipped does not, and every fault counts on its own`, () => {
      assert.deepEqual(failed(key, load(key, false)), [], 'healthy network');
      const broken = checkChallenge(key, load(key))!;
      assert.equal(broken.solved, false);
      // The card draws the first connection goal as the symptom, so that one has to fail.
      const symptom = challenge.goals.findIndex((g) => !g.blocked);
      if (symptom >= 0) assert.equal(broken.goals[symptom].passed, false, `symptom still works: ${broken.goals[symptom].text}`);
      challenge.faults!.forEach((fault, index) => {
        const healthy = load(key, false);
        fault(healthy as never);
        assert.equal(checkChallenge(key, healthy)!.solved, false, `fault ${index} alone breaks nothing`);
      });
    });
  }

  const drop = (key: string, change: (t: NetworkTopology) => void) => {
    const t = load(key);
    change(t);
    return checkChallenge(key, t)!.solved;
  };

  it('deleting every route or firewall rule is not a repair', () => {
    for (const { key } of built) {
      assert.equal(drop(key, (t) => t.nodes.forEach((n) => { if (n.config.staticRouting) n.config.routingTable = []; })), false, `${key}: empty tables`);
      assert.equal(drop(key, (t) => t.nodes.forEach((n) => { delete n.config.firewallRules; })), false, `${key}: no rules`);
    }
  });

  it('a hand-typed address or a removed flag does not replace DHCP or strict routing', () => {
    const t = load('no-addresses');
    for (const n of t.nodes) {
      delete n.config.dhcpClient;
      if (n.id === 'pc1') n.config.interfaces![0] = { ...n.config.interfaces![0], ipAddress: '10.4.1.50', subnetMask: '255.255.255.0' };
      if (n.id === 'lab1') n.config.interfaces![0] = { ...n.config.interfaces![0], ipAddress: '10.4.3.50', subnetMask: '255.255.255.0' };
    }
    assert.equal(checkChallenge('no-addresses', t)!.solved, false);
  });
});
