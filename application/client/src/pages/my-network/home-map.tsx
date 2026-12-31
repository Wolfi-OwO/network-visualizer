import { useEffect, useMemo, useRef } from 'react'
import { Background, Controls, Handle, Position, ReactFlow, useNodesState, type ReactFlowInstance, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  AppWindow, Cctv, CircleHelp, Cpu, Gamepad2, HardDrive, Laptop, Lightbulb, Monitor, Network, Printer, RadioTower, Router,
  Server, Smartphone, Speaker, Tv, Wifi, type LucideIcon,
} from 'lucide-react'
import { KIND_NAMES, WIDTH, below, layout, type Device, type HomeNet, type Kind } from '../../lib/home-net.ts'

const BLUE = '#58a6ff'
export const LOOKS: Record<Kind, [LucideIcon, string]> = {
  router: [Router, BLUE],
  mesh_router: [Wifi, BLUE],
  mesh_satellite: [RadioTower, BLUE],
  switch: [Network, 'var(--green)'],
  l3switch: [Network, 'var(--accent)'],
  ap: [Wifi, BLUE],
  repeater: [RadioTower, BLUE],
  pc: [Monitor, 'var(--accent-2)'],
  laptop: [Laptop, 'var(--accent-2)'],
  phone: [Smartphone, 'var(--purple)'],
  tv: [Tv, 'var(--red)'],
  speaker: [Speaker, 'var(--orange)'],
  console: [Gamepad2, 'var(--purple)'],
  printer: [Printer, 'var(--orange)'],
  camera: [Cctv, 'var(--red)'],
  nas: [HardDrive, 'var(--yellow)'],
  server: [Server, 'var(--yellow)'],
  vm: [AppWindow, 'var(--yellow)'],
  hub: [Lightbulb, 'var(--yellow)'],
  iot: [Cpu, 'var(--accent)'],
  unknown: [CircleHelp, 'var(--text-muted)'],
}

export const LINKS = {
  wired: { label: 'Cable', stroke: 'var(--accent-2)', dash: undefined },
  wifi: { label: 'Wi-Fi', stroke: BLUE, dash: '7 5' },
  unknown: { label: 'Not known', stroke: 'var(--text-muted)', dash: '2 4' },
} as const

export const BACKHAUL_LABELS = {
  dedicated: { label: 'Backhaul: dedicated', stroke: 'var(--green)', dash: undefined },
  shared: { label: 'Backhaul: shared', stroke: 'var(--yellow)', dash: '4 2' },
} as const

type MapNode = Node<{ device: Device; self: boolean }>

function DeviceNode({ data, selected }: NodeProps<MapNode>) {
  const { device, self } = data
  const [Icon, color] = LOOKS[device.kind]
  return (
    <div
      className="flex items-center gap-2 rounded-[6px] border bg-[var(--bg-900)] px-2.5 py-2"
      style={{ width: WIDTH, borderColor: selected || self ? 'var(--accent)' : 'var(--border-strong)' }}
      title={[KIND_NAMES[device.kind], device.model, device.mac, device.band, device.backhaul].filter(Boolean).join(', ')}
    >
      <Handle type="target" position={Position.Left} className="!opacity-0" isConnectable={false} />
      <span className="grid size-8 shrink-0 place-items-center rounded-[5px]" style={{ color, background: `color-mix(in srgb, ${color} 16%, transparent)` }}>
        <Icon size={17} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">{device.name}</span>
        <span className="block truncate text-xs" style={{ color }}>
          {[KIND_NAMES[device.kind], device.model !== device.name && device.model].filter(Boolean).join(', ')}
        </span>
        <span className="block truncate font-mono text-xs text-[var(--text-muted)]">
          {self ? 'this computer' : (device.ip ?? '')}
          {(device.band || device.backhaul) && <span className="text-[var(--accent-2)]"> · {device.band ?? ''} {device.backhaul ?? ''}</span>}
          {device.guess && <span className="text-[var(--yellow)]"> ?</span>}
        </span>
      </span>
      <Handle type="source" position={Position.Bottom} className="!opacity-0" style={{ left: 18 }} isConnectable={false} />
    </div>
  )
}

