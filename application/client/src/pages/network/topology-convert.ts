import type { Node, Edge } from '@xyflow/react'
import type { NetworkNode as NetNode, NetworkEdge as NetEdge } from '../../types/index.ts'
import type { NetworkNodeData } from './custom-nodes.tsx'
import type { PacketEdgeData } from './packet-edge.tsx'

export function toFlowNode(n: NetNode): Node<NetworkNodeData> {
  return {
    id: n.id,
    type: n.type,
    position: n.position,
    data: { type: n.type, label: n.label, config: n.config, highlight: 'none' },
  }
}

export function toFlowEdge(e: NetEdge): Edge<PacketEdgeData> {
  const lat = e.config?.latency ? parseFloat(e.config.latency) : undefined
  return {
    id: e.id,
    source: e.source,
    target: e.target,
    type: 'packet',
    data: {
      packetState: 'idle',
      edgeLabel: e.label,
      bandwidth: e.config?.bandwidth,
      latencyMs: Number.isFinite(lat) ? lat : undefined,
      linkStatus: e.config?.status,
      medium: e.config?.medium,
      lengthM: e.config?.lengthM,
      cable: e.config?.cable,
    },
  }
}

// Wi-Fi links are derived from the device positions and are rebuilt on every change, so a stored copy is dropped on
// load. Kept, it came back as a fixed cable: the radio model then saw its devices as wired and never linked them.
export const isDerivedWifi = (e: NetEdge): boolean =>
  e.config?.medium === 'wireless' || e.id.startsWith('wifi-')

export const toFlowEdges = (edges: NetEdge[] | undefined): Edge<PacketEdgeData>[] =>
  (edges ?? []).filter((e) => !isDerivedWifi(e)).map(toFlowEdge)

// Parse a bandwidth string ("1 Gbps", "100 Mbps", "64 Kbps") to Mbps.
export function bwToMbps(s?: string): number {
  if (!s) return 100
  const n = parseFloat(s)
  if (!Number.isFinite(n) || n <= 0) return 100
  if (/g/i.test(s)) return n * 1000
  if (/k/i.test(s)) return n / 1000
  return n
}

// Relative per-hop animation duration: a hop takes longer on a high-latency /
// low-bandwidth link than on a fast one (propagation ∝ latency, serialization ∝
// 1/bandwidth), referenced to a 100 Mbps / 1 ms link and bounded so it stays
// watchable. `baseMs` is the Fast/Normal/Slow speed setting.
export function hopDuration(baseMs: number, latencyMs?: number, bandwidth?: string): number {
  const refLat = 1,
    refBw = 100
  const lat = latencyMs && latencyMs > 0 ? latencyMs : refLat
  const bw = bwToMbps(bandwidth)
  const mult = Math.sqrt(lat / refLat) * Math.sqrt(refBw / bw)
  return Math.round(Math.min(baseMs * 3, Math.max(baseMs * 0.35, baseMs * mult)))
}

// Map a ReactFlow edge back to a persistable NetworkEdge
export function toNetEdge(e: Edge<PacketEdgeData>): NetEdge {
  const d = e.data ?? {}
  return {
    id: e.id,
    source: e.source,
    target: e.target,
    label: d.edgeLabel,
    config: {
      bandwidth: d.bandwidth,
      latency: d.latencyMs != null ? String(d.latencyMs) : undefined,
      status: d.linkStatus,
      medium: d.medium,
      lengthM: d.lengthM,
      cable: d.cable,
    },
  }
}
