// Power model for the "realistic" difficulty: sources feed devices through transformers, breakers,
// PDUs and UPSes. It is a pure function of the topology so the canvas, the 3D view, the tests and the
// packet trace all see the same result.
//
// What it models, and what it leaves out on purpose:
//  - Power flows from a source along power lines. A device is on only when a live path reaches it
//    at mains voltage (lv). Transformers change the voltage; a device on a medium or high voltage
//    line is not powered (and a real one would be destroyed).
//  - Sources have a capacity. When the load behind a source exceeds it, the source shuts down, and
//    its consumers move to the next source if there is one, which may then overload too (a cascade).
//  - Breakers and PDUs trip when the demand behind them exceeds their rating, and cut everything
//    behind them. They reset themselves once the demand is gone, which a real one does not.
//  - A UPS passes power through while its input is live and otherwise feeds its output from the
//    battery until it runs out. It is not simulated over time: it reports the runtime it would give.
//  - Lines lose a share of the power they carry that grows with length and falls with voltage,
//    which is why long distances are covered at high voltage.
//  - AC phases, reactive power, frequency and fuel are left out.

import type {
  NetworkEdge,
  NetworkNode,
  NetworkTopology,
  NodeType,
  PowerConfig,
  PowerVoltage,
} from '../../types/index.ts'

export const POWER_TYPES: readonly NodeType[] = [
  'power_grid',
  'generator',
  'solar',
  'transformer',
  'breaker',
  'pdu',
  'ups',
]

/** Devices outside the user's building. They have their own supply, so they never need a power line. */
const EXTERNAL_TYPES: readonly NodeType[] = ['isp', 'www', 'cloud']

/** Laptops and phones run on their own battery, so a missing mains feed does not switch them off. */
const BATTERY_TYPES: readonly NodeType[] = ['laptop', 'phone']

const SOURCE_PRIORITY: readonly NodeType[] = ['power_grid', 'solar', 'generator']

export function isPowerType(type: string): boolean {
  return (POWER_TYPES as readonly string[]).includes(type)
}

export function needsPower(type: string): boolean {
  return (
    !isPowerType(type) &&
    !(EXTERNAL_TYPES as readonly string[]).includes(type) &&
    !(BATTERY_TYPES as readonly string[]).includes(type)
  )
}

/** Typical draw in watts. A real device varies with load; this is a plausible mid figure. */
const DEFAULT_WATTS: Partial<Record<NodeType, number>> = {
  router: 40,
  l3switch: 80,
  switch: 45,
  hub: 15,
  firewall: 90,
  ids_ips: 120,
  vpn_gateway: 60,
  wifiap: 15,
  wifi_repeater: 6,
  mesh_router: 28,
  mesh_satellite: 16,
  load_balancer: 150,
  proxy: 120,
  api_gateway: 120,
  server: 350,
  dns: 60,
  dhcp: 40,
  mailserver: 250,
  fileserver: 300,
  database: 400,
  virtualhost: 450,
  nas: 80,
  storage: 200,
  pc: 180,
  laptop: 65,
  phone: 10,
  printer: 50,
  iot: 5,
}

export const POWER_DEFAULTS = {
  grid: { capacityW: 500_000, from: 'hv' as PowerVoltage },
  generator: { capacityW: 5_000 },
  solar: { capacityW: 3_000, sunPercent: 60 },
  transformer: { from: 'hv' as PowerVoltage, to: 'mv' as PowerVoltage },
  breaker: { ratingW: 3_000 },
  pdu: { ratingW: 2_300 },
  ups: { ratingW: 1_500, batteryWh: 600, chargePercent: 100 },
}

/** Share of the carried power lost per kilometre, by voltage, and the line length assumed when none is set. */
const LOSS_PER_KM: Record<PowerVoltage, number> = { lv: 0.08, mv: 0.006, hv: 0.0015 }
const DEFAULT_LENGTH_M: Record<PowerVoltage, number> = { lv: 20, mv: 2_000, hv: 40_000 }

export function defaultWatts(type: string): number {
  return DEFAULT_WATTS[type as NodeType] ?? 0
}

export type PowerState =
  | 'on' // delivering or receiving power
  | 'off' // switched off by hand
  | 'standby' // a source that is stopped or offline
  | 'battery' // a UPS feeding its output from the battery
  | 'tripped' // a breaker or PDU that cut its output
  | 'overload' // a source that shut down because the load was above its capacity
  | 'no_feed' // no live path reaches it
  | 'wrong_voltage' // reached at a voltage it cannot use

