// Checks a repaired network against a challenge's goals.

import type { NetworkNode, NetworkTopology } from '../types/index.js';
import { CHALLENGES, buildNetwork, type Challenge, type Goal } from '../db/challenges.js';
import { openDoor } from './advent-service.js';
import { tracePacket } from './packet-sender-service.js';
import { addressesOf, dnsLookup, withLeases } from './host-net.js';
import { attempt, returnPath } from './shell-service.js';

export interface GoalResult {
  text: string;
  passed: boolean;
  /** What happened instead, when the goal is not met. */
  detail?: string;
}

const summary = ({ key, name, level, area, story, goals }: Challenge) => ({ key, name, level, area, story, goals: goals.map((g) => g.text) });

/** What the diagram on the card needs. It shows the symptom the goals already state, never where the fault is. */
function shape(challenge: Challenge) {
  const failing = challenge.goals.find((g) => !g.blocked)!;
  const { nodes, edges } = buildNetwork(challenge);
  return {
    nodes: nodes.map((n) => ({ id: n.id, type: n.type, label: n.label, x: n.position.x, y: n.position.y })),
    failing: [failing.from, failing.to],
    edges: edges.map((e) => [e.source, e.target]),
  };
}

export const cardOf = (challenge: Challenge) => ({ ...summary(challenge), shape: shape(challenge) });

// Advent doors are looked up separately: they never appear in the ticket list, and a locked one is not found.
const find = (key: string) => CHALLENGES.find((c) => c.key === key) ?? openDoor(key);

let listed: ReturnType<typeof cardOf>[] | undefined;
// Built once: every request would otherwise rebuild all the networks.
export const listChallenges = () => (listed ??= CHALLENGES.map(cardOf));

export function getChallenge(key: string) {
  const challenge = find(key);
  return challenge ? { ...summary(challenge), ...buildNetwork(challenge) } : null;
}

function checkGoal(topology: NetworkTopology, goal: Goal, unpowered: string[]): GoalResult {
  const find = (id: string): NetworkNode | undefined => topology.nodes.find((n) => n.id === id);
  const from = find(goal.from);
  const to = find(goal.to);
  if (!from || !to) return { text: goal.text, passed: false, detail: 'A device this goal needs was removed.' };

  const unleased = [from, to].find((n) => n.config.dhcpClient && !n.config.interfaces?.[0]?.ipAddress);
  if (unleased && !goal.blocked) return { text: goal.text, passed: false, detail: `${unleased.label} got no address from DHCP.` };

  let reached: boolean;
  let detail: string | undefined;
  if (goal.name) {
    const family = goal.family ?? 4;
    const answer = dnsLookup(topology, goal.name, family);
    if (!answer) return { text: goal.text, passed: false, detail: `No running DNS server has a record for ${goal.name}.` };
    if (!attempt(topology, from, answer.server, family, unpowered).ok) {
      return { text: goal.text, passed: false, detail: `${from.label} cannot reach the DNS server ${answer.server.label}.` };
    }
    if (!addressesOf(topology, to, family).includes(answer.ip)) {
      return { text: goal.text, passed: false, detail: `${goal.name} resolves to ${answer.ip}, which is not ${to.label}.` };
    }
  }
  if (goal.port) {
    const trace = tracePacket(topology, { srcNodeId: from.id, dstNodeId: to.id, protocol: 'tcp', dstPort: goal.port, family: goal.family, unpoweredNodeIds: unpowered });
    // A port nobody listens on is not a connection, even though the packet arrived.
    const listening = to.config.services?.some((s) => s.enabled && s.port === goal.port);
    reached = trace.success && !!listening;
    detail = listening ? trace.hops.at(-1)?.detail : `${to.label} is not listening on TCP ${goal.port}.`;
    // A connection needs the answer to get home. A blocked goal is already lost once the packet arrives.
    if (reached && !goal.blocked) {
      const answer = returnPath(topology, from, to, goal.family ?? 4, unpowered, trace);
      reached = answer.ok;
      if (!answer.ok) detail = answer.back?.hops.at(-1)?.detail;
    }
  } else {
    const tried = attempt(topology, from, to, goal.family ?? 4, unpowered);
    reached = tried.ok;
    detail = (tried.forward.success ? tried.back : tried.forward)?.hops.at(-1)?.detail;
  }
  if (goal.blocked) {
    return reached ? { text: goal.text, passed: false, detail: 'This connection gets through, and it must not.' } : { text: goal.text, passed: true };
  }
  return reached ? { text: goal.text, passed: true } : { text: goal.text, passed: false, detail };
}

/**
 * Every ticket is a settings fault. A repair that swaps devices or cables (two PCs wired straight together pass most
 * goals) may count as solved, but not for the leaderboard.
 */
function sameWiring(challenge: Challenge, topology: NetworkTopology): boolean {
  const original = buildNetwork(challenge);
  const shape = (t: Pick<NetworkTopology, 'nodes' | 'edges'>) =>
    [...t.nodes.map((n) => `${n.id}:${n.type}`), ...t.edges.map((e) => [e.source, e.target].sort().join('>'))].sort().join('|');
  return shape(topology) === shape(original);
}

export function checkChallenge(key: string, topology: NetworkTopology, unpowered: string[] = []) {
  const challenge = find(key);
  return challenge ? checkNetwork(challenge, topology, unpowered) : null;
}

export function checkNetwork(challenge: Challenge, topology: NetworkTopology, unpowered: string[] = []) {
  // Which hosts use DHCP and which routers forward strictly is part of the ticket, not of the answer.
  const original = new Map(buildNetwork(challenge).nodes.map((n) => [n.id, n.config]));
  const pinned = withLeases({
    ...topology,
    nodes: topology.nodes.map((n) => ({ ...n, config: { ...n.config, dhcpClient: original.get(n.id)?.dhcpClient, staticRouting: original.get(n.id)?.staticRouting } })),
  });
  const goals = challenge.goals.map((g) => checkGoal(pinned, g, unpowered));
  return { solved: goals.every((g) => g.passed), goals, sameWiring: sameWiring(challenge, topology) };
}
