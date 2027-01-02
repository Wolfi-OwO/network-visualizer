import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/auth-context.tsx'
import { type SaveState } from './save-button.tsx'
import {
  lazy,
  Suspense,
  useReducer,
  useMemo,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
  type Connection,
  type ReactFlowInstance,
  type OnConnectStartParams,
  BackgroundVariant,
  ConnectionMode,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { PanelLeft, Loader2 } from 'lucide-react'
import type {
  NetworkTopology,
  NetworkNode as NetNode,
  NetworkEdge as NetEdge,
  NodeType,
  NetworkNodeConfig,
  NetworkInterface,
  RoutingTableEntry,
} from '../../types/index.ts'
import type { ExampleInfo, TraceResult } from '../../lib/api/index.ts'
import ExamplesDialog from './examples-dialog.tsx'
import ChallengesDialog from './challenges-dialog.tsx'
import ShareDialog from './share-dialog.tsx'
import SandboxBar from './sandbox-bar.tsx'
import TerminalPanel, { type Session } from './terminal-panel.tsx'
import LaptopDesktop from './laptop-desktop.tsx'
import { readHandoff } from '../../lib/my-network.ts'
import { useSandbox, type Sandbox } from './use-sandbox.ts'
import { markSolved } from './solved-challenges.ts'
import { simulate, type CheckResult, type ShellFlight } from '../../lib/api/simulate.ts'
import { checkShared, isShareHash, readShare, STORED_PREFIX } from '../../lib/share.ts'
import { shares } from '../../lib/api/shares.ts'
import { network as networkApi } from '../../lib/api/index.ts'
import { nodeTypes, type NetworkNodeData, type NodeHighlight } from './custom-nodes.tsx'
import { DEVICE_META, isDhcpClient, meta } from './device-catalog.tsx'
import { edgeTypes, type PacketEdgeData, type PacketEdgeState } from './packet-edge.tsx'
import { PacketFlightLayer, type Flight } from './packet-flight-layer.tsx'
import NodePalette from './node-palette.tsx'
import PacketSender from './packet-sender.tsx'
import Tutorial, { TUTORIAL_SEEN_KEY } from './tutorial.tsx'
import GuidedBuild from './guided-build.tsx'
import ValidationPanel from './validation-panel.tsx'
import DeviceStatePanel from './device-state-panel.tsx'
import VersionsPanel from './versions-panel.tsx'
import { dhcpServersReachable } from './dhcp-domain.ts'
import {
  buildPowerPlant,
  computePower,
  hasPowerNodes,
  isNodeOn,
  isPowerType,
  offNodeIds,
  type PowerReport,
} from './power-model.ts'
import { PowerContext } from './power-context.tsx'
import PowerSummary from './power-summary.tsx'
import { computeWifiLinks, networksAt, wifiLabel } from './wifi-model.ts'

const Network3DView = lazy(() => import('./network-3d-view.tsx'))
import type { Live } from './network-3d-view.tsx'
import { useBuilderActions } from './use-builder-actions.ts'
import { useAmbientSettings, useAnalyzerState } from './use-ambient-settings.ts'
import { samplePoint } from './flight-math.ts'
import { toFlowNode, toFlowEdge, toFlowEdges, toNetEdge, hopDuration } from './topology-convert.ts'
import {
  ipToInt,
  intToIp,
  maskToCidr,
  setLastOctet,
  assignIface,
  assignIfaceAt,
} from './ip-math.ts'
import { findPath, reachableFrom } from './graph.ts'
import { getEdgeState, getNodeHighlight } from './trace-view.ts'
import { ResultOverlay } from './result-overlay.tsx'
import { BuilderToolbar } from './builder-toolbar.tsx'
import { BuilderInspector } from './builder-inspector.tsx'
import { VOLUME, ambientFamily, type AmbientProtocol } from './ambient-traffic.ts'
import {
  buildPacket,
  buildArp,
  buildTcp,
  appFromLabel,
  type PacketInfo,
  type AppProto,
} from './packet-model.ts'
import { builderReducer, initialBuilderState } from './network-builder-page.reducer.ts'

// ── Main Page ────────────────────────────────────────────────────────────────

/** gridOff is derived from the power model on every change; saving it would pin a stale outage. */
function stripRuntime(config: NetworkNodeConfig): NetworkNodeConfig {
  if (config.gridOff === undefined) return config
  const rest = { ...config }
  delete rest.gridOff
  return rest
}

// Bumped to v2 so autosaves of the previous starting network no longer override the new default one.
const NO_AMBIENT: Record<string, boolean> = {}
/** The ticket being worked on, per tab. */
const TICKET_KEY = 'netviz.ticket'
// Devices with a cable to something other than power: they do not join Wi-Fi.
function wiredIds(nodes: readonly { id: string; type: string }[], edges: readonly Edge[]): Set<string> {
  const typeOf = new Map(nodes.map((n) => [n.id, n.type]))
  const wired = new Set<string>()
  for (const e of edges) {
    const m = (e.data as PacketEdgeData | undefined)?.medium
    if (m === 'wireless' || m === 'power') continue
    if (isPowerType(typeOf.get(e.source) ?? '') || isPowerType(typeOf.get(e.target) ?? '')) continue
    wired.add(e.source)
    wired.add(e.target)
  }
  return wired
}

const AUTOSAVE_KEY = 'netviz.topology.autosave.v2'
// How long "Saved" stays on the button before it goes back to "Save".
const SAVED_FLASH_MS = 1800

interface TopoSnapshot {
  nodes: NetNode[]
  edges: NetEdge[]
}

let nodeCounter = 100

/** A mains cable is not a data link: packets, DHCP broadcasts and subnet searches must never travel over it. */
const isMainsLine = (e: { data?: unknown }): boolean =>
  (e.data as PacketEdgeData | undefined)?.medium === 'power'

// Phones in either orientation: the toolbar goes compact and the canvas opens on the hub device.
const SMALL_SCREEN = '(max-width: 767px), (max-height: 500px)'

export default function NetworkBuilderPage() {
  const [builder, dispatch] = useReducer(builderReducer, initialBuilderState)
  const { user } = useAuth()
  const navigate = useNavigate()
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveRef = useRef<() => Promise<void>>(async () => {})
  const {
    topology,
    selectedNodeId,
    selectedEdgeId,
    showValidation,
    showState,
    showVersions,
    showTutorial,
    guidedActive,
    status,
    traceResult,
    traceStep,
    isAnimating,
    isPaused,
    animSpeed,
    liveMode,
  } = builder
  const {
    setTopology,
    setSelectedNodeId,
    setSelectedEdgeId,
    setShowValidation,
    setShowState,
    setShowVersions,
    setShowTutorial,
    setGuidedActive,
    setSaving,
    notify,
    clearStatus,
    setTraceResult,
    setTraceStep,
    setIsAnimating,
    setIsPaused,
    setAnimSpeed,
    setLiveMode,
    setHistTick,
  } = useBuilderActions(dispatch)
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<NetworkNodeData>>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<PacketEdgeData>>([])
  const reactFlowWrapper = useRef<HTMLDivElement>(null)
  const flowRef = useRef<ReactFlowInstance<Node<NetworkNodeData>, Edge<PacketEdgeData>> | null>(
    null,
  )
  // Difficulty and view. 'realistic' adds the power grid; it is remembered per topology on save and, for a
  // signed-out visitor, in this browser.
  const [difficulty, setDifficultyState] = useState<'standard' | 'realistic'>(() =>
    localStorage.getItem('netviz.difficulty') === 'realistic' ? 'realistic' : 'standard',
  )
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d')
  const setDifficulty = useCallback((d: 'standard' | 'realistic') => {
    setDifficultyState(d)
    try {
      localStorage.setItem('netviz.difficulty', d)
    } catch {
      /* storage blocked: the choice just does not persist */
    }
  }, [])
  useEffect(() => {
    if (topology?.difficulty) setDifficultyState(topology.difficulty)
  }, [topology?.id, topology?.difficulty])
  const connectingNodeId = useRef<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stepRef = useRef(0)
  const animSpeedRef = useRef(2000) // mirrored from animSpeed each render
  const isPausedRef = useRef(false)
  const traceResultRef = useRef<TraceResult | null>(null)
  // Edges traversed target->source (dot must travel reversed)
  const edgeReversedRef = useRef<Set<string>>(new Set())
  // Incremented to force-remount the SVG animation (new trace / speed change)
  const animVersionRef = useRef(0)
  // Timing for true pause/resume of the in-flight dot
  const stepStartRef = useRef(0)
  const remainingRef = useRef(0)
  // Re-checks an in-flight trace's route the instant the topology changes
  // (assigned below, once the drop helpers exist).
  const checkTraceLivenessRef = useRef<() => void>(() => {})

  // A whole network fitted into a phone is a scatter of unreadable dots, and the middle of its bounding box is
  // often empty. Open on the device everything hangs off, at a size where names read; the fit button shows all.
  const frameNetwork = useCallback((duration = 0) => {
    const flow = flowRef.current
    if (!flow) return
    if (!window.matchMedia(SMALL_SCREEN).matches) {
      void flow.fitView({ padding: 0.12, maxZoom: 1, duration })
      return
    }
    const all = flow.getNodes()
    const hub =
      ['l3switch', 'firewall', 'router'].map((t) => all.find((n) => n.type === t)).find(Boolean) ??
      all[0]
    if (hub) void flow.setCenter(hub.position.x + 60, hub.position.y + 40, { zoom: 0.95, duration })
  }, [])
  const framedFor = useRef('')
  useEffect(() => {
    if (
      !window.matchMedia(SMALL_SCREEN).matches ||
      !topology?.id ||
      !nodes.length ||
      framedFor.current === topology.id
    )
      return
    framedFor.current = topology.id
    // After React Flow's own fitView, which runs once the nodes are measured.
    setTimeout(() => frameNetwork(), 350)
  }, [topology?.id, nodes.length, frameNetwork])

  // ── Live simulation (auto-DHCP + background traffic) ──
  const liveRef = useRef(true)
  const isAnimatingRef = useRef(false)
  const quietRef = useRef(false) // current flow is background (no panel)
  const onAnimDoneRef = useRef<(() => void) | null>(null)
  const edgesRef = useRef<Edge<PacketEdgeData>[]>([])
  const nodesRef = useRef<Node<NetworkNodeData>[]>([])
  const editingRef = useRef(false)
  const topologyRef = useRef<NetworkTopology | null>(null)
  // keep mutable mirrors of latest state for use inside timers/intervals
  edgesRef.current = edges
  nodesRef.current = nodes
  liveRef.current = liveMode
  editingRef.current = !!(selectedNodeId || selectedEdgeId)
  topologyRef.current = topology
  // Keep the live animation base in sync with the selected Fast/Normal/Slow
  // button, so the speed it actually runs at always matches what's highlighted.
  animSpeedRef.current = animSpeed

  // The <svg> that React Flow renders edges into — used to pause/resume SMIL dots
  const getEdgesSvg = useCallback((): SVGSVGElement | null => {
    const el = reactFlowWrapper.current?.querySelector('.react-flow__edges')
    if (!el) return null
    return (el instanceof SVGSVGElement ? el : el.closest('svg')) as SVGSVGElement | null
  }, [])

  // Below `md` there's no room for an always-visible palette column, so it
  // becomes a toggleable drawer over the canvas (closed by default on mobile).
  const [paletteOpen, setPaletteOpen] = useState(false)

  // Secondary toolbar actions (Tutorial, Build, Validate, State, Versions, Export, Reset)
  // live in a "More" menu — keeps the toolbar to a handful of buttons at any width.
  const [menuOpen, setMenuOpen] = useState(false)

  const ambient = useAmbientSettings()
  const { enabledProtocols, trafficVolumeRef } = ambient
  const analyzer = useAnalyzerState()
  const { setInspectorOpen, setFrozen, setCapturedPackets, setSelectedCaptureId, frozenRef } =
    analyzer

  // ── rAF packet-flight engine ───────────────────────────────────────────────
  // Live/DHCP packets are real particles advanced every animation frame, so they
  // visibly speed up / slow down the instant the speed or a link's latency
  // changes — and stick to the wire while panning/zooming.
  const flightsRef = useRef<Flight[]>([])
  const sandboxRef = useRef<Sandbox | null>(null)
  const difficultyRef = useRef<'standard' | 'realistic'>('standard')
  const [flightVersion, bumpFlights] = useReducer((x: number) => (x + 1) & 0xffff, 0)
  const rafRef = useRef<number | null>(null)
  const lastFrameRef = useRef(0)

  const runFrame = useCallback(() => {
    const now = performance.now()
    const dt = lastFrameRef.current ? Math.min(64, now - lastFrameRef.current) : 16
    lastFrameRef.current = now
    const flights = flightsRef.current
    const frozen = frozenRef.current
    const nodeOn = (nid: string) => {
      const n = nodesRef.current.find((x) => x.id === nid)
      return !!n && isNodeOn((n.data as NetworkNodeData).config)
    }
    let structural = false

    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i]
      let edge = edgesRef.current.find((e) => e.id === f.edgePath[f.hop])
      // Drop instantly if the link is gone/down or an endpoint powered off.
      if (
        !edge ||
        (edge.data?.linkStatus ?? 'up') === 'down' ||
        !nodeOn(edge.source) ||
        !nodeOn(edge.target)
      ) {
        flights.splice(i, 1)
        structural = true
        f.onAbort?.()
        continue
      }
      if (!frozen) {
        // Duration is recomputed every frame, so speed/latency changes retime the
        // packet in place — no remount, no jump.
        const dur = hopDuration(
          animSpeedRef.current,
          edge.data?.latencyMs as number | undefined,
          edge.data?.bandwidth as string | undefined,
        )
        f.progress += dt / Math.max(16, dur)
        if (f.progress >= 1) {
          f.hop++
          f.progress -= 1
          if (f.hop >= f.edgePath.length) {
            flights.splice(i, 1)
            structural = true
            f.onDone?.()
            continue
          }
          edge = edgesRef.current.find((e) => e.id === f.edgePath[f.hop])
          if (
            !edge ||
            (edge.data?.linkStatus ?? 'up') === 'down' ||
            !nodeOn(edge.source) ||
            !nodeOn(edge.target)
          ) {
            flights.splice(i, 1)
            structural = true
            f.onAbort?.()
            continue
          }
        }
      }
      if (f.el && edge) {
        const reversed = edge.source !== f.path[f.hop]
        const p = samplePoint(edge.id, reversed, f.progress)
        if (p) f.el.style.transform = `translate(${p.x}px, ${p.y}px)`
      }
    }

    if (structural) bumpFlights()
    if (flightsRef.current.length > 0) rafRef.current = requestAnimationFrame(runFrame)
    else {
      rafRef.current = null
      lastFrameRef.current = 0
    }
  }, [frozenRef])
  const ensureRaf = useCallback(() => {
    if (rafRef.current == null) {
      lastFrameRef.current = 0
      rafRef.current = requestAnimationFrame(runFrame)
    }
  }, [runFrame])

  const applyFreeze = useCallback(
    (next: boolean) => {
      setFrozen(next)
      frozenRef.current = next
      // A flag the trace dot's SMIL renderer reads so it doesn't restart on resume.
      ;(window as unknown as { __netvizFrozen?: boolean }).__netvizFrozen = next
      // Freeze the single SMIL trace dot too (live dots are held by the rAF engine).
      reactFlowWrapper.current?.querySelectorAll('svg').forEach((svg) => {
        try {
          if (next) (svg as SVGSVGElement).pauseAnimations()
          else (svg as SVGSVGElement).unpauseAnimations()
        } catch {
          /* ignore */
        }
      })
      if (!next) ensureRaf() // resume the flight loop
    },
    [ensureRaf, frozenRef, setFrozen],
  )

  // Clicking any moving packet captures + decodes it and stops the world.
  useEffect(() => {
    const onInspect = (e: Event) => {
      const pkt = (e as CustomEvent<PacketInfo>).detail
      if (!pkt) return
      setCapturedPackets((prev) =>
        prev.some((p) => p.id === pkt.id) ? prev : [...prev.slice(-79), pkt],
      )
      setSelectedCaptureId(pkt.id)
      setInspectorOpen(true)
      if (!frozenRef.current) applyFreeze(true)
    }
    window.addEventListener('netviz:inspectPacket', onInspect)
    return () => window.removeEventListener('netviz:inspectPacket', onInspect)
  }, [applyFreeze, frozenRef, setCapturedPackets, setInspectorOpen, setSelectedCaptureId])

  // ── Power (realistic difficulty) ───────────────────────────────────────────
  // The report is a pure function of the drawn topology. Devices the grid does not reach get a transient
  // `gridOff` flag, which every simulation check reads through isNodeOn, so packets stop at them exactly as
  // at a device switched off by hand.
  // The edges change on every animation tick (packets, pulses). Power and Wi-Fi only depend on the structure,
  // so they are keyed on a small signature instead of the arrays; this was the source of the sluggish canvas.
  const edgeKey = edges
    .map((e) => {
      const d = e.data as PacketEdgeData | undefined
      return `${e.id}|${e.source}|${e.target}|${d?.medium ?? ''}|${d?.lengthM ?? ''}|${d?.linkStatus ?? ''}`
    })
    .join(';')
  const nodeKey = (withGridOff: boolean) =>
    nodes
      .map((n) => {
        const d = n.data as NetworkNodeData
        const c = d.config
        return `${n.id}|${d.type}|${Math.round(n.position.x)}|${Math.round(n.position.y)}|${c.powered}|${JSON.stringify(c.power ?? null)}|${c.wifiRadius ?? ''}|${c.wifiStandard ?? ''}|${withGridOff ? c.gridOff : ''}|${c.wifiNetwork ?? ''}|${c.hostname || d.label}`
      })
      .join(';')
  const powerKey = `${nodeKey(false)}#${edgeKey}`
  const wifiKey = `${nodeKey(true)}#${edgeKey}`
  const powerReport = useMemo<PowerReport | null>(() => {
    if (difficulty !== 'realistic') return null
    return computePower({
      nodes: nodesRef.current.map((n) => {
        const d = n.data as NetworkNodeData
        return { id: n.id, type: d.type, label: d.label, position: n.position, config: d.config }
      }),
      edges: edgesRef.current.map(toNetEdge),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- powerKey stands for the nodes and edges
  }, [difficulty, powerKey])

  useEffect(() => {
    const off = new Set(
      powerReport
        ? offNodeIds(
            powerReport,
            nodesRef.current.map((n) => {
              const d = n.data as NetworkNodeData
              return { id: n.id, type: d.type, label: d.label, config: d.config }
            }),
          )
        : [],
    )
    setNodes((prev) => {
      let changed = false
      const next = prev.map((n) => {
        const d = n.data as NetworkNodeData
        const want = off.has(n.id)
        if (Boolean(d.config.gridOff) === want) return n
        changed = true
        return { ...n, data: { ...d, config: { ...d.config, gridOff: want || undefined } } }
      })
      return changed ? next : prev
    })
  }, [powerReport, setNodes])

  // What the 3D view draws on top of the network: the flights the 2D engine moves and the edges a trace walks.
  const live3d = useRef<Live>({ flightsRef, enabled: enabledProtocols, trace: [] })
  live3d.current = {
    flightsRef,
    enabled: enabledProtocols,
    trace: edges.flatMap((e) => {
      const d = e.data as PacketEdgeData | undefined
      const st = d?.packetState
      return st === 'active' || st === 'blocked' || st === 'done'
        ? [
            {
              id: e.id,
              state: st,
              reversed: Boolean(d?.packetReversed),
              dur: d?.animDuration ?? 700,
              version: d?.animVersion ?? 0,
            },
          ]
        : []
    }),
  }

  // ── Wi-Fi coverage ─────────────────────────────────────────────────────────
  // Wireless devices inside an access point's radius join it without a cable. The links are derived from
  // the positions, so they follow a dragged device and vanish when it leaves the cell or the AP loses power.
  useEffect(() => {
    const nodes = nodesRef.current
    const edges = edgesRef.current
    const flow = nodes.map((n) => {
      const d = n.data as NetworkNodeData
      return { id: n.id, type: d.type, position: n.position, config: d.config, name: d.config.hostname || d.label }
    })
    const wired = wiredIds(flow, edges)
    const want = computeWifiLinks(flow, wired)
    const have = edges.filter((e) => (e.data as PacketEdgeData | undefined)?.medium === 'wireless')
    const same =
      want.length === have.length &&
      want.every((w) =>
        have.some((e) => {
          const d = e.data as PacketEdgeData
          return (
            e.id === w.id &&
            e.source === w.apId &&
            e.target === w.clientId &&
            d.edgeLabel === wifiLabel(w) &&
            d.bandwidth === `${w.mbps} Mbps`
          )
        }),
      )
    if (same) return
    setEdges((prev) => [
      ...prev.filter((e) => (e.data as PacketEdgeData | undefined)?.medium !== 'wireless'),
      ...want.map((w): Edge<PacketEdgeData> => ({
        id: w.id,
        source: w.apId,
        target: w.clientId,
        type: 'packet',
        selectable: false,
        data: {
          packetState: 'idle',
          linkStatus: 'up',
          medium: 'wireless',
          edgeLabel: wifiLabel(w),
          bandwidth: `${w.mbps} Mbps`,
        },
      })),
    ])
  }, [wifiKey, setEdges])

  // ── Make the whole network react INSTANTLY to any change ───────────────────
  // A signature of only the structural/config state (NOT the constantly-churning
  // pulse animation) — so this fires the moment a device is powered, a link goes
  // up/down, an IP/service/DHCP/DNS/firewall rule changes, or a node/edge is
  // added or removed, but never on ambient-traffic churn.
  const topoSignature = useMemo(
    () =>
      JSON.stringify({
        n: nodes.map((n) => {
          const d = n.data as NetworkNodeData
          const c = d.config
          return [
            n.id,
            d.type,
            c.powered,
            c.interfaces?.[0]?.ipAddress ?? '',
            c.interfaces?.[0]?.vlan ?? '',
            c.dhcp?.enabled ?? false,
            c.dhcp?.poolStart ?? '',
            c.dhcp?.gateway ?? '',
            c.dns?.enabled ?? false,
            c.dns?.records?.length ?? 0,
            c.services?.length ?? 0,
            c.firewallRules?.length ?? 0,
            c.routingTable?.length ?? 0,
            c.routingTable?.find((r) => r.type === 'default')?.gateway ?? '',
            c.dnsServers ?? '',
            c.dhcpClient ?? false,
          ]
        }),
        e: edges.map((e) => [e.id, e.source, e.target, e.data?.linkStatus ?? 'up']),
      }),
    [nodes, edges],
  )

  useEffect(() => {
    // Re-evaluate addressing + traffic right now instead of waiting for the next
    // clock tick — the network responds the instant something changes. (Live
    // packets on links that just died are dropped by the rAF engine next frame.)
    if (!frozenRef.current) runSimTickRef.current()
    // A user-initiated trace must react just as fast: if a device/link on its
    // route just went down, drop the in-flight packet where it stands.
    checkTraceLivenessRef.current()
  }, [topoSignature, frozenRef])

  // New node ids are `${type}-${++nodeCounter}` — start the counter above every
  // id already on the canvas so a restored autosave can never collide with a
  // freshly added device (duplicate ids break React Flow silently).
  const bumpNodeCounter = (ns: { id: string }[]) => {
    for (const n of ns) {
      const m = /-(\d+)$/.exec(n.id)
      if (m) nodeCounter = Math.max(nodeCounter, parseInt(m[1], 10))
    }
  }

  const [loaded, setLoaded] = useState(false)
  // Also true when loading failed: the loading cover must not stay over an error message.
  const [settled, setSettled] = useState(false)
  const frameNetworkRef = useRef<(duration: number) => void>(() => {})

  // Load topology on mount — prefer an autosaved working copy, else the sample
  useEffect(() => {
    let cancelled = false
    // One retry: the first request after a deploy or a sleeping backend often fails and the second succeeds.
    /** The working copy kept in this browser, if there is one. It needs no server, so it also works offline. */
    const restoreAutosave = () => {
      try {
        const saved = localStorage.getItem(AUTOSAVE_KEY)
        if (saved) {
          const t = JSON.parse(saved) as { nodes?: NetNode[]; edges?: NetEdge[] }
          if (t.nodes?.length) {
            setNodes(t.nodes.map(toFlowNode))
            setEdges(toFlowEdges(t.edges))
            bumpNodeCounter(t.nodes)
            notify('Restored your autosaved network')
            setTimeout(() => clearStatus(), 2500)
            return true
          }
        }
      } catch {
        /* ignore corrupt autosave */
      }
      return false
    }
    const fetchDefault = () => networkApi.getDefault().catch(() => networkApi.getDefault())
    fetchDefault()
      .then(({ data }) => {
        if (cancelled) return
        setTopology(data)
        const restored = restoreAutosave()
        if (!restored) {
          setNodes(data.nodes.map(toFlowNode))
          setEdges(toFlowEdges(data.edges))
          bumpNodeCounter(data.nodes)
        }
        setLoaded(true)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        if (restoreAutosave()) {
          notify('Offline: showing the copy saved in this browser', 'warn')
          setLoaded(true)
          return
        }
        // An exception from the code above is a bug, not an outage: say which, so it is not mistaken for the server.
        const fromServer = typeof err === 'object' && err !== null && 'isAxiosError' in err
        notify(
          fromServer
            ? 'Could not reach the server to load the topology'
            : 'Failed to read the saved topology',
          'error',
        )
        console.error('topology load failed', err)
      })
      .finally(() => !cancelled && setSettled(true))
    return () => {
      cancelled = true
    }
  }, [setNodes, setEdges, notify, clearStatus, setTopology])

  // Open the tutorial automatically on the very first visit
  useEffect(() => {
    try {
      if (!localStorage.getItem(TUTORIAL_SEEN_KEY) && !isShareHash(window.location.hash)) setShowTutorial(true)
    } catch {
      /* localStorage unavailable */
    }
  }, [setShowTutorial])

  // ── Undo / Redo / Autosave (structural topology only — ignores live state) ──
  const historyRef = useRef<{ past: TopoSnapshot[]; future: TopoSnapshot[] }>({
    past: [],
    future: [],
  })

  // Sanitised snapshot of the editable topology (no pulses/highlights/anim state)
  const serializeTopology = useCallback(
    (): TopoSnapshot => ({
      nodes: nodesRef.current.map((n) => {
        const d = n.data as NetworkNodeData
        return {
          id: n.id,
          type: d.type,
          label: d.label,
          position: { ...n.position },
          config: stripRuntime(d.config),
        }
      }),
      edges: edgesRef.current.map(toNetEdge),
    }),
    [],
  )

  // Push one node's config to the server in the background. A locally-added
  // node doesn't exist server-side until the next full save, so a 404 here is
  // normal — recover by pushing the whole canvas once (upserts every local
  // node). All of it is silent: background sync must never raise the global
  // error overlay.
  const syncNodeConfig = useCallback(
    (nodeId: string, config: NetworkNodeConfig) => {
      const tp = topologyRef.current
      if (!tp || sandboxRef.current) return
      networkApi.updateNode(tp.id, nodeId, { config }).catch((err: unknown) => {
        const status = (err as { response?: { status?: number } })?.response?.status
        if (status === 404) {
          networkApi.update(tp.id, serializeTopology(), { silent: true }).catch(() => {})
        }
      })
    },
    [serializeTopology],
  )

  const applyTopology = useCallback(
    (snap: TopoSnapshot) => {
      setSelectedNodeId(null)
      setSelectedEdgeId(null)
      setNodes(snap.nodes.map(toFlowNode))
      setEdges(toFlowEdges(snap.edges))
    },
    [setNodes, setEdges, setSelectedNodeId, setSelectedEdgeId],
  )

  // ── Borrowed networks (tickets, shared links) ────────────────────────────
  const takeOwn = useCallback(() => {
    const snapshot = serializeTopology()
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(snapshot))
    } catch {
      /* storage blocked: the copy in memory still comes back on leave */
    }
    // Undo must not reach across from the borrowed network into the own one.
    historyRef.current = { past: [], future: [] }
    return { snapshot, difficulty: difficultyRef.current }
  }, [serializeTopology])
  const restoreOwn = useCallback(
    (own: { snapshot: TopoSnapshot; difficulty: 'standard' | 'realistic' }) => {
      applyTopology(own.snapshot)
      setDifficultyState(own.difficulty)
      historyRef.current = { past: [], future: [] }
      setHistTick((t) => t + 1)
    },
    [applyTopology, setHistTick],
  )
  const { sandbox, enter, leave, keep } = useSandbox(sandboxRef, takeOwn, restoreOwn)
  useEffect(() => {
    difficultyRef.current = difficulty
  }, [difficulty])

  // A shared link opens once the own network is on the canvas, so leaving it has something to return to.
  // Fits the ticket's network below the ticket card, not behind it.
  const fitBelowTicket = useCallback(() => {
    setTimeout(() => void flowRef.current?.fitView({ padding: { top: '38%', bottom: '6%', x: '4%' }, maxZoom: 1, duration: 500 }), 120)
  }, [])

  useEffect(() => {
    const open = () => {
      const hash = window.location.hash
      if (!isShareHash(hash)) return
      const known = (type: string) => Object.hasOwn(DEVICE_META, type)
      const read = hash.startsWith(STORED_PREFIX)
        ? shares.get(hash.slice(STORED_PREFIX.length)).then(({ data }) => checkShared(data, known))
        : readShare(hash, known)
      read
        .then((shared) => {
          enter({ kind: 'shared', name: shared.name })
          applyTopology(shared)
          setDifficultyState(shared.difficulty)
          bumpNodeCounter(shared.nodes)
          history.replaceState(history.state, '', window.location.pathname)
          setTimeout(() => frameNetworkRef.current(500), 80)
        })
        .catch((err: { response?: { status?: number }; request?: unknown }) => {
          const gone = err.response?.status === 404
          const offline = !err.response && err.request
          notify(
            gone
              ? 'This link was deleted or has expired'
              : offline || err.response
                ? 'The shared network could not be loaded. Check the connection and open the link again'
                : 'This link is damaged or incomplete, so no network could be opened',
            'error',
          )
        })
    }
    if (!loaded) return
    // The canvas state is applied a tick after the load; the snapshot taken on enter must contain it.
    const resumeTicket = () => {
      try {
        const saved = JSON.parse(sessionStorage.getItem(TICKET_KEY) ?? 'null') as
          | { sandbox: Extract<Sandbox, { kind: 'challenge' }>; nodes: NetNode[]; edges: NetEdge[] }
          | null
        if (!saved || sandboxRef.current || isShareHash(window.location.hash)) return
        enter(saved.sandbox)
        applyTopology(saved)
        bumpNodeCounter(saved.nodes)
        // Without this a reload fits before the ticket is on the canvas and shows it as a speck.
        fitBelowTicket()
      } catch {
        /* a damaged entry just means no ticket to resume */
      }
    }
    const timer = setTimeout(() => {
      resumeTicket()
      open()
    }, 100)
    window.addEventListener('hashchange', open)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('hashchange', open)
    }
  }, [loaded, enter, applyTopology, notify, fitBelowTicket])

  useEffect(() => {
    if (sandbox?.kind === 'shared') sessionStorage.removeItem(TICKET_KEY)
    if (sandbox?.kind !== 'challenge') return
    // Written a moment late: right after entering, the canvas still shows the own network.
    const timer = setTimeout(() => {
      try {
        sessionStorage.setItem(TICKET_KEY, JSON.stringify({ sandbox, ...serializeTopology() }))
      } catch {
        /* storage full or blocked: the ticket just will not survive a reload */
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [sandbox, nodes, edges, serializeTopology])

  // Capture the CURRENT state before a user-initiated structural change
  const pushHistory = useCallback(() => {
    const h = historyRef.current
    h.past.push(serializeTopology())
    if (h.past.length > 60) h.past.shift()
    h.future = []
    setHistTick((t) => t + 1)
  }, [serializeTopology, setHistTick])

  // Adds a grid sized for the devices on the canvas. Undoable like any edit.
  const addPowerGrid = useCallback(() => {
    const plant = buildPowerPlant(
      nodesRef.current.map((n) => {
        const d = n.data as NetworkNodeData
        return { id: n.id, type: d.type, label: d.label, position: n.position, config: d.config }
      }),
    )
    pushHistory()
    setNodes((prev) => [...prev, ...plant.nodes.map(toFlowNode)])
    setEdges((prev) => [...prev, ...plant.edges.map(toFlowEdge)])
    notify('Added a power grid: feed, transformer, breaker, generator, UPS and PDUs')
    setTimeout(() => clearStatus(), 2500)
  }, [pushHistory, setNodes, setEdges, notify, clearStatus])

  // Standard hides the grid and ignores it; Realistic shows it and, when the network has none yet, builds one.
  const handleDifficulty = useCallback(
    (d: 'standard' | 'realistic') => {
      setDifficulty(d)
      if (
        d === 'realistic' &&
        nodesRef.current.length > 0 &&
        !hasPowerNodes(nodesRef.current.map((n) => ({ type: (n.data as NetworkNodeData).type })))
      ) {
        addPowerGrid()
      }
    },
    [setDifficulty, addPowerGrid],
  )

  // In Standard the power devices and lines stay in the data but are not drawn, so nothing is lost by switching.
  const shownNodes = useMemo(
    () =>
      difficulty === 'realistic'
        ? nodes
        : nodes.map((n) =>
            isPowerType((n.data as NetworkNodeData).type) ? { ...n, hidden: true } : n,
          ),
    [difficulty, nodes],
  )
  const shownEdges = useMemo(
    () =>
      difficulty === 'realistic'
        ? edges
        : edges.map((e) =>
            (e.data as PacketEdgeData | undefined)?.medium === 'power' ? { ...e, hidden: true } : e,
          ),
    [difficulty, edges],
  )

  const undo = useCallback(() => {
    const h = historyRef.current
    if (!h.past.length) return
    h.future.push(serializeTopology())
    applyTopology(h.past.pop()!)
    setHistTick((t) => t + 1)
    notify('Undo')
  }, [serializeTopology, applyTopology, setHistTick, notify])

  const redo = useCallback(() => {
    const h = historyRef.current
    if (!h.future.length) return
    h.past.push(serializeTopology())
    applyTopology(h.future.pop()!)
    setHistTick((t) => t + 1)
    notify('Redo')
  }, [serializeTopology, applyTopology, setHistTick, notify])

  // Keyboard: Ctrl/Cmd+Z = undo, Ctrl/Cmd+Shift+Z or Ctrl+Y = redo
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ctrl/Cmd+S saves the network and never opens the browser's own "save page" dialog, also from a text field.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void saveRef.current()
        return
      }
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  // Autosave the working topology every few seconds (sanitised, no live churn)
  useEffect(() => {
    const save = () => {
      try {
        if (nodesRef.current.length && !sandboxRef.current)
          localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(serializeTopology()))
      } catch {
        /* quota / unavailable */
      }
    }
    const iv = setInterval(save, 4000)
    // Also on the way out: a reload or closed tab must not drop the change made since the last tick.
    window.addEventListener('pagehide', save)
    return () => {
      clearInterval(iv)
      window.removeEventListener('pagehide', save)
    }
  }, [serializeTopology, sandboxRef])

  // ── Animation engine (recursive setTimeout for variable speed) ─────────────

  // Is the hop the packet is (about to be) crossing still viable? False once the
  // edge for `step` is gone/down or either of its endpoints is powered off — so a
  // trace never sails across a router that was switched off mid-flight.
  const hopAlive = useCallback((result: TraceResult, step: number): boolean => {
    const nodeOn = (id: string) => {
      const n = nodesRef.current.find((x) => x.id === id)
      return !!n && isNodeOn((n.data as NetworkNodeData).config)
    }
    const edgeId = result.edgePath[step - 1]
    if (edgeId) {
      const e = edgesRef.current.find((x) => x.id === edgeId)
      if (!e || (e.data?.linkStatus ?? 'up') === 'down') return false
    }
    const from = result.path[step - 1]
    const to = result.path[step]
    if (from && !nodeOn(from)) return false
    if (to && !nodeOn(to)) return false
    return true
  }, [])

  // Stop an in-flight trace where its route just broke: flag the dead link + the
  // last node reached, tear down the (now-stale) result overlay, and report it.
  const dropTraceAt = useCallback(
    (edgeId?: string, nodeId?: string) => {
      if (timerRef.current) clearTimeout(timerRef.current)
      getEdgesSvg()?.unpauseAnimations()
      traceResultRef.current = null
      onAnimDoneRef.current = null
      quietRef.current = false
      isAnimatingRef.current = false
      stepRef.current = 0
      setTraceResult(null)
      setTraceStep(-1)
      setIsAnimating(false)
      setIsPaused(false)
      isPausedRef.current = false
      setEdges((prev) =>
        prev.map((e) => ({
          ...e,
          data: {
            ...e.data,
            packetState: (e.id === edgeId ? 'blocked' : 'idle') as PacketEdgeState,
            packetReversed: false,
          },
        })),
      )
      setNodes((prev) =>
        prev.map((n) => ({
          ...n,
          data: { ...n.data, highlight: (n.id === nodeId ? 'blocked' : 'none') as NodeHighlight },
        })),
      )
      notify('Packet dropped — a device or link on its route went down', 'warn')
      window.setTimeout(() => clearStatus(), 3000)
    },
    [
      getEdgesSvg,
      setEdges,
      setNodes,
      setIsAnimating,
      setIsPaused,
      setTraceResult,
      setTraceStep,
      notify,
      clearStatus,
    ],
  )

  // Fired whenever the topology signature changes (power / link edits): if a trace
  // is mid-flight and the hop it's on just died, drop the packet immediately.
  checkTraceLivenessRef.current = () => {
    if (!isAnimatingRef.current || isPausedRef.current) return
    const r = traceResultRef.current
    const s = stepRef.current
    if (r && !hopAlive(r, s)) dropTraceAt(r.edgePath[s - 1], r.path[s - 1])
  }

  const runStep = useCallback(() => {
    if (isPausedRef.current) return
    const result = traceResultRef.current
    if (!result) return

    const step = stepRef.current + 1
    // Drop the packet instead of animating it into a hop whose link/device died.
    if (!hopAlive(result, step)) {
      dropTraceAt(result.edgePath[step - 1], result.path[step - 1])
      return
    }
    stepRef.current = step
    setTraceStep(step)

    const reversed = edgeReversedRef.current
    const animDuration = animSpeedRef.current
    const animVersion = animVersionRef.current
    setEdges((prev) =>
      prev.map((e) => ({
        ...e,
        data: {
          ...e.data,
          packetState: getEdgeState(e.id, result, step),
          packetReversed: reversed.has(e.id),
          animDuration,
          animVersion,
        },
      })),
    )
    setNodes((prev) =>
      prev.map((n) => ({
        ...n,
        data: { ...n.data, highlight: getNodeHighlight(n.id, result, step) },
      })),
    )

    if (step < result.hops.length) {
      stepStartRef.current = performance.now()
      remainingRef.current = animSpeedRef.current
      timerRef.current = setTimeout(runStep, animSpeedRef.current)
    } else {
      isAnimatingRef.current = false
      if (!quietRef.current) setIsAnimating(false)
      const done = onAnimDoneRef.current
      onAnimDoneRef.current = null
      done?.()
    }
  }, [setEdges, setNodes, setIsAnimating, setTraceStep, hopAlive, dropTraceAt])

  const startAnimation = useCallback(
    (result: TraceResult, currentEdges: Edge<PacketEdgeData>[]) => {
      if (timerRef.current) clearTimeout(timerRef.current)
      getEdgesSvg()?.unpauseAnimations()
      traceResultRef.current = result
      stepRef.current = 0
      animVersionRef.current++ // fresh remount for this trace
      setTraceStep(0)
      isAnimatingRef.current = true
      if (!quietRef.current) setIsAnimating(true)
      setIsPaused(false)
      isPausedRef.current = false

      // Determine which path edges are traversed in reverse (target->source)
      const reversed = new Set<string>()
      result.edgePath.forEach((edgeId, idx) => {
        const flowEdge = currentEdges.find((e) => e.id === edgeId)
        // path[idx] is the node the packet LEAVES from; if that's the edge's target, it's reversed
        if (flowEdge && flowEdge.source !== result.path[idx]) {
          reversed.add(edgeId)
        }
      })
      edgeReversedRef.current = reversed

      // Apply step 0: source node active, rest of path dimmed
      const initialDur = animSpeedRef.current
      const initialVer = animVersionRef.current
      setEdges((prev) =>
        prev.map((e) => ({
          ...e,
          data: {
            ...e.data,
            packetState: getEdgeState(e.id, result, 0),
            packetReversed: reversed.has(e.id),
            animDuration: initialDur,
            animVersion: initialVer,
          },
        })),
      )
      setNodes((prev) =>
        prev.map((n) => ({
          ...n,
          data: { ...n.data, highlight: getNodeHighlight(n.id, result, 0) },
        })),
      )

      stepStartRef.current = performance.now()
      remainingRef.current = animSpeedRef.current
      timerRef.current = setTimeout(runStep, animSpeedRef.current)
    },
    [setEdges, setNodes, runStep, getEdgesSvg, setIsAnimating, setIsPaused, setTraceStep],
  )

  const clearTrace = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    getEdgesSvg()?.unpauseAnimations()
    traceResultRef.current = null
    onAnimDoneRef.current = null
    quietRef.current = false
    isAnimatingRef.current = false
    setTraceResult(null)
    setTraceStep(-1)
    setIsAnimating(false)
    setIsPaused(false)
    isPausedRef.current = false
    // Clear animation state on the *current* edges (don't restore a stale snapshot)
    setEdges((prev) =>
      prev.map((e) => ({
        ...e,
        data: { ...e.data, packetState: 'idle' as PacketEdgeState, packetReversed: false },
      })),
    )
    setNodes((prev) =>
      prev.map((n) => ({ ...n, data: { ...n.data, highlight: 'none' as NodeHighlight } })),
    )
  }, [setEdges, setNodes, getEdgesSvg, setIsAnimating, setIsPaused, setTraceResult, setTraceStep])

  const handleSpeedChange = useCallback(
    (ms: number) => {
      animSpeedRef.current = ms
      setAnimSpeed(ms)
      // Live rAF traffic retimes itself in place — the engine reads animSpeedRef on
      // every frame, so all in-flight live dots change pace immediately and smoothly.
      // The step-based trace can't retime an already-running SMIL hop without
      // restarting it (which looked like a jarring reset), so the new speed simply
      // takes effect from the next hop — runStep reads animSpeedRef when it schedules
      // each one. No remount, no jump back to the start of the current hop.
    },
    [setAnimSpeed],
  )

  const handlePauseToggle = useCallback(() => {
    if (isPausedRef.current) {
      // ── Resume: continue the frozen dot from exactly where it stopped ──
      isPausedRef.current = false
      setIsPaused(false)
      getEdgesSvg()?.unpauseAnimations()
      // Schedule the next step for the remaining slice of this hop
      stepStartRef.current = performance.now() - (animSpeedRef.current - remainingRef.current)
      timerRef.current = setTimeout(runStep, Math.max(0, remainingRef.current))
    } else {
      // ── Pause: freeze the dot in place and remember the time left ──
      isPausedRef.current = true
      setIsPaused(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      const elapsed = performance.now() - stepStartRef.current
      remainingRef.current = Math.max(0, animSpeedRef.current - elapsed)
      getEdgesSvg()?.pauseAnimations()
    }
  }, [runStep, getEdgesSvg, setIsPaused])

  const handleTraceResult = useCallback(
    (result: TraceResult) => {
      // A user-initiated trace interrupts any background flow and shows the panel
      onAnimDoneRef.current = null
      quietRef.current = false
      setSelectedNodeId(null)
      setTraceResult(result)
      startAnimation(result, edgesRef.current)
    },
    [startAnimation, setSelectedNodeId, setTraceResult],
  )

  // Launch one packet as an rAF flight along a path; the engine advances it,
  // retimes it live, drops it if a hop fails, and calls onDone / onAbort.
  // (Signature unchanged so every existing call site keeps working.)
  const spawnAgent = useCallback(
    (
      path: string[],
      edgePath: string[],
      color: string,
      label?: string,
      packet?: PacketInfo,
      onDone?: () => void,
      onAbort?: () => void,
    ) => {
      if (edgePath.length === 0) {
        onDone?.()
        return
      }
      flightsRef.current.push({
        id: `fl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        path,
        edgePath,
        hop: 0,
        progress: 0,
        color,
        label,
        packet,
        onDone,
        onAbort,
        el: null,
        family: ambientFamily(packet, label),
      })
      bumpFlights()
      ensureRaf()
    },
    [ensureRaf],
  )

  // ── Concurrent DHCP (DORA) for a single host ───────────────────────────────
  const dhcpInProgressRef = useRef<Set<string>>(new Set())
  const reservedIpsRef = useRef<Set<number>>(new Set())
  const dhcpWarnedRef = useRef<Set<string>>(new Set())

  const startDhcpForHost = useCallback(
    (hostId: string, ifaceIndex = 0) => {
      // Every interface runs its own DORA, so the in-progress and warned flags are per interface.
      const flagKey = ifaceIndex === 0 ? hostId : `${hostId}#${ifaceIndex}`
      if (dhcpInProgressRef.current.has(flagKey)) return
      const flowNodes = nodesRef.current
      const data = (n: Node<NetworkNodeData>) => n.data as NetworkNodeData
      const host = flowNodes.find((n) => n.id === hostId)
      if (!host) return
      const hd = data(host)
      const iface = hd.config.interfaces?.[ifaceIndex]
      if (!isNodeOn(hd.config) || iface?.ipAddress || !isDhcpClient(hd.type)) return
      if (ifaceIndex > 0 && (!iface || iface.status !== 'up')) return
      // A virtual card inside the device asks too, but is handed the address the device already holds.
      const sharedIp = iface?.virtual ? hd.config.interfaces?.[0]?.ipAddress : undefined
      if (iface?.virtual && !sharedIp) return // wait for the primary lease first

      // Only traverse links whose BOTH ends are powered on and which are up —
      // a packet can't pass through a switch (or any device) that is off.
      const poweredIds = new Set(flowNodes.filter((n) => isNodeOn(data(n).config)).map((n) => n.id))
      const simpleEdges = edgesRef.current
        .filter(
          (e) =>
            !isMainsLine(e) &&
            poweredIds.has(e.source) &&
            poweredIds.has(e.target) &&
            (e.data?.linkStatus ?? 'up') !== 'down',
        )
        .map((e) => ({ id: e.id, source: e.source, target: e.target }))
      const { servers, viaRelay, gateways } = dhcpServersReachable(
        hostId,
        flowNodes.map((n) => ({
          id: n.id,
          type: data(n).type,
          relay: data(n).config.dhcpRelay === true,
          // A DHCP server device, or a router / L3 switch / firewall with its own scope switched on.
          isServer:
            (data(n).type === 'dhcp' ||
              ['router', 'l3switch', 'firewall'].includes(data(n).type)) &&
            data(n).config.dhcp?.enabled === true &&
            isNodeOn(data(n).config),
        })),
        simpleEdges,
      )
      const dhcpNode = flowNodes.find((n) => servers.includes(n.id))
      if (!dhcpNode) {
        // Said once per host: the retry on every power cycle would otherwise repeat it.
        if (!dhcpWarnedRef.current.has(flagKey)) {
          dhcpWarnedRef.current.add(flagKey)
          notify(
            `${hd.config.hostname ?? hd.label}: no DHCP server in its network segment. Broadcasts do not cross a router, L3 switch or firewall; put a DHCP server in this segment or enable DHCP relay on the router.`,
            'warn',
          )
        }
        return
      }
      dhcpWarnedRef.current.delete(flagKey)

      const cfg = data(dhcpNode).config.dhcp!
      const mask = cfg.subnetMask || '255.255.255.0'
      const cidr = `/${maskToCidr(mask)}`
      const serverIsRouter = ['router', 'l3switch', 'firewall'].includes(data(dhcpNode).type)
      // A router serving its own segment is the gateway; its address is the one on its interface.
      const gw =
        cfg.gateway ||
        (serverIsRouter ? data(dhcpNode).config.interfaces?.[0]?.ipAddress : '') ||
        '192.168.1.1'
      const dns = cfg.dnsServers || '8.8.8.8'
      // Reserve a free address so concurrent hosts never grab the same one
      const used = new Set<number>(reservedIpsRef.current)
      // Every interface counts: a second card must not be offered an address another one already holds.
      flowNodes.forEach((n) => {
        for (const i of data(n).config.interfaces ?? [])
          if (i.ipAddress) used.add(ipToInt(i.ipAddress))
      })
      let ipInt = ipToInt(sharedIp ?? (cfg.poolStart || '192.168.1.100'))
      const end = ipToInt(cfg.poolEnd || '192.168.1.200')
      if (!sharedIp) {
        while (used.has(ipInt) && ipInt <= end) ipInt++
        if (ipInt > end) {
          notify('DHCP pool exhausted', 'error')
          return
        }
        reservedIpsRef.current.add(ipInt)
      }
      const assignedIp = intToIp(ipInt)
      dhcpInProgressRef.current.add(flagKey)

      const dhcpId = dhcpNode.id
      const hostName = hd.config.hostname ?? hd.label
      const leaseName =
        ifaceIndex === 0 ? hostName : `${hostName} (${iface?.name ?? `eth${ifaceIndex}`})`
      const fwd = findPath(hostId, dhcpId, simpleEdges)

      // Free the in-progress flag and the reserved address (idempotent). Called
      // both on success and on abort, so an interrupted DORA simply retries later.
      const release = () => {
        dhcpInProgressRef.current.delete(flagKey)
        // A shared address was never reserved here and still belongs to the primary interface.
        if (!sharedIp) reservedIpsRef.current.delete(ipInt)
      }
      const onAbort = () => {
        release()
        notify(`${leaseName}: DHCP failed (link/device down) — will retry`, 'warn')
      }

      const applyLease = () => {
        setNodes((prev) =>
          prev.map((n) => {
            const d = n.data as NetworkNodeData
            // The card may have been deleted while the exchange was running: then there is nothing to lease to.
            if (n.id === hostId && ifaceIndex > 0 && !d.config.interfaces?.[ifaceIndex]) return n
            if (n.id === hostId)
              return {
                ...n,
                data: {
                  ...d,
                  config: assignIfaceAt(
                    d.config,
                    ifaceIndex,
                    assignedIp,
                    mask,
                    cidr,
                    sharedIp
                      ? `Virtual card, same address as ${hd.config.interfaces?.[0]?.name ?? 'eth0'}`
                      : `DHCP lease — GW ${gw}, DNS ${dns}`,
                  ),
                },
              }
            if (
              n.id === (serverIsRouter ? dhcpId : gateways[0]) &&
              !d.config.interfaces?.[0]?.ipAddress
            )
              return {
                ...n,
                data: { ...d, config: assignIface(d.config, gw, mask, cidr, 'Default gateway') },
              }
            if (!serverIsRouter && n.id === dhcpId && !d.config.interfaces?.[0]?.ipAddress)
              return {
                ...n,
                data: {
                  ...d,
                  config: assignIface(
                    d.config,
                    setLastOctet(gw, 2),
                    mask,
                    cidr,
                    'DHCP server (static)',
                  ),
                },
              }
            return n
          }),
        )
        release()
        notify(`${leaseName} obtained ${assignedIp} via DHCP`, 'success')
      }

      if (!fwd) {
        applyLease()
        return
      }
      const back = { path: [...fwd.path].reverse(), edgePath: [...fwd.edgePath].reverse() }
      notify(`${leaseName}: DHCP Discover sent${viaRelay ? ' (relayed by the router)' : ''}`)
      // Decoded DHCP packets for the analyzer (client uses 0.0.0.0 -> broadcast).
      const dhcpSrvIp = data(dhcpNode).config.interfaces?.[0]?.ipAddress || setLastOctet(gw, 2)
      const dpkt = (mt: string, phase: 'request' | 'reply'): PacketInfo =>
        phase === 'request'
          ? buildPacket(
              hostName,
              '0.0.0.0',
              hostId,
              'DHCP Server',
              '255.255.255.255',
              dhcpId,
              'DHCP',
              { phase, dhcp: mt },
            )
          : buildPacket('DHCP Server', dhcpSrvIp, dhcpId, hostName, assignedIp, hostId, 'DHCP', {
              phase,
              dhcp: mt,
            })
      // Realistic DORA: Discover/Request (client->server), then Offer/ACK (server->client).
      // Any leg can abort (link/device down) -> release() so the host retries.
      spawnAgent(
        fwd.path,
        fwd.edgePath,
        '#2dd4bf',
        'DHCP Discover',
        dpkt('Discover', 'request'),
        () => {
          spawnAgent(
            back.path,
            back.edgePath,
            '#2dd4bf',
            'DHCP Offer',
            dpkt('Offer', 'reply'),
            () => {
              spawnAgent(
                fwd.path,
                fwd.edgePath,
                '#2dd4bf',
                'DHCP Request',
                dpkt('Request', 'request'),
                () => {
                  spawnAgent(
                    back.path,
                    back.edgePath,
                    '#5ec27f',
                    'DHCP ACK',
                    dpkt('ACK', 'reply'),
                    applyLease,
                    onAbort,
                  )
                },
                onAbort,
              )
            },
            onAbort,
          )
        },
        onAbort,
      )
    },
    [spawnAgent, setNodes, notify],
  )

  // Power button (node or properties panel) toggles a device; powering a host
  // on makes it immediately broadcast its own DHCP Discover (in parallel).
  useEffect(() => {
    const handler = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id
      if (!id) return
      const node = nodesRef.current.find((n) => n.id === id)
      if (!node) return
      const d = node.data as NetworkNodeData
      const newPowered = !(d.config.powered !== false)
      const nextConfig = { ...d.config, powered: newPowered }
      setNodes((prev) =>
        prev.map((n) =>
          n.id === id ? { ...n, data: { ...(n.data as NetworkNodeData), config: nextConfig } } : n,
        ),
      )
      syncNodeConfig(id, nextConfig)
      notify(`${d.config.hostname ?? d.label} powered ${newPowered ? 'on' : 'off'}`)
      if (newPowered) {
        window.setTimeout(() => startDhcpForHost(id), 400)
      } else {
        // Powering off resets any trace highlight on its links; the rAF engine
        // drops the in-flight packets touching this node on the next frame.
        setEdges((prev) =>
          prev.map((e) =>
            e.source === id || e.target === id
              ? { ...e, data: { ...e.data, packetState: 'idle' as PacketEdgeState } }
              : e,
          ),
        )
      }
    }
    window.addEventListener('netviz:togglePower', handler)
    return () => window.removeEventListener('netviz:togglePower', handler)
  }, [startDhcpForHost, syncNodeConfig, setNodes, setEdges, notify, clearStatus])

  // Live simulation clock: keep every powered host addressed (concurrently) and
  // generate ambient traffic between hosts and services.
  const runSimTickRef = useRef<() => void>(() => {})
  runSimTickRef.current = () => {
    if (frozenRef.current) return // analyzer froze the world — emit nothing new
    const flowNodes = nodesRef.current
    const data = (n: Node<NetworkNodeData>) => n.data as NetworkNodeData
    const isOn = (n: Node<NetworkNodeData>) => isNodeOn(data(n).config)
    const ipOf = (n: Node<NetworkNodeData>) => data(n).config.interfaces?.[0]?.ipAddress ?? ''
    const nameOf = (n: Node<NetworkNodeData>) => data(n).config.hostname ?? data(n).label
    const fqdn = (n: Node<NetworkNodeData>) => `${nameOf(n).toLowerCase().replace(/\s+/g, '-')}.lan`
    const pkt = (
      s: Node<NetworkNodeData>,
      d: Node<NetworkNodeData>,
      app: AppProto,
      opts?: Parameters<typeof buildPacket>[7],
    ) => buildPacket(nameOf(s), ipOf(s), s.id, nameOf(d), ipOf(d), d.id, app, opts)
    if (flowNodes.length < 2) return
    // Graph of only powered-on, up links (off devices block traffic)
    const poweredIds = new Set(flowNodes.filter(isOn).map((n) => n.id))
    const simpleEdges = edgesRef.current
      .filter(
        (e) =>
          !isMainsLine(e) &&
          poweredIds.has(e.source) &&
          poweredIds.has(e.target) &&
          (e.data?.linkStatus ?? 'up') !== 'down',
      )
      .map((e) => ({ id: e.id, source: e.source, target: e.target }))
    if (simpleEdges.length === 0) return

    // 1) Address ALL powered hosts that still need an IP — in parallel
    flowNodes
      .filter(
        (n) => isOn(n) && isDhcpClient(data(n).type) && !data(n).config.interfaces?.[0]?.ipAddress,
      )
      .forEach((n) => startDhcpForHost(n.id))
    // Added cards ask as well, once the primary one holds an address (a virtual card waits for it).
    flowNodes
      .filter((n) => isOn(n) && isDhcpClient(data(n).type))
      .forEach((n) =>
        (data(n).config.interfaces ?? []).forEach((i, idx) => {
          if (idx > 0 && !i.ipAddress) startDhcpForHost(n.id, idx)
        }),
      )

    // 2) Ambient traffic while Live is on — only from hosts that actually hold
    //    an IP (a device without an address can't make application requests).
    if (!liveRef.current || editingRef.current) return
    const hasIp = (n: Node<NetworkNodeData>) => !!data(n).config.interfaces?.[0]?.ipAddress

    // Only real clients initiate ambient sessions. Printers, servers and
    // infrastructure are destinations — a printer never "browses".
    const clients = flowNodes.filter(
      (n) => isOn(n) && hasIp(n) && ['pc', 'phone', 'laptop', 'iot'].includes(data(n).type),
    )
    if (clients.length === 0) return
    const dnsServer = flowNodes.find((n) => isOn(n) && hasIp(n) && data(n).type === 'dns')
    const databases = flowNodes.filter((n) => isOn(n) && hasIp(n) && data(n).type === 'database')

    // What each server role actually speaks, so the label matches the device:
    // a printer gets IPP, a file server SMB, a mail server IMAP — not HTTP.
    // `group` is which "disable this protocol" toggle it falls under.
    const SERVICE: Record<
      string,
      { label: string; color: string; usesDns: boolean; appTier?: boolean; group: AmbientProtocol }
    > = {
      www: { label: 'HTTPS', color: '#38bdf8', usesDns: true, appTier: true, group: 'https' },
      server: { label: 'HTTPS', color: '#5ec27f', usesDns: true, appTier: true, group: 'https' },
      proxy: { label: 'HTTPS', color: '#bc8cff', usesDns: true, appTier: true, group: 'https' },
      api_gateway: {
        label: 'HTTPS',
        color: '#c297ff',
        usesDns: true,
        appTier: true,
        group: 'https',
      },
      load_balancer: {
        label: 'HTTPS',
        color: '#d2a8ff',
        usesDns: true,
        appTier: true,
        group: 'https',
      },
      mailserver: { label: 'IMAP', color: '#e8c15a', usesDns: false, group: 'smb' },
      fileserver: { label: 'SMB', color: '#56d4dd', usesDns: false, group: 'smb' },
      nas: { label: 'SMB', color: '#56d4dd', usesDns: false, group: 'smb' },
      storage: { label: 'SMB', color: '#56d4dd', usesDns: false, group: 'smb' },
      printer: { label: 'IPP', color: '#f0a35e', usesDns: false, group: 'smb' },
    }

    // Cap concurrent dots so large topologies don't drown in re-renders
    if (flightsRef.current.length > 30) return // cap concurrent dots

    const back = (q: { path: string[]; edgePath: string[] }) => ({
      path: [...q.path].reverse(),
      edgePath: [...q.edgePath].reverse(),
    })
    const SQL_STMTS = [
      'SELECT * FROM users WHERE id = ?',
      'SELECT token FROM sessions WHERE sid = ?',
      'UPDATE carts SET qty = ? WHERE id = ?',
      'INSERT INTO events (type, ts) VALUES (?, ?)',
      'SELECT name, price FROM products LIMIT 20',
    ]

    const vol = VOLUME[trafficVolumeRef.current]
    const burst = vol.minBurst + Math.floor(Math.random() * (vol.maxBurst - vol.minBurst + 1))
    for (let k = 0; k < burst; k++) {
      const src = clients[Math.floor(Math.random() * clients.length)]
      const srcType = data(src).type

      // Role-appropriate destination. IoT only sends telemetry to gateways/cloud.
      // Every protocol family is generated; the traffic panel filters what's shown.
      let candidates = flowNodes.filter(
        (n) => isOn(n) && hasIp(n) && n.id !== src.id && SERVICE[data(n).type],
      )
      // IoT devices publish telemetry, and only to a machine that really runs a broker (MQTT 1883 or 8883).
      // Sending MQTT to a plain web server was wrong: it never listens on that port.
      const runsBroker = (n: (typeof flowNodes)[number]) =>
        (data(n).config.services ?? []).some((x) => x.port === 1883 || x.port === 8883)
      const speaksWeb = (n: (typeof flowNodes)[number]) =>
        (data(n).config.services ?? []).some((x) => x.port === 443 || x.port === 80)
      if (srcType === 'iot') {
        // Without a broker in reach a smart device falls back to calling a web service, like a cloud API.
        const brokers = candidates.filter(runsBroker)
        candidates = brokers.length > 0 ? brokers : candidates.filter(speaksWeb)
      }
      if (candidates.length === 0) continue
      const dst = candidates[Math.floor(Math.random() * candidates.length)]
      const svc = SERVICE[data(dst).type]
      if (!svc) continue
      const mqtt = srcType === 'iot' && runsBroker(dst)
      const label = mqtt ? 'MQTT' : svc.label
      const color = mqtt ? '#7ee787' : svc.color

      const p = findPath(src.id, dst.id, simpleEdges)
      if (!p) continue
      const appProto = appFromLabel(label)

      // Backend tier: an app/web server queries a database after the request.
      const maybeBackend = () => {
        if (!svc.appTier || databases.length === 0 || Math.random() > 0.6) return
        const db = databases[Math.floor(Math.random() * databases.length)]
        if (db.id === dst.id) return
        const q = findPath(dst.id, db.id, simpleEdges)
        if (!q) return
        const stmt = SQL_STMTS[Math.floor(Math.random() * SQL_STMTS.length)]
        spawnAgent(
          q.path,
          q.edgePath,
          '#f778ba',
          'SQL',
          pkt(dst, db, 'SQL', { phase: 'request', sql: stmt }),
          () =>
            spawnAgent(
              back(q).path,
              back(q).edgePath,
              '#f778ba',
              'SQL',
              pkt(db, dst, 'SQL', {
                phase: 'reply',
                sql: `OK ${1 + Math.floor(Math.random() * 40)} rows`,
              }),
            ),
        )
      }

      // The application request/response itself.
      const sendApp = () => {
        spawnAgent(
          p.path,
          p.edgePath,
          color,
          label,
          pkt(src, dst, appProto, { phase: 'request' }),
          () => {
            const rb = back(p)
            spawnAgent(
              rb.path,
              rb.edgePath,
              color,
              label,
              pkt(dst, src, appProto, { phase: 'reply' }),
              maybeBackend,
            )
          },
        )
      }

      // Realistic TCP setup: SYN -> SYN/ACK -> ACK before the app exchange.
      const ctl = (
        s: Node<NetworkNodeData>,
        d: Node<NetworkNodeData>,
        flags: 'SYN' | 'SYN, ACK' | 'ACK',
      ) => buildTcp(nameOf(s), ipOf(s), s.id, nameOf(d), ipOf(d), d.id, flags, appProto)
      const doApp = () => {
        if (Math.random() < 0.65) {
          const rb = back(p)
          spawnAgent(p.path, p.edgePath, '#a29f94', 'SYN', ctl(src, dst, 'SYN'), () =>
            spawnAgent(rb.path, rb.edgePath, '#a29f94', 'SYN, ACK', ctl(dst, src, 'SYN, ACK'), () =>
              spawnAgent(p.path, p.edgePath, '#a29f94', 'ACK', ctl(src, dst, 'ACK'), sendApp),
            ),
          )
        } else sendApp()
      }

      // ARP resolves the next hop's MAC on the local segment before first contact.
      const startSession = () => {
        const nbId = p.path[1]
        const nb = nbId ? flowNodes.find((n) => n.id === nbId) : undefined
        if (nb && Math.random() < 0.25) {
          const seg = [src.id, nb.id],
            segE = [p.edgePath[0]]
          spawnAgent(
            seg,
            segE,
            '#f0883e',
            'ARP',
            buildArp(nameOf(src), ipOf(src), src.id, nameOf(nb), ipOf(nb), nb.id, true),
            () =>
              spawnAgent(
                [nb.id, src.id],
                segE,
                '#f0883e',
                'ARP',
                buildArp(nameOf(nb), ipOf(nb), nb.id, nameOf(src), ipOf(src), src.id, false),
                doApp,
              ),
          )
        } else doApp()
      }

      // DNS name resolution precedes web/app connections only (file/print/mail
      // to a known local server don't trigger a fresh lookup every time).
      if (svc.usesDns && dnsServer && dnsServer.id !== dst.id && Math.random() < 0.6) {
        const dq = findPath(src.id, dnsServer.id, simpleEdges)
        if (dq) {
          spawnAgent(
            dq.path,
            dq.edgePath,
            '#a371f7',
            'DNS query',
            pkt(src, dnsServer, 'DNS', { phase: 'request', query: fqdn(dst), answer: ipOf(dst) }),
            () => {
              spawnAgent(
                back(dq).path,
                back(dq).edgePath,
                '#a371f7',
                'DNS reply',
                pkt(dnsServer!, src, 'DNS', {
                  phase: 'reply',
                  query: fqdn(dst),
                  answer: ipOf(dst),
                }),
                startSession,
              )
            },
          )
          continue
        }
      }
      startSession()
    }

    // Occasional ambient ICMP — any two addressed, powered hosts, independent
    // of the client/service roles above (a PC pinging a switch's management IP,
    // a server pinging the gateway, etc.). Hidden by default via the traffic panel.
    if (flightsRef.current.length <= 30 && Math.random() < 0.35) {
      const pingable = flowNodes.filter((n) => isOn(n) && hasIp(n))
      if (pingable.length >= 2) {
        const pSrc = pingable[Math.floor(Math.random() * pingable.length)]
        const pTargets = pingable.filter((n) => n.id !== pSrc.id)
        const pDst = pTargets[Math.floor(Math.random() * pTargets.length)]
        const pp = findPath(pSrc.id, pDst.id, simpleEdges)
        if (pp) {
          spawnAgent(
            pp.path,
            pp.edgePath,
            '#79c0ff',
            'ICMP',
            pkt(pSrc, pDst, 'ICMP', { phase: 'request' }),
            () => {
              const rb = back(pp)
              spawnAgent(
                rb.path,
                rb.edgePath,
                '#79c0ff',
                'ICMP',
                pkt(pDst, pSrc, 'ICMP', { phase: 'reply' }),
              )
            },
          )
        }
      }
    }
  }

  // Self-rescheduling with jittered delays (rather than a fixed-period
  // setInterval) so ambient traffic feels organic instead of metronomic; the
  // delay range comes from the current volume level on every tick.
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      const { minMs, maxMs } = VOLUME[trafficVolumeRef.current]
      timer = setTimeout(
        () => {
          if (cancelled) return
          runSimTickRef.current()
          schedule()
        },
        minMs + Math.random() * (maxMs - minMs),
      )
    }
    schedule()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [trafficVolumeRef])

  // ── Node/edge management ────────────────────────────────────────────────────
  // A link with a power device on either end is a power line, not a data cable.
  const linkMedium = useCallback((c: Connection): 'data' | 'power' => {
    const typeOf = (id: string | null) =>
      (nodesRef.current.find((n) => n.id === id)?.data as NetworkNodeData | undefined)?.type
    return isPowerType(typeOf(c.source) ?? '') || isPowerType(typeOf(c.target) ?? '')
      ? 'power'
      : 'data'
  }, [])

  const onConnect = useCallback(
    (connection: Connection) => {
      pushHistory()
      const newEdge: Edge<PacketEdgeData> = {
        ...connection,
        id: `e-${Date.now()}`,
        type: 'packet',
        data: { packetState: 'idle', linkStatus: 'up', medium: linkMedium(connection) },
      }
      setEdges((eds) => addEdge(newEdge, eds))
      // Select the fresh link so the user can name it right away
      setSelectedNodeId(null)
      setSelectedEdgeId(newEdge.id)
    },
    [setEdges, pushHistory, setSelectedNodeId, setSelectedEdgeId, linkMedium],
  )

  const onConnectStart = useCallback((_: unknown, params: OnConnectStartParams) => {
    connectingNodeId.current = params.nodeId
  }, [])

  // Snapshot before a drag so undo restores the previous position
  const onNodeDragStart = useCallback(() => pushHistory(), [pushHistory])

  // Shared by pointer drag-and-drop and the keyboard/click fallback below —
  // both need the exact same freshly-configured node, just placed differently.
  const addNodeOfType = useCallback(
    (type: NodeType, position: { x: number; y: number }) => {
      pushHistory()
      const id = `${type}-${++nodeCounter}`
      const label = `${type.charAt(0).toUpperCase() + type.slice(1)}-${nodeCounter}`
      const noIface = type === 'cloud' || type === 'www'
      const config: NetworkNodeConfig = {
        hostname: label,
        description: '',
        interfaces: noIface
          ? []
          : [
              {
                name: 'eth0',
                ipAddress: '',
                subnetMask: '255.255.255.0',
                status: 'up',
                speed: '1 Gbps',
              },
            ],
        routingTable: ['router', 'firewall', 'server'].includes(type) ? [] : undefined,
        firewallRules: ['router', 'firewall'].includes(type) ? [] : undefined,
        dhcp:
          type === 'dhcp'
            ? {
                enabled: true,
                poolStart: '192.168.1.100',
                poolEnd: '192.168.1.200',
                subnetMask: '255.255.255.0',
                gateway: '192.168.1.1',
                dnsServers: '8.8.8.8, 1.1.1.1',
                leaseHours: 24,
              }
            : undefined,
        dns:
          type === 'dns' || type === 'www'
            ? { enabled: true, forwarders: '8.8.8.8, 1.1.1.1', records: [] }
            : undefined,
        services:
          type === 'server'
            ? [
                {
                  id: `svc-${id}-80`,
                  name: 'HTTP',
                  port: 80,
                  protocol: 'tcp' as const,
                  enabled: true,
                },
                {
                  id: `svc-${id}-22`,
                  name: 'SSH',
                  port: 22,
                  protocol: 'tcp' as const,
                  enabled: true,
                },
              ]
            : type === 'www'
              ? [
                  {
                    id: `svc-${id}-443`,
                    name: 'HTTPS',
                    port: 443,
                    protocol: 'tcp' as const,
                    enabled: true,
                  },
                ]
              : type === 'dns'
                ? [
                    {
                      id: `svc-${id}-53`,
                      name: 'DNS',
                      port: 53,
                      protocol: 'udp' as const,
                      enabled: true,
                    },
                  ]
                : undefined,
        webPage:
          type === 'server' || type === 'www'
            ? { title: `${label} home page`, body: '<h1>It works!</h1>' }
            : undefined,
        powered: false, // new devices start powered off — turn on to join the network
      }
      setNodes((nds) => [
        ...nds,
        {
          id,
          type,
          position,
          data: { type, label, highlight: 'none', config },
        },
      ])
      notify(`Added ${label} — power it on to join the network`)
    },
    [setNodes, pushHistory, notify],
  )

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault()
      const type = event.dataTransfer.getData('application/reactflow') as NodeType
      if (!type || !reactFlowWrapper.current) return
      // The canvas is panned and zoomed, so screen pixels must go through the flow's own transform; the node is
      // centred on the cursor (a card is about 150 x 80 flow units).
      const at = flowRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY })
      if (!at) return
      addNodeOfType(type, { x: at.x - 75, y: at.y - 40 })
    },
    [addNodeOfType],
  )

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }, [])

  const onDragStart = useCallback((event: React.DragEvent, type: NodeType) => {
    event.dataTransfer.setData('application/reactflow', type)
    event.dataTransfer.effectAllowed = 'move'
  }, [])

  // Keyboard/click fallback for the palette — dragging is the primary path,
  // but Enter/Space on a focused palette entry must work too, or adding a
  // device to the canvas is entirely impossible for keyboard-only users
  // (WCAG 2.1.1). Places the node at the current viewport center with a
  // small cascade so repeated adds don't stack exactly on top of each other.
  const keyboardAddCounter = useRef(0)
  const onPaletteActivate = useCallback(
    (type: NodeType) => {
      if (!reactFlowWrapper.current) return
      // Same rect-relative convention onDrop uses above (no zoom/pan
      // transform) — keeps a keyboard add land in the same spot a pointer
      // drop to the canvas center would.
      const rect = reactFlowWrapper.current.getBoundingClientRect()
      const offset = (keyboardAddCounter.current++ % 6) * 24
      const at = flowRef.current?.screenToFlowPosition({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      })
      if (!at) return
      addNodeOfType(type, { x: at.x - 75 + offset, y: at.y - 40 + offset })
    },
    [addNodeOfType],
  )

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (traceResult) clearTrace()
      setSelectedEdgeId(null)
      setSelectedNodeId(node.id)
    },
    [traceResult, clearTrace, setSelectedEdgeId, setSelectedNodeId],
  )

  // React Flow selects a focused device on Enter but never calls onNodeClick, so the settings stayed shut.
  const onCanvasKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const node = e.target as HTMLElement
      const id = node.dataset.id
      if ((e.key !== 'Enter' && e.key !== ' ') || !id || !node.classList.contains('react-flow__node')) return
      if (traceResult) clearTrace()
      setSelectedEdgeId(null)
      setSelectedNodeId(id)
      // The settings come after the whole canvas in tab order; take the focus there.
      setTimeout(() => document.querySelector<HTMLElement>('[data-inspector] button, [data-inspector] input')?.focus(), 80)
    },
    [traceResult, clearTrace, setSelectedEdgeId, setSelectedNodeId],
  )

  const onEdgeClick = useCallback(
    (_: React.MouseEvent, edge: Edge) => {
      if (traceResult) clearTrace()
      setSelectedNodeId(null)
      setSelectedEdgeId(edge.id)
    },
    [traceResult, clearTrace, setSelectedNodeId, setSelectedEdgeId],
  )

  // Deleting with the keyboard goes through React Flow, which removes whatever is selected (several devices and
  // links at once too). The snapshot first keeps it undoable, like the Delete button.
  const onBeforeDelete = useCallback(async () => {
    pushHistory()
    return true
  }, [pushHistory])

  const onElementsDeleted = useCallback(() => {
    setSelectedNodeId(null)
    setSelectedEdgeId(null)
  }, [setSelectedNodeId, setSelectedEdgeId])

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null)
    setSelectedEdgeId(null)
  }, [setSelectedNodeId, setSelectedEdgeId])

  // ── Edge (link) editing ──────────────────────────────────────────────────
  // The rAF engine reads each link's latency/bandwidth/status every frame, so a
  // change here retimes packets crossing it instantly (or drops them if it goes
  // down) with no extra bookkeeping.
  const handleEdgeDataChange = useCallback(
    (edgeId: string, partial: Partial<PacketEdgeData>) => {
      setEdges((prev) =>
        prev.map((e) => (e.id === edgeId ? { ...e, data: { ...e.data, ...partial } } : e)),
      )
    },
    [setEdges],
  )

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      pushHistory()
      setEdges((prev) => prev.filter((e) => e.id !== edgeId))
      setSelectedEdgeId(null)
    },
    [setEdges, pushHistory, setSelectedEdgeId],
  )

  // ── PropertiesPanel onChange ─────────────────────────────────────────────
  const handleNodeConfigChange = useCallback(
    (nodeId: string, config: NetworkNodeConfig) => {
      setNodes((prev) =>
        prev.map((n) =>
          n.id !== nodeId
            ? n
            : {
                ...n,
                data: { ...(n.data as NetworkNodeData), config },
              },
        ),
      )
      // Persist to backend in the background (404-safe for unsaved local nodes)
      syncNodeConfig(nodeId, config)
    },
    [syncNodeConfig, setNodes],
  )

  // ── Connect two private networks: configure a router<->router edge as a WAN
  //    site-link (assign a /30, install cross static routes between the LANs). ──
  const configureWanLink = useCallback(
    (edgeId: string) => {
      const data = (n: Node<NetworkNodeData>) => n.data as NetworkNodeData
      const wanEdge = edgesRef.current.find((e) => e.id === edgeId)
      if (!wanEdge) return
      const aNode = nodesRef.current.find((n) => n.id === wanEdge.source)
      const bNode = nodesRef.current.find((n) => n.id === wanEdge.target)
      if (!aNode || !bNode) return
      const isRouter = (n: Node<NetworkNodeData>) => ['router', 'l3switch'].includes(data(n).type)
      if (!isRouter(aNode) || !isRouter(bNode)) {
        notify('WAN link needs a router (or L3 switch) on both ends', 'error')
        setTimeout(() => clearStatus(), 2500)
        return
      }

      const priv = (ip?: string) =>
        !!ip &&
        (ip.startsWith('10.') || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || ip.startsWith('192.168.'))
      const prefixOf = (i?: NetworkInterface) => {
        if (i?.cidr) {
          const p = parseInt(i.cidr.replace('/', ''), 10)
          if (!isNaN(p)) return p
        }
        if (i?.subnetMask) return maskToCidr(i.subnetMask)
        return 24
      }
      const maskInt = (p: number) => (p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0)
      const maskStr = (p: number) => intToIp(maskInt(p))
      const netStr = (ip: string, p: number) => intToIp((ipToInt(ip) & maskInt(p)) >>> 0)

      // Subnets a router serves = private subnets of IP-bearing devices reachable
      // from it WITHOUT crossing the WAN edge.
      const simpleEdges = edgesRef.current
        .filter((e) => e.id !== edgeId && !isMainsLine(e))
        .map((e) => ({ source: e.source, target: e.target }))
      type Sub = { net: string; mask: string }
      const lanSubnets = (routerId: string): Sub[] => {
        const out = new Map<string, Sub>()
        for (const id of reachableFrom(routerId, simpleEdges)) {
          const n = nodesRef.current.find((x) => x.id === id)
          const iface = n && data(n).config.interfaces?.[0]
          const ip = iface?.ipAddress
          if (!priv(ip)) continue
          const prefix = prefixOf(iface || undefined)
          out.set(`${netStr(ip!, prefix)}/${prefix}`, {
            net: netStr(ip!, prefix),
            mask: maskStr(prefix),
          })
        }
        return [...out.values()]
      }
      const aLans = lanSubnets(aNode.id)
      const bLans = lanSubnets(bNode.id)
      if (aLans.length === 0 || bLans.length === 0) {
        notify('Power on / address the hosts on both sides first (no subnets found)', 'warn')
        setTimeout(() => clearStatus(), 3500)
        return
      }

      // Pick a free /30 for the WAN point-to-point link.
      const used = new Set<string>()
      nodesRef.current.forEach((n) =>
        data(n).config.interfaces?.forEach((i) => i.ipAddress && used.add(i.ipAddress)),
      )
      let base = ipToInt('172.16.255.0')
      for (let k = 0; k < 64; k++) {
        if (!used.has(intToIp(base + 1)) && !used.has(intToIp(base + 2))) break
        base += 4
      }
      const aWan = intToIp(base + 1),
        bWan = intToIp(base + 2)

      const buildConfig = (
        node: Node<NetworkNodeData>,
        selfLans: Sub[],
        peerLans: Sub[],
        selfWan: string,
        peerWan: string,
      ): NetworkNodeConfig => {
        const cfg = data(node).config
        const wanIface: NetworkInterface = {
          name: 'WAN',
          ipAddress: selfWan,
          subnetMask: '255.255.255.252',
          cidr: '/30',
          status: 'up',
          description: 'WAN site-link',
        }
        const interfaces = [...(cfg.interfaces ?? []).filter((i) => i.name !== 'WAN'), wanIface]
        const routes: RoutingTableEntry[] = [...(cfg.routingTable ?? [])]
        const add = (r: RoutingTableEntry) => {
          if (!routes.some((x) => x.destination === r.destination && x.mask === r.mask))
            routes.push(r)
        }
        add({
          id: crypto.randomUUID(),
          destination: netStr(selfWan, 30),
          mask: '255.255.255.252',
          gateway: '0.0.0.0',
          interface: 'WAN',
          metric: 0,
          type: 'connected',
        })
        selfLans.forEach((s) =>
          add({
            id: crypto.randomUUID(),
            destination: s.net,
            mask: s.mask,
            gateway: '0.0.0.0',
            interface: 'LAN',
            metric: 0,
            type: 'connected',
          }),
        )
        peerLans.forEach((s) =>
          add({
            id: crypto.randomUUID(),
            destination: s.net,
            mask: s.mask,
            gateway: peerWan,
            interface: 'WAN',
            metric: 1,
            type: 'static',
          }),
        )
        return { ...cfg, interfaces, routingTable: routes }
      }

      pushHistory()
      handleNodeConfigChange(aNode.id, buildConfig(aNode, aLans, bLans, aWan, bWan))
      handleNodeConfigChange(bNode.id, buildConfig(bNode, bLans, aLans, bWan, aWan))
      handleEdgeDataChange(edgeId, { edgeLabel: 'WAN link', bandwidth: '100 Mbps', latencyMs: 10 })
      notify(
        `WAN link up: ${aLans.length} <-> ${bLans.length} subnet(s) routed (static routes added)`,
        'success',
      )
      setTimeout(() => clearStatus(), 3500)
    },
    [handleNodeConfigChange, handleEdgeDataChange, pushHistory, notify, clearStatus],
  )

  // ── Save/Delete/Reset ────────────────────────────────────────────────────
  // Signed in: the network goes to the account. Not signed in: it stays in this browser (localStorage), because the
  // server's anonymous workspace is one shared "local" owner and a visitor's network is nobody else's business.
  const handleSave = useCallback(async () => {
    if (saveState === 'saving') return
    if (sandboxRef.current) {
      notify('This network is borrowed. Choose "Keep as mine" first, or leave it.', 'warn')
      return
    }
    if (user && !topology) return
    setSaving(true)
    setSaveState('saving')
    try {
      if (user) {
        const updatedNodes = nodes.map((n) => {
          const d = n.data as NetworkNodeData
          return {
            id: n.id,
            type: d.type,
            label: d.label,
            position: n.position,
            config: stripRuntime(d.config),
          }
        })
        const updatedEdges = edges.map(toNetEdge)
        await networkApi.update(topology!.id, {
          nodes: updatedNodes,
          edges: updatedEdges,
          difficulty,
        })
        notify('Saved', 'success')
      } else {
        localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(serializeTopology()))
        notify('Saved in this browser', 'success')
      }
      setSaveState('saved')
      setTimeout(() => clearStatus(), 2000)
      if (savedTimer.current) clearTimeout(savedTimer.current)
      savedTimer.current = setTimeout(() => setSaveState('idle'), SAVED_FLASH_MS)
    } catch {
      setSaveState('failed')
      notify(
        user ? 'Save failed' : 'Could not save in this browser (storage is full or blocked)',
        'error',
      )
    } finally {
      setSaving(false)
    }
  }, [
    user,
    topology,
    nodes,
    edges,
    difficulty,
    saveState,
    setSaving,
    notify,
    clearStatus,
    serializeTopology,
  ])
  // Ctrl/Cmd+S reaches the latest handler without re-binding the key listener on every change.
  saveRef.current = handleSave

  const handleDeleteSelected = useCallback(() => {
    if (!selectedNodeId) return
    pushHistory()
    setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId))
    setEdges((prev) =>
      prev.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId),
    )
    setSelectedNodeId(null)
  }, [selectedNodeId, setNodes, setEdges, pushHistory, setSelectedNodeId])

  const handleReset = useCallback(() => {
    pushHistory()
    try {
      localStorage.removeItem(AUTOSAVE_KEY)
    } catch {
      /* ignore */
    }
    networkApi
      .getDefault()
      .then(({ data }) => {
        setTopology(data)
        setNodes(data.nodes.map(toFlowNode))
        setEdges(toFlowEdges(data.edges))
        clearTrace()
      })
      .catch(() => {})
  }, [setNodes, setEdges, clearTrace, pushHistory, setTopology])

  // Blank slate for the guided build exercise
  const handleClearCanvas = useCallback(() => {
    pushHistory()
    clearTrace()
    setSelectedNodeId(null)
    setSelectedEdgeId(null)
    setNodes([])
    setEdges([])
    notify('Canvas cleared — build away!')
  }, [setNodes, setEdges, clearTrace, pushHistory, setSelectedNodeId, setSelectedEdgeId, notify])

  const [showExamples, setShowExamples] = useState(false)
  const [showTickets, setShowTickets] = useState(false)
  const [showShare, setShowShare] = useState(false)
  const [terminalId, setTerminalId] = useState<string | null>(null)
  // The computer whose screen is open.
  const [desktopId, setDesktopId] = useState<string | null>(null)
  const openDesktop = useCallback(
    (nodeId: string) => {
      clearTrace()
      setTerminalId(null)
      setSelectedNodeId(null)
      setSelectedEdgeId(null)
      setDesktopId(nodeId)
    },
    [clearTrace, setSelectedNodeId, setSelectedEdgeId],
  )
  const sessions = useRef(new Map<string, Session>())
  const [checking, setChecking] = useState(false)
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null)
  useEffect(() => {
    frameNetworkRef.current = frameNetwork
  }, [frameNetwork])

  // The network as it stands on the canvas, for the stateless simulation endpoints.
  const networkPayload = useCallback(
    () => ({
      nodes: serializeTopology().nodes,
      edges: serializeTopology().edges,
      unpoweredNodeIds: nodesRef.current.filter((n) => (n.data as NetworkNodeData).config.gridOff).map((n) => n.id),
    }),
    [serializeTopology],
  )

  const animateShell = useCallback(
    (flight: ShellFlight) =>
      new Promise<void>((resolve) => {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return resolve()
        const color = !flight.ok || flight.kind === 'error' ? '#ef6b5f' : flight.kind === 'arp' ? '#e0b040' : flight.kind === 'reply' ? '#5ec27f' : '#7fd1ae'
        // A paused canvas would never finish the packet; the terminal must not hang on it.
        const fallback = setTimeout(resolve, 6000)
        const done = () => {
          clearTimeout(fallback)
          resolve()
        }
        spawnAgent(flight.path, flight.edgePath, color, flight.label, undefined, done, done)
        const launched = flightsRef.current.at(-1)
        if (launched) launched.family = undefined
      }),
    [spawnAgent],
  )

  const openTerminal = useCallback(
    (nodeId: string) => {
      clearTrace()
      setSelectedNodeId(null)
      setSelectedEdgeId(null)
      setTerminalId(nodeId)
      // Frame the device and its neighbourhood in the part of the canvas the terminal leaves free.
      const near = new Set([nodeId])
      for (let hop = 0; hop < 3; hop++) {
        for (const e of edgesRef.current) {
          if (near.has(e.source)) near.add(e.target)
          else if (near.has(e.target)) near.add(e.source)
        }
      }
      void flowRef.current?.fitView({ nodes: [...near].map((id) => ({ id })), padding: window.matchMedia('(max-height: 500px)').matches
          ? { left: '2%', right: '62%', y: '6%' }
          : { top: '12%', bottom: '50%', x: '4%' }, maxZoom: 1, duration: 300 })
    },
    [clearTrace, setSelectedNodeId, setSelectedEdgeId],
  )

  const openTicket = useCallback(
    (key: string) => {
      simulate
        .openChallenge(key)
        .then(({ data }) => {
          clearTrace()
          // A notice about the visitor's own network would read as part of the ticket.
          clearStatus()
          setTerminalId(null)
          setDesktopId(null)
          sessions.current.clear()
          setCheckResult(null)
          setShowTickets(false)
          enter({
            kind: 'challenge', key, name: data.name, story: data.story, goals: data.goals as unknown as string[],
            startedAt: Date.now() - data.run.elapsedMs, solvedMs: data.run.ms ?? undefined,
          })
          applyTopology(data)
          setDifficultyState('standard')
          bumpNodeCounter(data.nodes)
          fitBelowTicket()
        })
        .catch(() => notify('The ticket could not be loaded', 'error'))
    },
    [clearTrace, enter, applyTopology, notify, clearStatus],
  )

  // Arriving from the home page or "My network". Waits until a ticket kept over a reload has been restored.
  useEffect(() => {
    if (!loaded) return
    const timer = setTimeout(() => {
      const wanted = new URLSearchParams(window.location.search).get('ticket')
      if (wanted) {
        history.replaceState(history.state, '', window.location.pathname)
        const current = sandboxRef.current
        if (current?.kind !== 'challenge' || current.key !== wanted) openTicket(wanted)
        return
      }
      const own = readHandoff()
      if (!own) return
      enter({ kind: 'shared', name: 'My network', note: 'From your home network page. Your own canvas is untouched.' })
      applyTopology(own)
      bumpNodeCounter(own.nodes)
      setTimeout(() => frameNetworkRef.current(500), 80)
    }, 250)
    return () => clearTimeout(timer)
  }, [loaded, openTicket, enter, applyTopology, sandboxRef])

  const checkTicket = useCallback(() => {
    const current = sandboxRef.current
    if (current?.kind !== 'challenge') return
    setChecking(true)
    simulate
      .check(current.key, networkPayload())
      .then(({ data }) => {
        setCheckResult(data)
        if (data.solved) markSolved(current.key)
      })
      .catch(() => notify('The check could not run', 'error'))
      .finally(() => setChecking(false))
  }, [networkPayload, notify])

  const closeSandbox = useCallback(
    (how: () => void) => {
      clearTrace()
      setTerminalId(null)
      sessions.current.clear()
      setCheckResult(null)
      setSelectedNodeId(null)
      setSelectedEdgeId(null)
      how()
      setTimeout(() => frameNetworkRef.current(500), 80)
    },
    [clearTrace, setSelectedNodeId, setSelectedEdgeId],
  )
  // Replaces the canvas with a ready-made network; pushHistory first so Undo brings the previous one back.
  const handleLoadExample = useCallback(
    (example: ExampleInfo) => {
      networkApi
        .example(example.key)
        .then(({ data }) => {
          pushHistory()
          clearTrace()
          setSelectedNodeId(null)
          setSelectedEdgeId(null)
          setNodes(data.nodes.map(toFlowNode))
          setEdges(toFlowEdges(data.edges))
          setShowExamples(false)
          notify(`Loaded "${example.name}"`, 'success')
          setTimeout(() => clearStatus(), 2500)
          // Give the new nodes one frame to be measured before framing them.
          setTimeout(() => frameNetwork(500), 80)
        })
        .catch(() => notify('The example could not be loaded', 'error'))
    },
    [
      frameNetwork,
      pushHistory,
      clearTrace,
      setNodes,
      setEdges,
      setSelectedNodeId,
      setSelectedEdgeId,
      notify,
      clearStatus,
    ],
  )

  const handleStartBuild = useCallback(() => {
    setShowTutorial(false)
    setGuidedActive(true)
  }, [setShowTutorial, setGuidedActive])

  // Compute net nodes for PacketSender and PropertiesPanel
  const allNetNodes = nodes.map((n) => {
    const d = n.data as NetworkNodeData
    return { id: n.id, type: d.type, label: d.label, position: n.position, config: d.config }
  })

  const selectedNode = selectedNodeId
    ? (allNetNodes.find((n) => n.id === selectedNodeId) ?? null)
    : null

  const selectedEdge = selectedEdgeId ? (edges.find((e) => e.id === selectedEdgeId) ?? null) : null

  const nodeName = useCallback(
    (nid: string) => {
      const n = allNetNodes.find((x) => x.id === nid)
      return n?.config.hostname ?? n?.label ?? nid
    },
    [allNetNodes],
  )

  const desktop = desktopId ? allNetNodes.find((n) => n.id === desktopId) : undefined
  // What the open computer is plugged into, and which Wi-Fi networks reach it.
  const desktopLink = (client: (typeof allNetNodes)[number]) => {
    const flow = allNetNodes.map((n) => ({ ...n, name: n.config.hostname || n.label }))
    const cabled = wiredIds(flow, edges)
    const wired = cabled.has(client.id)
    const joined = edges.find((e) => (e.data as PacketEdgeData | undefined)?.medium === 'wireless' && e.target === client.id)
    const links = computeWifiLinks(flow, cabled)
    return {
      wired,
      ssid: flow.find((n) => n.id === joined?.source)?.name,
      visible: networksAt(flow, links, flow.find((n) => n.id === client.id)!),
    }
  }
  // Web servers in the drawing, by their DNS name where one points at them.
  const webSites = () =>
    allNetNodes.flatMap((n) => {
      const ip = n.config.interfaces?.find((i) => i.ipAddress)?.ipAddress
      if (!ip || !n.config.services?.some((s) => s.enabled && [80, 443].includes(s.port))) return []
      const record = allNetNodes.flatMap((d) => d.config.dns?.records ?? []).find((r) => r.type === 'A' && r.value === ip)
      const tls = n.config.services.some((s) => s.enabled && s.port === 443) && !n.config.services.some((s) => s.enabled && s.port === 80)
      return [{ label: n.config.webPage?.title || n.config.hostname || n.label, address: `${tls ? 'https://' : ''}${record?.hostname ?? ip}` }]
    })

  return (
    <PowerContext.Provider value={powerReport}>
      {/* A landscape phone cannot hold the toolbars and a usable canvas at once, so there the page scrolls. */}
      <div className="flex flex-col h-full overflow-hidden [@media(max-height:500px)]:overflow-y-auto">
        <BuilderToolbar
          topology={topology}
          status={status}
          user={user}
          selectedNode={selectedNode}
          ambient={ambient}
          analyzer={analyzer}
          canUndo={historyRef.current.past.length > 0}
          canRedo={historyRef.current.future.length > 0}
          undo={undo}
          redo={redo}
          liveMode={liveMode}
          setLiveMode={setLiveMode}
          difficulty={difficulty}
          setDifficulty={handleDifficulty}
          viewMode={viewMode}
          setViewMode={setViewMode}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
          saveState={saveState}
          handleSave={handleSave}
          handleDeleteSelected={handleDeleteSelected}
          handleReset={handleReset}
          handleStartBuild={handleStartBuild}
          guidedActive={guidedActive}
          showValidation={showValidation}
          showState={showState}
          showVersions={showVersions}
          setShowValidation={setShowValidation}
          setShowState={setShowState}
          setShowVersions={setShowVersions}
          setShowTutorial={setShowTutorial}
          setShowExamples={setShowExamples}
          onOpenTickets={() => setShowTickets(true)}
          onOpenOwnNetwork={() => navigate('/my-network')}
          onShare={() => setShowShare(true)}
        />

        {/* Packet Sender toolbar */}
        <PacketSender
          nodes={allNetNodes}
          topologyId={topology?.id}
          unsaved={!!sandbox}
          currentEdges={edges}
          forceOpen={showTutorial || guidedActive}
          onTraceResult={handleTraceResult}
          onClear={clearTrace}
          animSpeed={animSpeed}
          isPaused={isPaused}
          isAnimating={isAnimating}
          onSpeedChange={handleSpeedChange}
          onPauseToggle={handlePauseToggle}
        />

        {/* Main area */}
        <div className="flex flex-1 overflow-hidden [@media(max-height:500px)]:min-h-[240px] [@media(max-height:500px)]:shrink-0">
          {/* Palette: static column on `md`+, a toggleable drawer over the canvas below it */}
          <div className="hidden md:block md:w-52 md:shrink-0">
            <NodePalette
              onDragStart={onDragStart}
              onActivate={onPaletteActivate}
              showPower={difficulty === 'realistic'}
            />
          </div>

          {/* Canvas */}
          <div ref={reactFlowWrapper} data-tour="canvas" className="flex-1 relative">
            {/* Mobile-only palette toggle */}
            <button
              onClick={() => setPaletteOpen((v) => !v)}
              title="Toggle device palette"
              className="md:hidden absolute top-3 left-3 z-30 glass rounded-md p-3 shadow-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              <PanelLeft size={16} />
            </button>

            {/* Mobile palette drawer + backdrop */}
            {paletteOpen && (
              <div
                onClick={() => setPaletteOpen(false)}
                aria-hidden="true"
                className="md:hidden absolute inset-0 z-30 bg-black/40"
              />
            )}
            <div
              className={[
                'md:hidden absolute inset-y-0 left-0 z-40 w-52 max-w-[70vw] transform transition-transform duration-200',
                paletteOpen ? 'translate-x-0' : '-translate-x-full',
              ].join(' ')}
            >
              <NodePalette
                onDragStart={onDragStart}
                onActivate={onPaletteActivate}
                showPower={difficulty === 'realistic'}
              />
            </div>

            {viewMode === '3d' && (
              <div className="absolute inset-0 z-20 bg-[var(--bg-950)]">
                <Suspense fallback={null}>
                  <Network3DView
                    nodes={
                      difficulty === 'realistic'
                        ? allNetNodes
                        : allNetNodes.filter((n) => !isPowerType(n.type))
                    }
                    edges={shownEdges.filter((e) => !e.hidden).map(toNetEdge)}
                    power={powerReport}
                    live={live3d}
                    selectedId={selectedNodeId}
                    onSelect={(id) => {
                      if (traceResult) clearTrace()
                      setSelectedEdgeId(null)
                      setSelectedNodeId(id)
                    }}
                  />
                </Suspense>
              </div>
            )}
            {powerReport && (
              <PowerSummary report={powerReport} nodes={allNetNodes} onAddGrid={addPowerGrid} />
            )}

            <ReactFlow
              nodes={shownNodes}
              edges={shownEdges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onConnectStart={onConnectStart}
              // React Flow only knows Backspace by default, which is not what "Entf" sends: that key is "Delete".
              deleteKeyCode={['Backspace', 'Delete']}
              onBeforeDelete={onBeforeDelete}
              onNodesDelete={onElementsDeleted}
              onEdgesDelete={onElementsDeleted}
              onNodeDragStart={onNodeDragStart}
              onNodeClick={onNodeClick}
              onKeyDown={onCanvasKeyDown}
              onEdgeClick={onEdgeClick}
              onPaneClick={onPaneClick}
              onDrop={onDrop}
              onDragOver={onDragOver}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              connectionMode={ConnectionMode.Loose}
              defaultEdgeOptions={{ type: 'packet', data: { packetState: 'idle' } }}
              onInit={(instance) => {
                flowRef.current = instance
              }}
              fitView
              fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
              minZoom={0.1}
              maxZoom={3}
            >
              {/* Graph paper: a fine dot every 20px, and a faint rule every 100px so distances can be judged. */}
              <Background
                id="fine"
                variant={BackgroundVariant.Dots}
                color="#2a302b"
                gap={20}
                size={1.1}
              />
              <Background
                id="coarse"
                variant={BackgroundVariant.Lines}
                color="#1a1e1b"
                gap={100}
                lineWidth={1}
              />
              <Controls showInteractive={false} />
              <MiniMap
                className="!hidden sm:!block"
                style={{ width: 132, height: 84 }}
                maskColor="rgba(15, 17, 16, 0.72)"
                nodeColor={(n) => meta(n.type ?? '').color}
                nodeStrokeWidth={0}
                pannable
              />
              <PacketFlightLayer
                flights={flightsRef.current}
                version={flightVersion}
                enabled={terminalId ? NO_AMBIENT : enabledProtocols}
              />
            </ReactFlow>

            {/* Result overlay — shown when animation finishes */}
            {traceResult && !isAnimating && (
              <ResultOverlay result={traceResult} onClose={clearTrace} />
            )}

            {/* Guided hands-on build exercise (floats over the canvas) */}
            <GuidedBuild
              active={guidedActive}
              nodes={allNetNodes}
              edges={edges.map((e) => ({ source: e.source, target: e.target }))}
              onClearCanvas={handleClearCanvas}
              onClose={() => setGuidedActive(false)}
            />

            {/* Design-validation "problems" panel */}
            {showValidation && !sandbox && (
              <ValidationPanel
                topologyId={topology?.id}
                onClose={() => setShowValidation(false)}
                onFocus={(nodeId, edgeId) => {
                  if (edgeId) {
                    setSelectedNodeId(null)
                    setSelectedEdgeId(edgeId)
                  } else if (nodeId) {
                    setSelectedEdgeId(null)
                    setSelectedNodeId(nodeId)
                  }
                }}
              />
            )}

            {/* Per-device control-plane / operational state */}
            {showState && !sandbox && (
              <DeviceStatePanel
                topologyId={topology?.id}
                nodeId={selectedNodeId}
                onClose={() => setShowState(false)}
              />
            )}

            {showExamples && (
              <ExamplesDialog onLoad={handleLoadExample} onClose={() => setShowExamples(false)} />
            )}

            {!settled && (
              <div role="status" className="absolute inset-0 z-40 grid place-items-center bg-[var(--bg-950)]">
                <span className="flex items-center gap-2 font-mono text-xs text-[var(--text-muted)]">
                  <Loader2 size={16} className="animate-spin text-[var(--accent)] motion-reduce:animate-none" aria-hidden="true" />
                  Loading your network
                </span>
              </div>
            )}

            {sandbox && (
              <SandboxBar
                key={sandbox.kind === 'challenge' ? sandbox.key : 'shared'}
                sandbox={sandbox}
                checking={checking}
                compact={!!terminalId}
                result={checkResult}
                onCheck={checkTicket}
                onRestart={() => sandbox.kind === 'challenge' && openTicket(sandbox.key)}
                onKeep={() => {
                  sessionStorage.removeItem(TICKET_KEY)
                  closeSandbox(keep)
                }}
                onLeave={() => {
                  sessionStorage.removeItem(TICKET_KEY)
                  closeSandbox(leave)
                }}
              />
            )}
            {showTickets && <ChallengesDialog onOpen={openTicket} onClose={() => setShowTickets(false)} />}
            {showShare && (
              <ShareDialog
                network={{
                  name: sandbox?.name ?? topology?.name ?? 'Shared network',
                  difficulty,
                  ...serializeTopology(),
                }}
                onClose={() => setShowShare(false)}
              />
            )}
            {terminalId && allNetNodes.some((n) => n.id === terminalId) && (
              <TerminalPanel
                nodeId={terminalId}
                name={nodeName(terminalId)}
                windows={['pc', 'laptop', 'server'].includes(allNetNodes.find((n) => n.id === terminalId)!.type)}
                targets={allNetNodes.filter((n) => n.id !== terminalId && n.config.interfaces?.some((i) => i.ipAddress)).map((n) => n.config.hostname ?? n.label)}
                sessions={sessions}
                getNetwork={networkPayload}
                animate={animateShell}
                onClose={() => setTerminalId(null)}
              />
            )}
            {desktop && (
              <LaptopDesktop
                key={desktop.id}
                nodeId={desktop.id}
                name={nodeName(desktop.id)}
                type={desktop.type}
                config={desktop.config}
                link={desktopLink(desktop)}
                sites={webSites()}
                targets={allNetNodes.filter((n) => n.id !== desktop.id && n.config.interfaces?.some((i) => i.ipAddress)).map((n) => n.config.hostname ?? n.label)}
                sessions={sessions}
                getNetwork={networkPayload}
                onConfig={(config) => handleNodeConfigChange(desktop.id, config)}
                onClose={() => setDesktopId(null)}
              />
            )}

            {/* Snapshot history */}
            {showVersions && !sandbox && (
              <VersionsPanel
                topologyId={topology?.id}
                onClose={() => setShowVersions(false)}
                onRestored={(topo) => {
                  setNodes(topo.nodes.map(toFlowNode))
                  setEdges(toFlowEdges(topo.edges))
                  setTopology(topo)
                  setSelectedNodeId(null)
                  setSelectedEdgeId(null)
                  notify('Snapshot restored', 'success')
                  setTimeout(() => clearStatus(), 2000)
                }}
              />
            )}
          </div>

          <BuilderInspector
            onOpenTerminal={openTerminal}
            onOpenDesktop={openDesktop}
            analyzer={analyzer}
            applyFreeze={applyFreeze}
            traceResult={traceResult}
            traceStep={traceStep}
            clearTrace={clearTrace}
            selectedEdge={selectedEdge}
            selectedNode={selectedNode}
            allNetNodes={allNetNodes}
            nodeName={nodeName}
            configureWanLink={configureWanLink}
            handleEdgeDataChange={handleEdgeDataChange}
            handleDeleteEdge={handleDeleteEdge}
            handleNodeConfigChange={handleNodeConfigChange}
            setSelectedEdgeId={setSelectedEdgeId}
            setSelectedNodeId={setSelectedNodeId}
          />
        </div>

        <Tutorial
          open={showTutorial}
          onClose={() => setShowTutorial(false)}
          onStartBuild={handleStartBuild}
        />
      </div>
    </PowerContext.Provider>
  )
}