export interface NodePower {
  state: PowerState
  /** Power passing through the node (a consumer: its own draw). */
  loadW: number
  /** The most the node can supply or carry, if it has a limit. */
  limitW?: number
  voltage?: PowerVoltage
  /** A UPS on battery: how long it lasts at the current load. */
  runtimeMin?: number
  reason?: string
}

export interface EdgePower {
  flowW: number
  lossW: number
  voltage?: PowerVoltage
}

export interface PowerAlarm {
  nodeId: string
  severity: 'error' | 'warning'
  text: string
}

export interface PowerReport {
  nodes: Record<string, NodePower>
  edges: Record<string, EdgePower>
  generationW: number
  consumptionW: number
  lossW: number
  /** What the running sources could still give on top of the current load. */
  headroomW: number
  alarms: PowerAlarm[]
}

type Pn = Pick<NetworkNode, 'id' | 'type' | 'label' | 'config'>
type Pe = Pick<NetworkEdge, 'id' | 'source' | 'target' | 'config'>

function name(node: Pn): string {
  return node.config.hostname || node.label || node.id
}

function isPowerEdge(edge: Pe, byId: Map<string, Pn>): boolean {
  if (edge.config?.medium === 'power') return true
  const a = byId.get(edge.source)
  const b = byId.get(edge.target)
  return Boolean(a && b && (isPowerType(a.type) || isPowerType(b.type)))
}

function lossFraction(voltage: PowerVoltage, edge: Pe): number {
  const metres = edge.config?.lengthM ?? DEFAULT_LENGTH_M[voltage]
  return Math.min(0.5, (Math.max(0, metres) / 1000) * LOSS_PER_KM[voltage])
}

interface Tree {
  /** parent[child] = [parentId, edgeId], for every node a source reaches. */
  parent: Map<string, [string, string]>
  voltage: Map<string, PowerVoltage>
  /** Nodes that stopped the walk and why (wrong voltage at a transformer). */
  blocked: Map<string, { state: PowerState; why: string }>
  order: string[]
}

/** Walk from one source through the power lines. Breakers, PDUs and UPSes pass the walk on; nothing here cuts it. */
function walk(
  start: string,
  startVoltage: PowerVoltage,
  adjacency: Map<string, Array<[string, string]>>,
  byId: Map<string, Pn>,
  taken: Set<string>,
): Tree {
  const tree: Tree = { parent: new Map(), voltage: new Map(), blocked: new Map(), order: [] }
  tree.voltage.set(start, startVoltage)
  const queue = [start]
  const seen = new Set([start])
  while (queue.length > 0) {
    const id = queue.shift() as string
    tree.order.push(id)
    const voltage = tree.voltage.get(id) as PowerVoltage
    for (const [next, edgeId] of adjacency.get(id) ?? []) {
      if (seen.has(next) || taken.has(next)) continue
      const target = byId.get(next)
      if (!target) continue
      // Sources are leaves: another source on the same bus is not part of this one's supply.
      if ((SOURCE_PRIORITY as readonly string[]).includes(target.type)) continue
      // A breaker, PDU, UPS or transformer that is switched off is an open switch.
      if (isPowerType(target.type) && target.config.powered === false) {
        tree.blocked.set(next, { state: 'off', why: 'Switched off' })
        seen.add(next)
        continue
      }
      let nextVoltage = voltage
      if (target.type === 'transformer') {
        const from = target.config.power?.from ?? POWER_DEFAULTS.transformer.from
        const to = target.config.power?.to ?? POWER_DEFAULTS.transformer.to
        if (voltage !== from) {
          tree.blocked.set(next, {
            state: 'wrong_voltage',
            why: `takes ${from.toUpperCase()} but is fed ${voltage.toUpperCase()}`,
          })
          seen.add(next)
          continue
        }
        nextVoltage = to
      }
      seen.add(next)
      tree.parent.set(next, [id, edgeId])
      tree.voltage.set(next, nextVoltage)
      queue.push(next)
    }
  }
  return tree
}

interface Solved {
  loadOf: Map<string, number>
  tripped: Set<string>
  demand: number
}

