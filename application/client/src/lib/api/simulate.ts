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

export interface ShellResult {
  steps: { lines: string[]; flight?: ShellFlight }[]
  why?: string
  learned: (Neighbor & { nodeId: string })[]
  frames: number[][]
}

export interface ChallengeInfo {
  key: string
  name: string
  level: 'Easy' | 'Medium' | 'Hard'
  story: string
  goals: string[]
}

export interface CheckResult {
  solved: boolean
  goals: { text: string; passed: boolean; detail?: string }[]
}

export const simulate = {
  trace: (
    body: NetworkPayload & { srcNodeId: string; dstNodeId: string; protocol: 'tcp' | 'udp' | 'icmp'; dstPort?: number; ttl?: number },
  ) => api.post<TraceResult>('/simulate/traces', body),
  command: (body: NetworkPayload & { nodeId: string; line: string; neighbors: Neighbor[] }) =>
    api.post<ShellResult>('/simulate/commands', body),
  challenges: () => api.get<{ items: ChallengeInfo[] }>('/challenges'),
  challenge: (key: string) =>
    api.get<ChallengeInfo & NetworkPayload>(`/challenges/${encodeURIComponent(key)}`),
  check: (key: string, body: NetworkPayload) =>
    api.post<CheckResult>(`/challenges/${encodeURIComponent(key)}/checks`, body),
}
