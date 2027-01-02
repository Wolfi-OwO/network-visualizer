import { api } from './client.ts'
import type { NetworkEdge, NetworkNode } from '../../types/index.ts'
import type { TraceResult } from './traces.ts'

export interface NetworkPayload {
  nodes: NetworkNode[]
  edges: NetworkEdge[]
  unpoweredNodeIds?: string[]
}

export interface Neighbor {
  family: 4 | 6
  ip: string
  mac: string
}

export interface ShellFlight {
  kind: 'arp' | 'echo' | 'reply' | 'error'
  path: string[]
  edgePath: string[]
  ok: boolean
  label: string
}

export interface PageResult {
  url: string
  ip?: string
  page?: { title: string; body: string; server: string }
  problem?: { kind: 'address' | 'dns' | 'network' | 'blocked' | 'refused'; detail: string }
  flights: ShellFlight[]
}

export interface ShellResult {
  steps: { lines: string[]; flight?: ShellFlight }[]
  why?: string
  learned: (Neighbor & { nodeId: string })[]
  frames: number[][]
}

export interface ChallengeInfo {
  key: string
  name: string
  level: 'Easy' | 'Medium' | 'Hard' | 'Expert'
  area?: 'sites' | 'edge' | 'services' | 'floors'
  story: string
  goals: string[]
  shape?: {
    nodes: { id: string; type: string; label: string; x: number; y: number }[]
    edges: [string, string][]
    failing: [string, string]
  }
}

export interface Entry {
  id: string
  name: string
  ms: number
  you: boolean
}

export interface Board {
  tickets: { key: string; entries: Entry[] }[]
  overall: (Entry & { solved: number })[]
  me: { name: string | null; solved: { key: string; ms: number }[] }
}

export type AdventDoor =
  | { day: number; open: false }
  | (ChallengeInfo & { day: number; open: true; solvedMs: number | null; entries: Entry[] })

export interface Calendar {
  today: number
  doors: AdventDoor[]
}

export interface RunResult {
  ms: number
  first: boolean
  name: string | null
  rank: number
}

export interface CheckResult {
  solved: boolean
  sameWiring: boolean
  run?: RunResult
  goals: { text: string; passed: boolean; detail?: string }[]
}

export const simulate = {
  trace: (
    body: NetworkPayload & { srcNodeId: string; dstNodeId: string; protocol: 'tcp' | 'udp' | 'icmp'; dstPort?: number; ttl?: number },
  ) => api.post<TraceResult>('/simulate/traces', body),
  command: (body: NetworkPayload & { nodeId: string; line: string; neighbors: Neighbor[] }) =>
    api.post<ShellResult>('/simulate/commands', body),
  page: (body: NetworkPayload & { nodeId: string; address: string }) => api.post<PageResult>('/simulate/pages', body),
  challenges: () => api.get<{ items: ChallengeInfo[] }>('/challenges'),
  // A POST because it starts the clock.
  openChallenge: (key: string) =>
    api.post<ChallengeInfo & NetworkPayload & { run: { elapsedMs: number; ms: number | null } }>(
      `/challenges/${encodeURIComponent(key)}/runs`,
    ),
  // Silent: a 404 here only means it is not December.
  advent: () => api.get<Calendar>('/advent', { silent: true }),
  board: () => api.get<Board>('/leaderboard'),
  setName: (name: string) => api.put<{ name: string }>('/leaderboard/name', { name }),
  removeName: () => api.delete('/leaderboard/name'),
  removeEntry: (id: string) => api.delete(`/leaderboard/entries/${encodeURIComponent(id)}`),
  check: (key: string, body: NetworkPayload) =>
    api.post<CheckResult>(`/challenges/${encodeURIComponent(key)}/checks`, body),
}