/** Add up the demand behind each node, bottom-up, and trip breakers and PDUs whose demand passes their rating. */
function solve(
  tree: Tree,
  byId: Map<string, Pn>,
  edges: Map<string, Pe>,
  watts: Map<string, number>,
): Solved {
  const children = new Map<string, string[]>()
  for (const [child, [parentId]] of tree.parent) {
    const list = children.get(parentId) ?? []
    list.push(child)
    children.set(parentId, list)
  }
  const loadOf = new Map<string, number>()
  const tripped = new Set<string>()
  for (let i = tree.order.length - 1; i >= 0; i--) {
    const id = tree.order[i] as string
    const node = byId.get(id) as Pn
    let sum = watts.get(id) ?? 0
    for (const child of children.get(id) ?? []) {
      const [, edgeId] = tree.parent.get(child) as [string, string]
      const edge = edges.get(edgeId) as Pe
      // The line carries the voltage of the node it comes from; a transformer changes it only on its far side.
      const voltage = tree.voltage.get(id) as PowerVoltage
      const carried = loadOf.get(child) ?? 0
      sum += carried * (1 + lossFraction(voltage, edge))
    }
    if (node.type === 'breaker' || node.type === 'pdu') {
      const rating = node.config.power?.ratingW ?? POWER_DEFAULTS[node.type].ratingW
      if (sum > rating) {
        tripped.add(id)
        sum = 0
      }
    }
    loadOf.set(id, sum)
  }
  return { loadOf, tripped, demand: loadOf.get(tree.order[0] as string) ?? 0 }
}

