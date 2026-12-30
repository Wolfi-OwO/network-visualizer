// Checks a repaired network against a challenge's goals.

import type { NetworkNode, NetworkTopology } from '../types/index.js';
import { CHALLENGES, buildChallenge, type Challenge, type Goal } from '../db/challenges.js';
import { tracePacket } from './packet-sender-service.js';
import { attempt } from './shell-service.js';

export interface GoalResult {
  text: string;
  passed: boolean;
  /** What happened instead, when the goal is not met. */
  detail?: string;
}

const summary = ({ key, name, level, story, goals }: Challenge) => ({ key, name, level, story, goals: goals.map((g) => g.text) });

/** What the diagram on the card needs. It shows the symptom the goals already state, never where the fault is. */
function shape({ key, goals }: Challenge) {
  const failing = goals.find((g) => !g.blocked)!;
  const { nodes, edges } = buildChallenge(key)!;
  return {
    nodes: nodes.map((n) => ({ id: n.id, type: n.type, label: n.label, x: n.position.x, y: n.position.y })),
    failing: [failing.from, failing.to],
    edges: edges.map((e) => [e.source, e.target]),
  };
}

export const listChallenges = () => CHALLENGES.map((c) => ({ ...summary(c), shape: shape(c) }));

export function getChallenge(key: string) {
  const challenge = CHALLENGES.find((c) => c.key === key);
  const network = buildChallenge(key);
  return challenge && network ? { ...summary(challenge), ...network } : null;
}

function checkGoal(topology: NetworkTopology, goal: Goal, unpowered: string[]): GoalResult {
  const find = (id: string): NetworkNode | undefined => topology.nodes.find((n) => n.id === id);
  const from = find(goal.from);
  const to = find(goal.to);
  if (!from || !to) return { text: goal.text, passed: false, detail: 'A device this goal needs was removed.' };

  let reached: boolean;
  let detail: string | undefined;
  if (goal.port) {
    const trace = tracePacket(topology, { srcNodeId: from.id, dstNodeId: to.id, protocol: 'tcp', dstPort: goal.port, family: goal.family, unpoweredNodeIds: unpowered });
    // A port nobody listens on is not a connection, even though the packet arrived.
    const listening = to.config.services?.some((s) => s.enabled && s.port === goal.port);
    reached = trace.success && !!listening;
    detail = listening ? trace.hops.at(-1)?.detail : `${to.label} is not listening on TCP ${goal.port}.`;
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
function sameWiring(key: string, topology: NetworkTopology): boolean {
  const original = buildChallenge(key)!;
  const shape = (t: Pick<NetworkTopology, 'nodes' | 'edges'>) =>
    [...t.nodes.map((n) => `${n.id}:${n.type}`), ...t.edges.map((e) => [e.source, e.target].sort().join('>'))].sort().join('|');
  return shape(topology) === shape(original);
}

export function checkChallenge(key: string, topology: NetworkTopology, unpowered: string[] = []) {
  const challenge = CHALLENGES.find((c) => c.key === key);
  if (!challenge) return null;
  const goals = challenge.goals.map((g) => checkGoal(topology, g, unpowered));
  return { solved: goals.every((g) => g.passed), goals, sameWiring: sameWiring(key, topology) };
}
