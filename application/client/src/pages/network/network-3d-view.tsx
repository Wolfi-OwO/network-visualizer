import { useMemo, useRef, useState } from 'react'
import { HelpCircle, Home, Minus, Plus, X } from 'lucide-react'
import { Scene3D, type SceneBuilder } from './scene-3d.tsx'
import { meta } from './device-catalog.tsx'
import { POWER_STATE_COLOR, VOLTAGE_COLOR } from './power-context.tsx'
import { isPowerType, type PowerReport } from './power-model.ts'
import type { NetworkEdge, NetworkNode } from '../../types/index.ts'
import type { Flight } from './packet-flight-layer.tsx'

/** Live traffic the 2D page already simulates; the 3D view only draws it. */
export interface Live {
  flightsRef: { current: Flight[] }
  enabled: Record<string, boolean>
  /** Edges a trace is walking right now (or has finished), with the timing the 2D dot uses. */
  trace: {
    id: string
    state: 'active' | 'blocked' | 'done'
    reversed: boolean
    dur: number
    version: number
  }[]
}

interface Props {
  live?: { current: Live }
  nodes: NetworkNode[]
  edges: NetworkEdge[]
  power: PowerReport | null
  onSelect?: (nodeId: string) => void
}

interface Snapshot {
  nodes: NetworkNode[]
  edges: NetworkEdge[]
  power: PowerReport | null
}

// Canvas pixels per world unit: the 2D diagram is in screen pixels, the 3D one in metres of a tabletop.
const SCALE = 1 / 48

/** Camera state shared between the React controls and the scene loop. */
interface View {
  yaw: number
  pitch: number
  dist: number
  tx: number
  tz: number
  /** Once the user has moved the camera, a changed network no longer re-frames it. */
  userMoved: boolean
  /** Set by "Reset view": the scene re-frames on its next frame. */
  refit: boolean
  /** Where the whole network sits, filled in by the scene. */
  fit: { tx: number; tz: number; dist: number }
  /** Draws one frame now, for reduced-motion users whose scene has no animation loop. */
  render: (() => void) | null
}