export function computePower(topology: Pick<NetworkTopology, 'nodes' | 'edges'>): PowerReport {
  const nodes = topology.nodes as Pn[]
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const edgeList = (topology.edges as Pe[]).filter((e) => isPowerEdge(e, byId))
  const edgesById = new Map(edgeList.map((e) => [e.id, e]))
  const adjacency = new Map<string, Array<[string, string]>>()
  for (const e of edgeList) {
    if (!byId.has(e.source) || !byId.has(e.target)) continue
    adjacency.set(e.source, [...(adjacency.get(e.source) ?? []), [e.target, e.id]])
    adjacency.set(e.target, [...(adjacency.get(e.target) ?? []), [e.source, e.id]])
  }

  const report: PowerReport = {
    nodes: {},
    edges: {},
    generationW: 0,
    consumptionW: 0,
    lossW: 0,
    headroomW: 0,
    alarms: [],
  }
  const alarm = (nodeId: string, severity: PowerAlarm['severity'], text: string) =>
    report.alarms.push({ nodeId, severity, text })

  // What every consumer draws. A device switched off by hand draws nothing and is not served.
  const watts = new Map<string, number>()
  for (const n of nodes) {
    if (!needsPower(n.type)) continue
    if (n.config.powered === false) {
      report.nodes[n.id] = { state: 'off', loadW: 0, reason: 'Switched off' }
      continue
    }
    watts.set(n.id, n.config.power?.wattsW ?? defaultWatts(n.type))
  }

  // Sources, in the order they are used: the grid first, then solar, then the generator.
  const sources = nodes
    .filter((n) => (SOURCE_PRIORITY as readonly string[]).includes(n.type))
    .sort((a, b) => SOURCE_PRIORITY.indexOf(a.type) - SOURCE_PRIORITY.indexOf(b.type))

  const sourceOutput = (n: Pn): number => {
    const p = n.config.power
    if (n.type === 'power_grid') return p?.capacityW ?? POWER_DEFAULTS.grid.capacityW
    if (n.type === 'solar') {
      return Math.round(
        ((p?.capacityW ?? POWER_DEFAULTS.solar.capacityW) *
          (p?.sunPercent ?? POWER_DEFAULTS.solar.sunPercent)) /
          100,
      )
    }
    return p?.capacityW ?? POWER_DEFAULTS.generator.capacityW
  }
  const sourceVoltage = (n: Pn): PowerVoltage =>
    n.type === 'power_grid' ? (n.config.power?.from ?? POWER_DEFAULTS.grid.from) : 'lv'
  const sourceLive = (n: Pn): boolean =>
    n.config.powered !== false && (n.type !== 'solar' || sourceOutput(n) > 0)

  const served = new Set<string>() // nodes some source has taken
  const trees = new Map<string, Tree>()
  const disabled = new Set<string>()
  const solved = new Map<string, Solved>()

  // Build the supply trees. A source that is overloaded is shut down and its consumers are offered to
  // the next one, so the loop runs at most once per source.
  for (let round = 0; round <= sources.length; round++) {
    served.clear()
    trees.clear()
    solved.clear()
    for (const s of sources) {
      if (!sourceLive(s) || disabled.has(s.id)) continue
      const tree = walk(s.id, sourceVoltage(s), adjacency, byId, served)
      for (const id of tree.order) served.add(id)
      trees.set(s.id, tree)
      solved.set(s.id, solve(tree, byId, edgesById, watts))
    }
    const over = sources.find((s) => {
      const r = solved.get(s.id)
      return r !== undefined && r.demand > sourceOutput(s)
    })
    if (!over) break
    disabled.add(over.id)
    const r = solved.get(over.id) as Solved
    report.nodes[over.id] = {
      state: 'overload',
      loadW: Math.round(r.demand),
      limitW: sourceOutput(over),
      reason: `Load of ${Math.round(r.demand)} W is above its ${sourceOutput(over)} W`,
    }
    alarm(
      over.id,
      'error',
      `${name(over)} shut down: ${Math.round(r.demand)} W asked for, ${sourceOutput(over)} W available`,
    )
  }

  // A UPS whose input is dead feeds what is behind it from the battery.
  const upses = nodes.filter(
    (n) => n.type === 'ups' && n.config.powered !== false && !served.has(n.id),
  )
  for (const ups of upses) {
    const p = ups.config.power
    const charge =
      (p?.batteryWh ?? POWER_DEFAULTS.ups.batteryWh) *
      ((p?.chargePercent ?? POWER_DEFAULTS.ups.chargePercent) / 100)
    if (charge <= 0) continue
    const tree = walk(ups.id, 'lv', adjacency, byId, served)
    const result = solve(tree, byId, edgesById, watts)
    const rating = p?.ratingW ?? POWER_DEFAULTS.ups.ratingW
    if (result.demand > rating) {
      report.nodes[ups.id] = {
        state: 'overload',
        loadW: Math.round(result.demand),
        limitW: rating,
        voltage: 'lv',
        reason: `Load of ${Math.round(result.demand)} W is above the inverter's ${rating} W`,
      }
      alarm(
        ups.id,
        'error',
        `${name(ups)} cannot carry ${Math.round(result.demand)} W on battery (limit ${rating} W)`,
      )
      continue
    }
    for (const id of tree.order) served.add(id)
    trees.set(ups.id, tree)
    solved.set(ups.id, result)
    const runtimeMin = result.demand > 0 ? Math.round((charge / result.demand) * 60) : undefined
    report.nodes[ups.id] = {
      state: 'battery',
      loadW: Math.round(result.demand),
      limitW: rating,
      voltage: 'lv',
      runtimeMin,
      reason: 'Input power lost',
    }
    alarm(
      ups.id,
      runtimeMin !== undefined && runtimeMin < 15 ? 'error' : 'warning',
      `${name(ups)} is on battery${runtimeMin !== undefined ? `, about ${runtimeMin} min left` : ''}`,
    )
  }

  // Per-node and per-edge results from the trees that stood.
  for (const [sourceId, tree] of trees) {
    const result = solved.get(sourceId) as Solved
    const source = byId.get(sourceId) as Pn
    // Tripped nodes cut everything behind them, so the walk's descendants of a trip are unserved.
    const cut = new Set<string>()
    const children = new Map<string, string[]>()
    for (const [child, [parentId]] of tree.parent)
      children.set(parentId, [...(children.get(parentId) ?? []), child])
    const markCut = (id: string) => {
      for (const c of children.get(id) ?? []) {
        cut.add(c)
        markCut(c)
      }
    }
    for (const t of result.tripped) markCut(t)

    for (const id of tree.order) {
      const node = byId.get(id) as Pn
      const voltage = tree.voltage.get(id)
      if (cut.has(id)) {
        report.nodes[id] = { state: 'no_feed', loadW: 0, reason: 'A breaker upstream tripped' }
        continue
      }
      if (id === sourceId) {
        if (node.type !== 'ups' || !report.nodes[id]) {
          report.nodes[id] = {
            state: 'on',
            loadW: Math.round(result.demand),
            limitW: sourceOutput(source),
            voltage,
          }
        }
        continue
      }
      if (result.tripped.has(id)) {
        const rating = node.config.power?.ratingW ?? POWER_DEFAULTS.pdu.ratingW
        report.nodes[id] = {
          state: 'tripped',
          loadW: 0,
          limitW: rating,
          voltage,
          reason: `Demand above its ${rating} W rating`,
        }
        alarm(id, 'error', `${name(node)} tripped: demand above ${rating} W`)
        continue
      }
      if (needsPower(node.type)) {
        if (!watts.has(id)) continue // switched off by hand: the 'off' state set above stays
        if (voltage !== 'lv') {
          report.nodes[id] = {
            state: 'wrong_voltage',
            loadW: 0,
            voltage,
            reason: `Connected to a ${String(voltage).toUpperCase()} line; devices need mains (LV)`,
          }
          alarm(
            id,
            'error',
            `${name(node)} is on a ${String(voltage).toUpperCase()} line, not mains`,
          )
        } else {
          report.nodes[id] = { state: 'on', loadW: watts.get(id) ?? 0, voltage }
          report.consumptionW += watts.get(id) ?? 0
        }
        continue
      }
      if (node.type === 'ups') {
        report.nodes[id] = {
          state: 'on',
          loadW: Math.round(result.loadOf.get(id) ?? 0),
          limitW: node.config.power?.ratingW ?? POWER_DEFAULTS.ups.ratingW,
          voltage,
        }
        continue
      }
      report.nodes[id] = {
        state: 'on',
        loadW: Math.round(result.loadOf.get(id) ?? 0),
        limitW:
          node.type === 'breaker' || node.type === 'pdu'
            ? (node.config.power?.ratingW ?? POWER_DEFAULTS[node.type].ratingW)
            : undefined,
        voltage,
      }
    }
    for (const [childId, [parentId, edgeId]] of tree.parent) {
      if (cut.has(childId) || result.tripped.has(childId)) continue
      const voltage = tree.voltage.get(parentId) as PowerVoltage
      const carried = result.loadOf.get(childId) ?? 0
      const lossW = carried * lossFraction(voltage, edgesById.get(edgeId) as Pe)
      report.edges[edgeId] = {
        flowW: Math.round(carried + lossW),
        lossW: Math.round(lossW * 10) / 10,
        voltage,
      }
      report.lossW += lossW
    }
    if (!(source.type === 'ups')) {
      report.generationW += result.demand
      report.headroomW += Math.max(0, sourceOutput(source) - result.demand)
    }
    for (const [blockedId, { state, why }] of tree.blocked) {
      const b = byId.get(blockedId) as Pn
      report.nodes[blockedId] = { state, loadW: 0, reason: why }
      if (state === 'wrong_voltage') alarm(blockedId, 'error', `${name(b)} ${why}`)
    }
  }

  // Everything nothing reached.
  for (const n of nodes) {
    if (report.nodes[n.id]) continue
    if (needsPower(n.type)) {
      report.nodes[n.id] = { state: 'no_feed', loadW: 0, reason: 'No power line reaches it' }
      alarm(n.id, 'warning', `${name(n)} has no power`)
    } else if (isPowerType(n.type)) {
      if (n.config.powered === false && !(SOURCE_PRIORITY as readonly string[]).includes(n.type)) {
        report.nodes[n.id] = { state: 'off', loadW: 0, reason: 'Switched off' }
      } else if ((SOURCE_PRIORITY as readonly string[]).includes(n.type)) {
        const live = sourceLive(n)
        report.nodes[n.id] = {
          state: 'standby',
          loadW: 0,
          limitW: sourceOutput(n),
          reason: live
            ? 'Nothing is connected to it'
            : n.type === 'power_grid'
              ? 'Outage'
              : 'Stopped',
        }
        if (!live && n.type === 'power_grid') alarm(n.id, 'error', `${name(n)} is offline: outage`)
      } else {
        report.nodes[n.id] = { state: 'no_feed', loadW: 0, reason: 'Nothing feeds it' }
      }
    } else {
      report.nodes[n.id] = { state: 'on', loadW: 0 }
    }
  }
  report.generationW = Math.round(report.generationW)
  report.consumptionW = Math.round(report.consumptionW)
  report.lossW = Math.round(report.lossW)
  report.headroomW = Math.round(report.headroomW)
  return report
}

