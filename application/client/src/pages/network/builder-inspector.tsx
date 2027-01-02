import { SquareTerminal, AppWindow } from 'lucide-react'
import type { ComponentProps } from 'react'
import '@xyflow/react/dist/style.css'
import type { NetworkNode as NetNode } from '../../types/index.ts'
import type { TraceResult } from '../../lib/api/index.ts'
import PropertiesPanel from './properties-panel.tsx'
import EdgePropertiesPanel from './edge-properties-panel.tsx'
import ResizablePanel from '../../components/core/resizable-panel.tsx'
import TracePanel from './trace-panel.tsx'
import { useAnalyzerState } from './use-ambient-settings.ts'
import PacketInspector from './packet-inspector.tsx'

// ── Main Page ────────────────────────────────────────────────────────────────

type InspectorProps = {
  analyzer: ReturnType<typeof useAnalyzerState>
  applyFreeze: (on: boolean) => void
  traceResult: TraceResult | null
  traceStep: number
  clearTrace: () => void
  selectedEdge: ComponentProps<typeof EdgePropertiesPanel>['edge'] | null
  selectedNode: ComponentProps<typeof PropertiesPanel>['node'] | null
  allNetNodes: NetNode[]
  nodeName: (nodeId: string) => string
  configureWanLink: (edgeId: string) => void
  handleEdgeDataChange: ComponentProps<typeof EdgePropertiesPanel>['onChange']
  handleDeleteEdge: ComponentProps<typeof EdgePropertiesPanel>['onDelete']
  handleNodeConfigChange: ComponentProps<typeof PropertiesPanel>['onChange']
  onOpenTerminal: (nodeId: string) => void
  onOpenDesktop: (nodeId: string) => void
  setSelectedEdgeId: (id: string | null) => void
  setSelectedNodeId: (id: string | null) => void
}

/** The resizable right column: packet analyzer, else trace, else the selected link, else the selected device. */
export function BuilderInspector({
  analyzer,
  applyFreeze,
  traceResult,
  traceStep,
  clearTrace,
  selectedEdge,
  selectedNode,
  onOpenTerminal,
  onOpenDesktop,
  allNetNodes,
  nodeName,
  configureWanLink,
  handleEdgeDataChange,
  handleDeleteEdge,
  handleNodeConfigChange,
  setSelectedEdgeId,
  setSelectedNodeId,
}: InspectorProps) {
  const {
    inspectorOpen,
    setInspectorOpen,
    frozen,
    frozenRef,
    capturedPackets,
    setCapturedPackets,
    selectedCaptureId,
    setSelectedCaptureId,
  } = analyzer
  return (
    <>
      {inspectorOpen && (
        <ResizablePanel
          onBackdropClick={() => {
            setInspectorOpen(false)
            if (frozenRef.current) applyFreeze(false)
          }}
        >
          <PacketInspector
            packets={capturedPackets}
            selectedId={selectedCaptureId}
            frozen={frozen}
            onSelect={setSelectedCaptureId}
            onClear={() => {
              setCapturedPackets([])
              setSelectedCaptureId(null)
            }}
            onToggleFreeze={() => applyFreeze(!frozen)}
            onClose={() => {
              setInspectorOpen(false)
              if (frozenRef.current) applyFreeze(false)
            }}
          />
        </ResizablePanel>
      )}
      {!inspectorOpen && traceResult && (
        <ResizablePanel onBackdropClick={clearTrace}>
          <TracePanel result={traceResult} activeStep={traceStep} onClose={clearTrace} />
        </ResizablePanel>
      )}
      {!traceResult && selectedEdge && (
        <ResizablePanel onBackdropClick={() => setSelectedEdgeId(null)}>
          <EdgePropertiesPanel
            edge={selectedEdge}
            sourceName={nodeName(selectedEdge.source)}
            targetName={nodeName(selectedEdge.target)}
            canConfigureWan={
              ['router', 'l3switch'].includes(
                allNetNodes.find((n) => n.id === selectedEdge.source)?.type ?? '',
              ) &&
              ['router', 'l3switch'].includes(
                allNetNodes.find((n) => n.id === selectedEdge.target)?.type ?? '',
              )
            }
            onConfigureWanLink={() => configureWanLink(selectedEdge.id)}
            onChange={handleEdgeDataChange}
            onDelete={handleDeleteEdge}
            onClose={() => setSelectedEdgeId(null)}
          />
        </ResizablePanel>
      )}
      {!traceResult && !selectedEdge && selectedNode && (
        <ResizablePanel onBackdropClick={() => setSelectedNodeId(null)}>
          {['pc', 'laptop'].includes(selectedNode.type) && (
            <button type="button" className="btn-ghost mx-3 mt-2 shrink-0 justify-center" onClick={() => onOpenDesktop(selectedNode.id)}>
              <AppWindow size={13} className="text-[var(--accent)]" /> {selectedNode.type === 'laptop' ? 'Open laptop' : 'Open computer'}
            </button>
          )}
          {selectedNode.config.interfaces?.some((i) => i.ipAddress || i.ipv6) && (
            <button type="button" className="btn-ghost mx-3 mt-2 shrink-0 justify-center" onClick={() => onOpenTerminal(selectedNode.id)}>
              <SquareTerminal size={13} className="text-[var(--accent)]" /> Command line
            </button>
          )}
          <PropertiesPanel
            node={selectedNode}
            onClose={() => setSelectedNodeId(null)}
            onChange={handleNodeConfigChange}
          />
        </ResizablePanel>
      )}
    </>
  )
}