const newView = (): View => ({
  yaw: 0.6,
  pitch: 0.62,
  dist: 12,
  tx: 0,
  tz: 0,
  userMoved: false,
  refit: false,
  fit: { tx: 0, tz: 0, dist: 12 },
  render: null,
})

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** A read-only isometric view of the same network. Editing stays in the 2D diagram. */
export default function Network3DView({ nodes, edges, power, live }: Props) {
  // The page hands over fresh arrays on every render (a packet moving re-renders it). Rebuilding the scene each
  // time would tear every mesh down mid-flight, so the snapshot only changes when something visible does.
  const signature = JSON.stringify([
    nodes.map((n) => [
      n.id,
      n.type,
      n.label,
      n.position.x,
      n.position.y,
      n.config.hostname,
      n.config.powered,
      n.config.gridOff,
    ]),
    edges.map((e) => [e.id, e.source, e.target, e.config?.medium, e.config?.status]),
    power,
  ])
  const ref = useRef<Snapshot>({ nodes, edges, power })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ref.current = useMemo(() => ({ nodes, edges, power }), [signature])
  const view = useRef<View>(newView())
  const build = useMemo<SceneBuilder>(() => makeBuilder(ref, view, live), [live])
  const [help, setHelp] = useState(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const last = useRef({ pinch: 0 })

  const touch = () => {
    view.current.userMoved = true
    view.current.render?.()
  }
  const zoom = (factor: number) => {
    const v = view.current
    v.dist = clamp(v.dist * factor, 2.5, 90)
    touch()
  }
  const orbit = (dx: number, dy: number) => {
    const v = view.current
    v.yaw -= dx * 0.008
    v.pitch = clamp(v.pitch + dy * 0.006, 0.12, 1.45)
    touch()
  }
  // Panning moves the look-at point across the ground, in the direction the camera is facing.
  const pan = (dx: number, dy: number) => {
    const v = view.current
    const k = v.dist * 0.0016
    v.tx += (-Math.cos(v.yaw) * dx + Math.sin(v.yaw) * dy) * k
    v.tz += (Math.sin(v.yaw) * dx + Math.cos(v.yaw) * dy) * k
    touch()
  }
  const reset = () => {
    view.current.userMoved = false
    view.current.refit = true
    view.current.render?.()
  }

  const onPointerDown = (e: React.PointerEvent) => {
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    last.current.pinch = 0
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    const dx = e.clientX - prev.x
    const dy = e.clientY - prev.y
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size >= 2) {
      // Two fingers: the spread zooms, the shared movement pans.
      const [a, b] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ]
      const spread = Math.hypot(a.x - b.x, a.y - b.y)
      if (last.current.pinch > 0) zoom(last.current.pinch / spread)
      last.current.pinch = spread
      pan(dx / 2, dy / 2)
    } else if (e.buttons & 2 || e.shiftKey || e.buttons & 4) {
      pan(dx, dy)
    } else {
      orbit(dx, dy)
    }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    last.current.pinch = 0
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = 28
    const keys: Record<string, () => void> = {
      ArrowLeft: () => orbit(-step, 0),
      ArrowRight: () => orbit(step, 0),
      ArrowUp: () => orbit(0, -step),
      ArrowDown: () => orbit(0, step),
      a: () => pan(step, 0),
      d: () => pan(-step, 0),
      w: () => pan(0, step),
      s: () => pan(0, -step),
      '+': () => zoom(0.85),
      '=': () => zoom(0.85),
      '-': () => zoom(1.18),
      '0': reset,
      Home: reset,
      '?': () => setHelp((h) => !h),
      Escape: () => setHelp(false),
    }
    const run = keys[e.key]
    if (!run) return
    e.preventDefault()
    run()
  }

  return (
    <div
      className="absolute inset-0 cursor-grab touch-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:cursor-grabbing"
      role="application"
      tabIndex={0}
      aria-label="3D network view. Arrow keys turn, W A S D move, plus and minus zoom, 0 resets, question mark opens help."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={(e) => zoom(e.deltaY > 0 ? 1.1 : 0.9)}
      onDoubleClick={reset}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={onKeyDown}
    >
      <Scene3D
        build={build}
        fallback={
          <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
            3D view needs WebGL. Switch back to 2D to keep editing.
          </div>
        }
        className="h-full w-full"
      />
      <div
        className="absolute right-3 top-3 z-10 flex flex-col gap-1.5"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {[
          { label: 'Zoom in', icon: <Plus size={14} />, run: () => zoom(0.8) },
          { label: 'Zoom out', icon: <Minus size={14} />, run: () => zoom(1.25) },
          { label: 'Reset view', icon: <Home size={14} />, run: reset },
          { label: 'Help', icon: <HelpCircle size={14} />, run: () => setHelp((h) => !h) },
        ].map((b) => (
          <button
            key={b.label}
            type="button"
            title={b.label}
            aria-label={b.label}
            onClick={b.run}
            className="flex h-8 w-8 items-center justify-center rounded-[4px] border border-[var(--border-strong)] bg-[var(--bg-900)] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            {b.icon}
          </button>
        ))}
      </div>
      {help && (
        <div
          className="absolute right-14 top-3 z-10 w-72 max-w-[calc(100%-5rem)] rounded-[4px] border border-[var(--border-strong)] bg-[var(--bg-900)] p-3 text-[11px] leading-relaxed text-[var(--text-secondary)] shadow-lg"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="mb-1.5 flex items-center justify-between font-semibold text-[var(--text-primary)]">
            Moving around in 3D
            <button
              type="button"
              onClick={() => setHelp(false)}
              aria-label="Close help"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X size={13} />
            </button>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="font-mono text-[var(--text-primary)]">Drag</dt>
            <dd>Turn the view around the network</dd>
            <dt className="font-mono text-[var(--text-primary)]">Right-drag or Shift-drag</dt>
            <dd>Slide the view sideways (pan)</dd>
            <dt className="font-mono text-[var(--text-primary)]">Scroll or + / −</dt>
            <dd>Move in and out (zoom)</dd>
            <dt className="font-mono text-[var(--text-primary)]">Two fingers</dt>
            <dd>Pinch to zoom, drag to pan</dd>
            <dt className="font-mono text-[var(--text-primary)]">Arrow keys</dt>
            <dd>Turn and tilt</dd>
            <dt className="font-mono text-[var(--text-primary)]">W A S D</dt>
            <dd>Pan across the floor</dd>
            <dt className="font-mono text-[var(--text-primary)]">Double-click or 0</dt>
            <dd>Frame the whole network again</dd>
          </dl>
          <p className="mt-2 text-[var(--text-muted)]">
            This view only shows the network. Switch to 2D to add, move or wire devices. Click the
            view first so the keys reach it.
          </p>
        </div>
      )}
    </div>
  )
}