/** Whether a device can carry traffic: it needs power in the realistic difficulty. */
export function nodeHasPower(report: PowerReport, nodeId: string): boolean {
  const state = report.nodes[nodeId]?.state
  return state === undefined || state === 'on' || state === 'battery'
}

/** The topology the simulation should see: every consumer without power is switched off. */
export function withPowerApplied<T extends Pick<NetworkTopology, 'nodes'>>(
  topology: T,
  report: PowerReport,
): T {
  return {
    ...topology,
    nodes: topology.nodes.map((n) =>
      needsPower(n.type) && !nodeHasPower(report, n.id)
        ? { ...n, config: { ...n.config, powered: false } }
        : n,
    ),
  }
}

export function offNodeIds(report: PowerReport, nodes: readonly Pn[]): string[] {
  return nodes.filter((n) => needsPower(n.type) && !nodeHasPower(report, n.id)).map((n) => n.id)
}

/** A device is running when its own switch is on and, in the realistic difficulty, the grid reaches it. */
export function isNodeOn(config: { powered?: boolean; gridOff?: boolean }): boolean {
  return config.powered !== false && !config.gridOff
}

// ── Auto-built power plant ───────────────────────────────────────────────────

type PlantNode = Pick<NetworkNode, 'id' | 'type' | 'label' | 'position' | 'config'>

