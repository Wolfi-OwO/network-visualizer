import type { TraceResult } from '../../lib/api/index.ts'
import type { NodeHighlight } from './custom-nodes.tsx'
import type { PacketEdgeState } from './packet-edge.tsx'

export function getEdgeState(edgeId: string, result: TraceResult, step: number): PacketEdgeState {
  const idx = result.edgePath.indexOf(edgeId)
  if (idx === -1) return 'dimmed'
  const edgeHopIndex = idx + 1
  if (edgeHopIndex > step) return 'path'

  const blockedHopStep = result.hops.findIndex(
    (h) =>
      h.action === 'firewall_deny' ||
      h.action === 'firewall_drop' ||
      h.action === 'ttl_exceeded' ||
      h.action === 'no_route' ||
      h.action === 'port_closed',
  )
  if (blockedHopStep !== -1 && edgeHopIndex === blockedHopStep) {
    return step >= edgeHopIndex ? 'blocked' : 'path'
  }
  if (edgeHopIndex === step) return 'active'
  return 'done'
}

export function getNodeHighlight(nodeId: string, result: TraceResult, step: number): NodeHighlight {
  if (!result.path.includes(nodeId)) return 'none'
  const nodeStepIndex = result.path.indexOf(nodeId)
  if (nodeStepIndex > step) return 'path'
  const hop = result.hops.find((h) => h.nodeId === nodeId)
  if (!hop) return 'none'
  if (['firewall_deny', 'firewall_drop', 'ttl_exceeded', 'no_route'].includes(hop.action)) {
    return step >= nodeStepIndex ? 'blocked' : 'path'
  }
  if (hop.action === 'delivered') return step >= nodeStepIndex ? 'delivered' : 'path'
  if (hop.step === step) return 'active'
  return 'path'
}