type Mat = import('three').Material
/** A recognisable silhouette per device type, built from a few primitives. */
function makeDevice(
  THREE: typeof import('three'),
  type: string,
  mat: Mat,
  dark: Mat,
  track: { dispose: () => void }[],
): { group: import('three').Group; h: number; w: number } {
  const g = new THREE.Group()
  const add = (geo: import('three').BufferGeometry, m: Mat, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    g.add(mesh)
    track.push(geo)
    return mesh
  }
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
  const cyl = (r: number, h: number, seg = 32) => new THREE.CylinderGeometry(r, r, h, seg)
  let h: number
  switch (type) {
    case 'power_grid': // pylon
      add(cyl(0.12, 2.2, 8), mat, 0, 1.1, 0)
      add(box(1.3, 0.08, 0.08), mat, 0, 1.9, 0)
      add(box(0.9, 0.08, 0.08), mat, 0, 1.5, 0)
      h = 2.2
      break
    case 'solar': {
      add(box(1.4, 0.06, 0.95), dark, 0, 0.5, 0).rotation.x = -0.5
      add(cyl(0.05, 0.5, 8), mat, 0, 0.25, 0.1)
      h = 0.8
      break
    }
    case 'generator':
      add(box(1.3, 0.7, 0.8), mat, 0, 0.35, 0)
      add(cyl(0.07, 0.5, 10), dark, 0.45, 0.95, 0.2)
      add(cyl(0.28, 0.82, 24), dark, -0.3, 0.41, 0).rotation.z = Math.PI / 2
      h = 1.1
      break
    case 'transformer':
      add(box(1, 0.9, 0.9), mat, 0, 0.45, 0)
      for (const x of [-0.3, 0, 0.3]) add(cyl(0.07, 0.4, 12), dark, x, 1.1, 0)
      h = 1.3
      break
    case 'breaker':
      add(box(0.7, 0.9, 0.35), mat, 0, 0.45, 0)
      add(box(0.18, 0.28, 0.1), dark, 0, 0.6, 0.2)
      h = 0.9
      break
    case 'pdu':
      add(box(1.3, 0.28, 0.5), mat, 0, 0.14, 0)
      for (let i = -2; i <= 2; i++) add(box(0.14, 0.04, 0.14), dark, i * 0.24, 0.3, 0)
      h = 0.3
      break
    case 'ups':
      add(box(0.9, 1.1, 0.7), mat, 0, 0.55, 0)
      add(box(0.6, 0.12, 0.04), dark, 0, 0.85, 0.36)
      h = 1.1
      break
    case 'router': // desktop router with external antennas, like a home or office gateway
      add(box(1.3, 0.2, 0.85), mat, 0, 0.1, 0)
      for (const x of [-0.5, 0, 0.5]) {
        add(box(0.05, 0.7, 0.05), dark, x, 0.52, -0.38).rotation.z = x * 0.35
      }
      for (let i = 0; i < 4; i++) add(box(0.1, 0.05, 0.03), dark, -0.3 + i * 0.2, 0.12, 0.43)
      h = 0.9
      break
    case 'l3switch': // thick 1U rack unit with two rows of ports
    case 'switch':
    case 'hub': {
      const thick = type === 'l3switch' ? 0.28 : 0.2
      add(box(1.7, thick, 0.62), mat, 0, thick / 2, 0)
      add(box(1.78, thick, 0.04), dark, 0, thick / 2, 0.31) // rack ears
      const rows = type === 'l3switch' ? 2 : 1
      for (let r = 0; r < rows; r++) {
        for (let i = -5; i <= 5; i++) {
          add(
            box(0.1, 0.05, 0.03),
            dark,
            i * 0.15,
            thick * (rows === 2 ? 0.3 + r * 0.4 : 0.5),
            0.33,
          )
        }
      }
      h = thick
      break
    }
    case 'firewall':
    case 'vpn_gateway':
    case 'ids_ips': // rack appliance with a vent grille
      add(box(1.5, 0.3, 0.75), mat, 0, 0.15, 0)
      for (let i = 0; i < 6; i++) add(box(0.03, 0.18, 0.02), dark, -0.5 + i * 0.1, 0.15, 0.39)
      add(box(0.2, 0.08, 0.02), dark, 0.5, 0.15, 0.39)
      h = 0.3
      break
    case 'wifi_repeater': // wall-plug extender
      add(box(0.5, 0.6, 0.3), mat, 0, 0.35, 0)
      add(box(0.2, 0.04, 0.02), dark, 0, 0.5, 0.16)
      add(cyl(0.03, 0.3, 6), dark, 0.18, 0.8, 0)
      h = 1
      break
    case 'wifiap': // ceiling disc
      add(cyl(0.45, 0.1, 40), mat, 0, 0.6, 0)
      add(cyl(0.05, 0.5, 8), dark, 0, 0.3, 0)
      add(cyl(0.12, 0.02, 20), dark, 0, 0.66, 0)
      h = 0.8
      break
    case 'load_balancer':
    case 'proxy':
    case 'api_gateway':
      add(box(1.5, 0.35, 0.75), mat, 0, 0.18, 0)
      add(box(0.5, 0.06, 0.02), dark, -0.35, 0.18, 0.39)
      add(box(0.1, 0.1, 0.02), dark, 0.5, 0.18, 0.39)
      h = 0.4
      break
    case 'server':
    case 'mailserver':
    case 'dns':
    case 'dhcp':
    case 'fileserver': // 4U rack server with drive bays
      add(box(1.5, 0.5, 0.8), mat, 0, 0.25, 0)
      for (let i = 0; i < 6; i++) add(box(0.18, 0.3, 0.02), dark, -0.55 + i * 0.22, 0.25, 0.41)
      h = 0.5
      break
    case 'database':
    case 'virtualhost': // full-height rack cabinet
      add(box(0.85, 1.7, 0.85), mat, 0, 0.85, 0)
      for (let i = 0; i < 6; i++) add(box(0.7, 0.06, 0.03), dark, 0, 0.25 + i * 0.26, 0.43)
      h = 1.7
      break
    case 'nas':
      add(box(0.7, 0.9, 0.6), mat, 0, 0.45, 0)
      for (let i = 0; i < 4; i++) add(box(0.5, 0.12, 0.02), dark, 0, 0.2 + i * 0.19, 0.31)
      h = 0.9
      break
    case 'storage':
      add(box(1.4, 0.9, 0.8), mat, 0, 0.45, 0)
      for (let r = 0; r < 3; r++)
        for (let i = 0; i < 6; i++)
          add(box(0.14, 0.18, 0.02), dark, -0.55 + i * 0.22, 0.2 + r * 0.25, 0.41)
      h = 0.9
      break
    case 'pc': // tower plus separate monitor on a stand
      add(box(0.4, 0.9, 0.75), mat, -0.7, 0.45, 0)
      add(box(0.32, 0.03, 0.02), dark, -0.7, 0.75, 0.38)
      add(box(0.95, 0.58, 0.06), dark, 0.2, 0.75, 0)
      add(box(0.88, 0.5, 0.03), mat, 0.2, 0.75, 0.04)
      add(box(0.1, 0.3, 0.1), dark, 0.2, 0.3, 0)
      add(box(0.45, 0.03, 0.3), dark, 0.2, 0.015, 0)
      h = 1.1
      break
    case 'laptop': {
      // open clamshell: flat base plus a tilted lid
      add(box(1, 0.05, 0.7), mat, 0, 0.04, 0.1)
      add(box(0.6, 0.012, 0.28), dark, 0, 0.07, 0.2)
      const lid = add(box(1, 0.7, 0.04), dark, 0, 0.42, -0.25)
      lid.rotation.x = -0.25
      add(box(0.92, 0.62, 0.02), mat, 0, 0.42, -0.22).rotation.x = -0.25
      h = 0.8
      break
    }
    case 'phone':
      add(box(0.32, 0.62, 0.05), dark, 0, 0.31, 0).rotation.x = -0.25
      add(box(0.28, 0.54, 0.02), mat, 0, 0.31, 0.03).rotation.x = -0.25
      h = 0.65
      break
    case 'printer':
      add(box(1, 0.4, 0.75), mat, 0, 0.2, 0)
      add(box(0.8, 0.05, 0.5), dark, 0, 0.42, 0)
      add(box(0.6, 0.02, 0.35), dark, 0, 0.26, 0.4)
      h = 0.5
      break
    case 'iot':
      add(new THREE.SphereGeometry(0.28, 20, 14), mat, 0, 0.3, 0)
      add(cyl(0.05, 0.1, 8), dark, 0, 0.05, 0)
      h = 0.6
      break
    case 'isp': // carrier exchange: a small building with a mast
      add(box(1.2, 0.9, 0.9), mat, 0, 0.45, 0)
      add(cyl(0.04, 0.9, 6), dark, 0.4, 1.3, 0)
      for (let i = 0; i < 3; i++) add(box(0.14, 0.12, 0.02), dark, -0.3 + i * 0.3, 0.55, 0.46)
      h = 1.7
      break
    case 'www': // the internet: a globe on a plinth
      add(new THREE.SphereGeometry(0.6, 28, 18), mat, 0, 0.85, 0)
      add(new THREE.TorusGeometry(0.62, 0.015, 8, 48), dark, 0, 0.85, 0).rotation.x = Math.PI / 2
      add(cyl(0.2, 0.25, 16), dark, 0, 0.12, 0)
      h = 1.5
      break
    default: // isp, www, cloud
      add(new THREE.SphereGeometry(0.6, 24, 16), mat, 0, 0.6, 0)
      h = 1.2
  }
  return { group: g, h, w: 1.1 }
}