/**
 * A grid for an existing network: utility feed, transformer, breaker, a generator as backup and a UPS, with
 * PDUs that feed every device which needs mains. It is sized from the devices' draw so the result runs without
 * alarms, and placed above the network so it never lands on top of a device.
 */
export function buildPowerPlant(existing: readonly PlantNode[]): {
  nodes: NetworkNode[]
  edges: NetworkEdge[]
} {
  const consumers = existing
    .filter((n) => needsPower(n.type))
    .sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)
  const watts = consumers.reduce(
    (sum, n) => sum + (n.config.power?.wattsW ?? defaultWatts(n.type)),
    0,
  )
  const minX = existing.length ? Math.min(...existing.map((n) => n.position.x)) : 0
  const minY = existing.length ? Math.min(...existing.map((n) => n.position.y)) : 0
  const x0 = minX
  const y0 = minY - 460
  const stamp = Date.now().toString(36)
  const id = (k: string) => `pw-${k}-${stamp}`
  const round = (v: number, step: number) => Math.ceil(v / step) * step

  const node = (
    k: string,
    type: NodeType,
    label: string,
    x: number,
    y: number,
    power?: PowerConfig,
  ): NetworkNode => ({
    id: id(k),
    type,
    label,
    position: { x, y },
    config: power ? { power } : {},
  })
  const edge = (a: string, b: string, lengthM?: number): NetworkEdge => ({
    id: `pe-${a}-${b}`,
    source: a,
    target: b,
    config: { medium: 'power', ...(lengthM ? { lengthM } : {}) },
  })

  const need = Math.max(200, watts)
  const grid = node('grid', 'power_grid', 'Grid feed', x0, y0, { from: 'hv' })
  const xfmr = node('xfmr', 'transformer', 'Transformer', x0 + 260, y0, { from: 'hv', to: 'lv' })
  const breaker = node('brk', 'breaker', 'Main breaker', x0 + 520, y0, {
    ratingW: round(need * 1.6, 500),
  })
  const gen = node('gen', 'generator', 'Backup generator', x0 + 520, y0 - 170, {
    capacityW: round(need * 1.6, 500),
  })
  const ups = node('ups', 'ups', 'UPS', x0 + 780, y0, {
    ratingW: round(need * 1.3, 500),
    batteryWh: Math.max(600, round(need * 0.5, 100)),
    chargePercent: 100,
  })
  const nodes: NetworkNode[] = [grid, xfmr, breaker, gen, ups]
  const edges: NetworkEdge[] = [
    edge(grid.id, xfmr.id, 400),
    edge(xfmr.id, breaker.id),
    edge(gen.id, breaker.id),
    edge(breaker.id, ups.id),
  ]

  // One PDU per ~1.8 kW of draw (they trip at 2.3 kW), so no strip is loaded to its limit.
  const pduCount = Math.max(1, Math.ceil(need / 1800))
  const pdus = Array.from({ length: pduCount }, (_, i) =>
    node(`pdu${i}`, 'pdu', pduCount > 1 ? `PDU ${i + 1}` : 'PDU', x0 + 1040 + i * 240, y0),
  )
  for (const pdu of pdus) {
    nodes.push(pdu)
    edges.push(edge(ups.id, pdu.id))
  }
  const loads = new Array<number>(pduCount).fill(0)
  for (const c of consumers) {
    const w = c.config.power?.wattsW ?? defaultWatts(c.type)
    // The least loaded strip takes the next device, which keeps them level whatever the order.
    let k = 0
    for (let i = 1; i < pduCount; i++) if ((loads[i] as number) < (loads[k] as number)) k = i
    loads[k] = (loads[k] as number) + w
    edges.push(edge((pdus[k] as NetworkNode).id, c.id))
  }
  return { nodes, edges }
}

export function hasPowerNodes(nodes: readonly Pick<NetworkNode, 'type'>[]): boolean {
  return nodes.some((n) => isPowerType(n.type))
}