/** Down from the parent, along the gap under it, down the gap left of the child, into the child. */
function TreeEdge({ sourceX, sourceY, targetX, targetY, style }: EdgeProps) {
  const bus = sourceY + 14
  const trunk = Math.max(sourceX, targetX - 16)
  // A plain path: the builder's global edge colour would override the cable and Wi-Fi colours on React Flow's own.
  return <path d={`M${sourceX} ${sourceY}V${bus}H${trunk}V${targetY}H${targetX}`} fill="none" style={style} />
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const nodeTypes = { device: DeviceNode }
const edgeTypes = { tree: TreeEdge }

interface Props {
  network: HomeNet
  selected: string | null
  onSelect: (id: string | null) => void
  onMove: (id: string, position: { x: number; y: number }) => void
  /** A device was dropped onto another one. */
  onHang: (id: string, parent: string) => void
  /** Whether the side panel is shown: the drawing is fitted again when the room for it changes. */
  wide: boolean
}

export default function HomeMap({ network, selected, onSelect, onMove, onHang, wide }: Props) {
  const drawn = useMemo<MapNode[]>(() => {
    const places = layout(network.devices)
    return network.devices.map((device) => ({
      id: device.id,
      type: 'device',
      position: device.position ?? places.get(device.id)!,
      selected: device.id === selected,
      data: { device, self: device.id === network.self },
    }))
  }, [network, selected])
  // React Flow keeps the measured sizes and the place during a drag; the drawing is only told where it ended.
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>(drawn)
  // Sizes already measured come along, so a redraw never leaves a device that cannot be picked up.
  useEffect(() => setNodes((before) => drawn.map((n) => ({ ...n, measured: before.find((b) => b.id === n.id)?.measured }))), [drawn, setNodes])
  // A device that moved elsewhere changes the whole drawing: show all of it again.
  const flow = useRef<ReactFlowInstance<MapNode> | null>(null)
  const structure = network.devices.map((d) => `${d.id}>${d.parent}`).join()
  useEffect(() => {
    const frame = requestAnimationFrame(() => void flow.current?.fitView({ maxZoom: 1.2, padding: 0.12, duration: still() ? 0 : 260 }))
    return () => cancelAnimationFrame(frame)
  }, [structure])
  // Wait until the panel has finished sliding, so the drawing is fitted to the room it really has.
  useEffect(() => {
    const timer = setTimeout(() => void flow.current?.fitView({ maxZoom: 1.2, padding: 0.12, duration: still() ? 0 : 260 }), 280)
    return () => clearTimeout(timer)
  }, [wide])
  const edges = useMemo<Edge[]>(
    () =>
      network.devices
        .filter((d) => d.parent)
        .map((d) => ({ id: d.id, type: 'tree', source: d.parent!, target: d.id, style: { stroke: LINKS[d.link].stroke, strokeWidth: 1.5, strokeDasharray: LINKS[d.link].dash } })),
    [network],
  )
  return (
    <>
      <ReactFlow
        className="home-map"
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onInit={(instance) => {
          flow.current = instance
        }}
        autoPanOnNodeDrag={false}
        onNodeDragStop={(_, moved) => {
          const excluded = below(network.devices, moved.id)
          // The nearest device under the drop; a rough aim is enough.
          const gap = (n: MapNode) => Math.hypot(n.position.x - moved.position.x, n.position.y - moved.position.y)
          const onto = nodes
            .filter((n) => !excluded.has(n.id) && Math.abs(n.position.x - moved.position.x) < WIDTH * 0.75 && Math.abs(n.position.y - moved.position.y) < 48)
            .sort((a, b) => gap(a) - gap(b))[0]
          if (onto) onHang(moved.id, onto.id)
          else onMove(moved.id, moved.position)
        }}
        onNodeClick={(_, n) => onSelect(n.id)}
        onPaneClick={() => onSelect(null)}
        colorMode="dark"
        fitView
        fitViewOptions={{ maxZoom: 1.2, padding: 0.12 }}
        minZoom={0.1}
        nodesConnectable={false}
        deleteKeyCode={null}
      >
        <Background gap={24} />
        <Controls showInteractive={false} />
      </ReactFlow>
      <ul className="pointer-events-none absolute bottom-3 left-14 flex gap-3 rounded-[5px] bg-[var(--bg-900)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)]">
        {Object.values(LINKS).map((l) => (
          <li key={l.label} className="flex items-center gap-1.5">
            <svg width="22" height="4" aria-hidden="true">
              <line x1="0" y1="2" x2="22" y2="2" stroke={l.stroke} strokeWidth="2" strokeDasharray={l.dash} />
            </svg>
            {l.label}
          </li>
        ))}
        {Object.values(BACKHAUL_LABELS).map((l) => (
          <li key={l.label} className="flex items-center gap-1.5">
            <svg width="22" height="4" aria-hidden="true">
              <line x1="0" y1="2" x2="22" y2="2" stroke={l.stroke} strokeWidth="2" strokeDasharray={l.dash} />
            </svg>
            {l.label}
          </li>
        ))}
        <li>
          <span className="text-[var(--yellow)]">?</span> guessed
        </li>
      </ul>
    </>
  )
}