function makeBuilder(
  ref: { current: Snapshot },
  view: { current: View },
  live: { current: Live } | undefined,
): SceneBuilder {
  return ({ THREE, scene, camera, renderer }) => {
    renderer.setClearColor(0x000000, 0)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap

    scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x10131a, 0.9))
    const sun = new THREE.DirectionalLight(0xffffff, 2.2)
    sun.position.set(6, 12, 8)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.left = -20
    sun.shadow.camera.right = 20
    sun.shadow.camera.top = 20
    sun.shadow.camera.bottom = -20
    scene.add(sun)

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.MeshStandardMaterial({ color: 0x0c0f10, roughness: 0.95 }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.01
    ground.receiveShadow = true
    scene.add(ground)
    const grid = new THREE.GridHelper(200, 100, 0x2a3036, 0x1a1f22)
    scene.add(grid)

    const world = new THREE.Group()
    scene.add(world)
    const pulses: {
      mesh: import('three').Mesh
      curve: import('three').Curve<import('three').Vector3>
      speed: number
      t: number
    }[] = []
    const disposables: { dispose: () => void }[] = []
    let built: Snapshot | null = null
    // Every edge's curve, so a packet can be placed on whichever edge it is crossing.
    const curves = new Map<
      string,
      { curve: import('three').Curve<import('three').Vector3>; source: string }
    >()
    const dots = new Map<string, import('three').Mesh>()
    const dotGeo = new THREE.SphereGeometry(0.11, 14, 10)
    const dotMats = new Map<string, import('three').MeshBasicMaterial>()
    const dotMat = (color: string) => {
      let m = dotMats.get(color)
      if (!m) {
        m = new THREE.MeshBasicMaterial({ color })
        dotMats.set(color, m)
      }
      return m
    }
    const traceStart = new Map<string, number>()
    const center = new THREE.Vector3()
    let radius = 10

    const labelTexture = (text: string, color: string) => {
      const c = document.createElement('canvas')
      c.width = 512
      c.height = 128
      const g = c.getContext('2d') as CanvasRenderingContext2D
      g.font = '600 52px ui-monospace, monospace'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = 'rgba(10,12,13,0.82)'
      const w = Math.min(500, g.measureText(text).width + 40)
      g.beginPath()
      g.roundRect(256 - w / 2, 22, w, 84, 14)
      g.fill()
      g.fillStyle = color
      g.fillText(text.slice(0, 18), 256, 66)
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      return tex
    }

    const clear = () => {
      for (const child of [...world.children]) world.remove(child)
      for (const d of disposables.splice(0)) d.dispose()
      pulses.length = 0
      curves.clear()
    }

    const rebuild = (snap: Snapshot) => {
      clear()
      const pos = new Map<string, import('three').Vector3>()
      const box = new THREE.Box3()
      for (const n of snap.nodes) {
        const v = new THREE.Vector3(n.position.x * SCALE, 0, n.position.y * SCALE)
        pos.set(n.id, v)
        box.expandByPoint(v)
      }
      if (snap.nodes.length > 0) {
        box.getCenter(center)
        radius = Math.max(6, box.getSize(new THREE.Vector3()).length() * 0.5)
        view.current.fit = { tx: center.x, tz: center.z, dist: clamp(radius * 2.7, 8, 90) }
        if (!view.current.userMoved) view.current.refit = true
      }

      for (const n of snap.nodes) {
        const m = meta(n.type)
        const p = pos.get(n.id) as import('three').Vector3
        const np = snap.power?.nodes[n.id]
        const dead =
          np &&
          (np.state === 'no_feed' ||
            np.state === 'off' ||
            np.state === 'wrong_voltage' ||
            np.state === 'tripped' ||
            np.state === 'overload')
        const off = n.config.powered === false
        const color = new THREE.Color(dead || off ? '#3b4148' : m.color)
        const mat = new THREE.MeshStandardMaterial({
          color,
          roughness: 0.4,
          metalness: 0.35,
          emissive: dead ? new THREE.Color('#ef6b5f') : color,
          emissiveIntensity: dead ? 0.35 : off ? 0 : 0.14,
        })
        const dark = new THREE.MeshStandardMaterial({
          color: 0x1b2024,
          roughness: 0.6,
          metalness: 0.4,
        })
        disposables.push(mat, dark)
        const { group, h, w } = makeDevice(THREE, n.type, mat, dark, disposables)
        group.position.set(p.x, 0.06, p.z)
        group.traverse((o) => {
          o.castShadow = true
          o.receiveShadow = true
        })
        world.add(group)

        const baseGeo = new THREE.CylinderGeometry(w * 0.78, w * 0.86, 0.06, 40)
        const baseMat = new THREE.MeshStandardMaterial({ color: 0x161a1c, roughness: 0.7 })
        const base = new THREE.Mesh(baseGeo, baseMat)
        base.position.set(p.x, 0.03, p.z)
        base.receiveShadow = true
        world.add(base)
        disposables.push(baseGeo, baseMat)

        // A light on top: green when the device runs, amber on battery, red when dead.
        const stateColor = np ? POWER_STATE_COLOR[np.state] : off ? '#6b7280' : '#5ec27f'
        const ledGeo = new THREE.SphereGeometry(0.07, 16, 12)
        const ledMat = new THREE.MeshBasicMaterial({ color: stateColor })
        const led = new THREE.Mesh(ledGeo, ledMat)
        led.position.set(p.x + w * 0.32, h + 0.14, p.z + w * 0.32)
        world.add(led)
        disposables.push(ledGeo, ledMat)

        const tex = labelTexture(n.config.hostname ?? n.label, '#e8e6df')
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }),
        )
        sprite.scale.set(2.1, 0.525, 1)
        sprite.position.set(p.x, h + 0.62, p.z)
        sprite.renderOrder = 10
        world.add(sprite)
        disposables.push(tex, sprite.material)
      }

      for (const e of snap.edges) {
        const a = pos.get(e.source)
        const b = pos.get(e.target)
        if (!a || !b) continue
        const isPower =
          e.config?.medium === 'power' ||
          isPowerType(snap.nodes.find((n) => n.id === e.source)?.type ?? '') ||
          isPowerType(snap.nodes.find((n) => n.id === e.target)?.type ?? '')
        const ep = snap.power?.edges[e.id]
        const down = e.config?.status === 'down'
        const lift = isPower ? 0.5 : 0.28
        const mid = a.clone().add(b).multiplyScalar(0.5)
        mid.y = lift + a.distanceTo(b) * 0.06
        const curve = new THREE.QuadraticBezierCurve3(
          a.clone().setY(lift),
          mid,
          b.clone().setY(lift),
        )
        const color = down
          ? '#ef6b5f'
          : isPower
            ? ep?.voltage
              ? VOLTAGE_COLOR[ep.voltage]
              : '#4b5563'
            : '#58a6ff'
        curves.set(e.id, { curve, source: e.source })
        const geo = new THREE.TubeGeometry(curve, 28, isPower ? 0.045 : 0.03, 8, false)
        const mat = new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: isPower && !ep ? 0 : 0.5,
          roughness: 0.4,
        })
        world.add(new THREE.Mesh(geo, mat))
        disposables.push(geo, mat)
        if (isPower && ep && ep.flowW > 0) {
          const pg = new THREE.SphereGeometry(0.085, 12, 10)
          const pm = new THREE.MeshBasicMaterial({ color: 0xffffff })
          for (let i = 0; i < 3; i++) {
            const mesh = new THREE.Mesh(pg, pm)
            world.add(mesh)
            pulses.push({
              mesh,
              curve,
              speed: 0.12 + Math.min(0.5, Math.log10(ep.flowW + 1) * 0.1),
              t: i / 3,
            })
          }
          disposables.push(pg, pm)
        }
      }
      built = snap
    }

    // Packets: one glowing dot per flight on the edge it is crossing, plus the dot of the trace being walked.
    const syncDots = () => {
      const l = live?.current
      const want = new Map<string, { at: import('three').Vector3; color: string }>()
      if (l) {
        for (const f of l.flightsRef.current) {
          if (f.family && !l.enabled[f.family]) continue
          const c = curves.get(f.edgePath[f.hop] ?? '')
          if (!c) continue
          const forward = f.path[f.hop] === c.source
          const t = Math.min(1, Math.max(0, forward ? f.progress : 1 - f.progress))
          want.set(`f-${f.id}`, { at: c.curve.getPoint(t), color: f.color })
        }
        const now = performance.now()
        for (const tr of l.trace) {
          const c = curves.get(tr.id)
          if (!c) continue
          const key = `${tr.id}-${tr.version}-${tr.state}`
          if (!traceStart.has(key)) traceStart.set(key, now)
          const run = Math.min(1, (now - (traceStart.get(key) as number)) / Math.max(120, tr.dur))
          const t = tr.state === 'done' ? (tr.reversed ? 0 : 1) : tr.reversed ? 1 - run : run
          want.set(`t-${tr.id}`, {
            at: c.curve.getPoint(t),
            color: tr.state === 'blocked' ? '#ef6b5f' : '#5ec27f',
          })
        }
        if (traceStart.size > 400) traceStart.clear()
      }
      for (const [key, mesh] of dots) {
        if (want.has(key)) continue
        world.remove(mesh)
        dots.delete(key)
      }
      for (const [key, w] of want) {
        let mesh = dots.get(key)
        if (!mesh) {
          mesh = new THREE.Mesh(dotGeo, dotMat(w.color))
          const halo = new THREE.Mesh(
            dotGeo,
            new THREE.MeshBasicMaterial({
              color: w.color,
              transparent: true,
              opacity: 0.28,
              depthWrite: false,
            }),
          )
          halo.scale.setScalar(2.4)
          mesh.add(halo)
          world.add(mesh)
          dots.set(key, mesh)
        }
        mesh.material = dotMat(w.color)
        mesh.position.copy(w.at)
      }
    }

    // The camera glides to its target so a wheel notch or a key press does not jump.
    const cur = {
      yaw: view.current.yaw,
      pitch: view.current.pitch,
      dist: view.current.dist,
      tx: 0,
      tz: 0,
    }
    const applyCamera = (ease: number) => {
      const v = view.current
      if (v.refit) {
        v.tx = v.fit.tx
        v.tz = v.fit.tz
        v.dist = v.fit.dist
        v.yaw = 0.6
        v.pitch = 0.62
        v.refit = false
      }
      cur.yaw += (v.yaw - cur.yaw) * ease
      cur.pitch += (v.pitch - cur.pitch) * ease
      cur.dist += (v.dist - cur.dist) * ease
      cur.tx += (v.tx - cur.tx) * ease
      cur.tz += (v.tz - cur.tz) * ease
      camera.position.set(
        cur.tx + Math.sin(cur.yaw) * Math.cos(cur.pitch) * cur.dist,
        Math.sin(cur.pitch) * cur.dist,
        cur.tz + Math.cos(cur.yaw) * Math.cos(cur.pitch) * cur.dist,
      )
      camera.lookAt(cur.tx, 0.3, cur.tz)
    }
    // Without an animation loop (reduced motion) the controls draw their own frames, jumping straight to the target.
    view.current.render = () => {
      if (ref.current !== built) rebuild(ref.current)
      applyCamera(1)
      renderer.render(scene, camera)
    }
    return {
      update() {
        if (ref.current !== built) rebuild(ref.current)
        for (const p of pulses) {
          p.t = (p.t + 0.016 * p.speed) % 1
          p.mesh.position.copy(p.curve.getPoint(p.t))
        }
        syncDots()
        applyCamera(0.14)
      },
      dispose() {
        clear()
        grid.geometry.dispose()
        ground.geometry.dispose()
        ;(ground.material as import('three').Material).dispose()
      },
    }
  }
}
