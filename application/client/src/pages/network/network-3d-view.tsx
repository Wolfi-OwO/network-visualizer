import { useMemo, useRef, useState } from 'react'
import { Footprints, HelpCircle, Home, Minus, Plus, X } from 'lucide-react'
import { Scene3D, type SceneBuilder } from './scene-3d.tsx'
import { meta } from './device-catalog.tsx'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { createKit } from './device-models.ts'
import { POWER_STATE_COLOR, VOLTAGE_COLOR } from './power-context.tsx'
import { isPowerType, type PowerReport } from './power-model.ts'
import { fitCamera, modelScales, project, type CameraFit, type Inset, type Solid } from './preview-fit.ts'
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
  /** The card on the home page: framed to its box, enlarged devices, no shadows, and only the names that fit. */
  preview?: boolean
  /** Called once, after the first frame is drawn. */
  onReady?: () => void
  live?: { current: Live }
  nodes: NetworkNode[]
  edges: NetworkEdge[]
  power: PowerReport | null
  /** The device selected in the page, drawn with a ring. */
  selectedId?: string | null
  /** A click on a device selects it, a click on the floor clears the selection. */
  onSelect?: (nodeId: string | null) => void
}

interface Snapshot {
  nodes: NetworkNode[]
  edges: NetworkEdge[]
  power: PowerReport | null
}

// Canvas pixels per world unit: the 2D diagram is in screen pixels, the 3D one in metres of a tabletop.
const SCALE = 1 / 48
// A network of a few thousand canvas pixels is over a hundred units wide, so the camera has to be able to back off
// far enough to frame all of it. A cap of 90 cut off everything past the first building.
const MAX_DIST = 420
const WORLD = 3000

/** Camera state shared between the React controls and the scene loop. */
interface View {
  preview: boolean
  ready?: () => void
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
  fit: CameraFit
  /** Draws one frame now, for reduced-motion users whose scene has no animation loop. */
  render: (() => void) | null
  /** Which device lies under a point of the view (normalised device coordinates), set by the scene. */
  pick: ((x: number, y: number) => string | null) | null
  selectedId: string | null
  /** Walk mode: the camera stands in the scene at eye height instead of circling the network. */
  walk: boolean
  /** Set when walk mode starts, so the scene begins the walk from where the camera is now. */
  walkInit: boolean
  wx: number
  wy: number
  wz: number
  /** Heading uses the same angle as the orbit yaw: forward is (-sin, -cos) on the floor. */
  wyaw: number
  wpitch: number
  /** Movement keys currently held down. */
  held: Set<string>
  /** Moves the walker by dt seconds of the held keys; the scene calls it every frame. */
  advance: ((dt: number) => void) | null
}

const newView = (): View => ({
  preview: false,
  pick: null,
  selectedId: null,
  yaw: 0.6,
  pitch: 0.62,
  dist: 12,
  tx: 0,
  tz: 0,
  walk: false,
  walkInit: false,
  wx: 0,
  wy: 1.4,
  wz: 0,
  wyaw: 0,
  wpitch: -0.2,
  held: new Set<string>(),
  advance: null,
  userMoved: false,
  refit: false,
  fit: { tx: 0, tz: 0, dist: 12, yaw: 0.6, pitch: 0.62 },
  render: null,
})

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** A read-only isometric view of the same network. Editing stays in the 2D diagram. */
export default function Network3DView({ nodes, edges, power, live, selectedId, onSelect, preview, onReady }: Props) {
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
  view.current.selectedId = selectedId ?? null
  view.current.preview = Boolean(preview)
  view.current.ready = onReady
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
    v.dist = clamp(v.dist * factor, 2.5, (v.preview ? Math.max(MAX_DIST, v.fit.dist * 1.5) : MAX_DIST))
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
  const reducedMotion = useMemo(
    () =>
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  )
  const [walking, setWalking] = useState(false)
  const toggleWalk = () => {
    const v = view.current
    v.walk = !v.walk
    v.walkInit = v.walk
    v.held.clear()
    setWalking(v.walk)
    // Back in the orbit view the network is framed again, the walker's spot means nothing there.
    if (!v.walk) v.refit = true
    v.render?.()
  }
  // Looking around: dragging turns the head like a mouse-look, dragging right turns right.
  const look = (dx: number, dy: number) => {
    const v = view.current
    v.wyaw -= dx * 0.005
    v.wpitch = clamp(v.wpitch - dy * 0.004, -1.3, 1.3)
    v.render?.()
  }
  const reset = () => {
    view.current.userMoved = false
    view.current.refit = true
    view.current.render?.()
  }

  const down = useRef<{ x: number; y: number } | null>(null)
  const surface = useRef<HTMLDivElement>(null)
  const ndc = (e: { clientX: number; clientY: number }) => {
    const r = (surface.current as HTMLDivElement).getBoundingClientRect()
    return [
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -(((e.clientY - r.top) / r.height) * 2 - 1),
    ] as const
  }
  const onPointerDown = (e: React.PointerEvent) => {
    down.current = pointers.current.size === 0 ? { x: e.clientX, y: e.clientY } : null
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    last.current.pinch = 0
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) {
      // Hovering: a pointer cursor over a device says it can be clicked.
      if (e.buttons === 0 && surface.current) {
        const hit = view.current.pick?.(...ndc(e))
        surface.current.style.cursor = hit ? 'pointer' : ''
      }
      return
    }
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
    } else if (view.current.walk) {
      look(dx, dy)
    } else if (e.buttons & 2 || e.shiftKey || e.buttons & 4) {
      pan(dx, dy)
    } else {
      orbit(dx, dy)
    }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const start = down.current
    down.current = null
    // A press that barely moved is a click, not a drag: select what is under it.
    if (
      start &&
      e.type === 'pointerup' &&
      e.button === 0 &&
      pointers.current.size === 1 &&
      Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5 &&
      !(e.target as HTMLElement).closest('button, dl')
    ) {
      onSelect?.(view.current.pick?.(...ndc(e)) ?? null)
    }
    pointers.current.delete(e.pointerId)
    last.current.pinch = 0
  }
  const WALK_KEYS = [
    'w',
    'a',
    's',
    'd',
    ' ',
    'c',
    'arrowup',
    'arrowdown',
    'arrowleft',
    'arrowright',
  ]
  const onKeyUp = (e: React.KeyboardEvent) => {
    view.current.held.delete(e.key.toLowerCase())
    if (e.key === 'Shift') view.current.held.delete('shift')
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      toggleWalk()
      return
    }
    const v = view.current
    if (v.walk) {
      const k = e.key.toLowerCase()
      if (e.key === 'Escape') return setHelp(false)
      if (k === '0' || e.key === 'Home') return toggleWalk()
      if (k === '?') return setHelp((h) => !h)
      if (e.shiftKey) v.held.add('shift')
      if (WALK_KEYS.includes(k)) {
        e.preventDefault()
        v.held.add(k)
        // Reduced motion draws no frames of its own, so each press is one visible step.
        if (reducedMotion) {
          v.advance?.(0.25)
          v.render?.()
          v.held.delete(k)
        }
      }
      return
    }
    const step = 28
    const keys: Record<string, () => void> = {
      ArrowLeft: () => orbit(-step, 0),
      ArrowRight: () => orbit(step, 0),
      ArrowUp: () => orbit(0, -step),
      ArrowDown: () => orbit(0, step),
      a: () => pan(step, 0),
      d: () => pan(-step, 0),
      // Forward is away from the camera. pan() adds its second argument along the camera-to-target-opposite axis, so
      // W needs the negative value; the other way round W walked the scene towards the viewer.
      w: () => pan(0, -step),
      s: () => pan(0, step),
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
      ref={surface}
      className="absolute inset-0 cursor-grab touch-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:cursor-grabbing"
      role="application"
      tabIndex={0}
      aria-label="3D network view. Arrow keys turn, W A S D move, plus and minus zoom, 0 resets, F walks through the network, question mark opens help."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={(e) => zoom(e.deltaY > 0 ? 1.1 : 0.9)}
      onDoubleClick={(e) => {
        // Double-clicking a device only selects it; double-clicking the floor frames the network again.
        if (!view.current.pick?.(...ndc(e))) reset()
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={() => view.current.held.clear()}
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
        // A row on phones: the column of five was taller than the dashboard preview and spilled over its figures.
        className="absolute right-3 top-3 z-10 flex flex-col gap-1.5 max-sm:flex-row"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {[
          { label: 'Zoom in', icon: <Plus size={14} />, run: () => zoom(0.8) },
          { label: 'Zoom out', icon: <Minus size={14} />, run: () => zoom(1.25) },
          {
            label: walking ? 'Stop walking' : 'Walk through the network',
            icon: <Footprints size={14} />,
            run: toggleWalk,
            active: walking,
          },
          { label: 'Reset view', icon: <Home size={14} />, run: reset },
          { label: 'Help', icon: <HelpCircle size={14} />, run: () => setHelp((h) => !h) },
        ].map((b) => (
          <button
            key={b.label}
            type="button"
            title={b.label}
            aria-label={b.label}
            aria-pressed={'active' in b ? b.active : undefined}
            onClick={b.run}
            className={`pressable flex h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10 items-center justify-center rounded-[4px] border bg-[var(--bg-900)] transition-colors hover:text-[var(--text-primary)] ${
              'active' in b && b.active
                ? 'border-[var(--accent)] text-[var(--accent)]'
                : 'border-[var(--border-strong)] text-[var(--text-secondary)]'
            }`}
          >
            {b.icon}
          </button>
        ))}
      </div>
      {help && (
        <div
          className="pop-in absolute right-14 top-3 z-10 w-72 max-w-[calc(100%-5rem)] max-h-[calc(100%-1.5rem)] overflow-y-auto max-sm:right-3 max-sm:top-14 max-sm:max-h-[calc(100%-4.5rem)] max-sm:max-w-[calc(100%-1.5rem)] rounded-[4px] border border-[var(--border-strong)] bg-[var(--bg-900)] p-3 text-xs leading-relaxed text-[var(--text-secondary)] shadow-lg"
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
            <dt className="font-mono text-[var(--text-primary)]">F or the feet button</dt>
            <dd>
              Walk through the network at eye height. Hold W A S D to move, drag to look, Shift
              runs, Space and C rise and sink, F or 0 stops
            </dd>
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

function makeBuilder(
  ref: { current: Snapshot },
  view: { current: View },
  live: { current: Live } | undefined,
): SceneBuilder {
  return ({ THREE, scene, camera, renderer }) => {
    const preview = view.current.preview
    renderer.setClearColor(0x000000, 0)
    renderer.shadowMap.enabled = !preview
    renderer.shadowMap.type = THREE.PCFShadowMap

    scene.add(new THREE.HemisphereLight(0xbfd4ff, preview ? 0x59615b : 0x10131a, preview ? 1.8 : 0.9))
    const sun = new THREE.DirectionalLight(0xffffff, 2.2)
    sun.position.set(6, 12, 8)
    sun.castShadow = !preview
    sun.shadow.mapSize.set(4096, 4096)
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.02
    sun.shadow.camera.left = -20
    sun.shadow.camera.right = 20
    sun.shadow.camera.top = 20
    sun.shadow.camera.bottom = -20
    scene.add(sun)

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD, WORLD),
      // Unlit: under the sun and sky lamps a lit floor came out a flat grey that matched nothing else in the app.
      new THREE.MeshBasicMaterial({ color: 0x0c0f10, toneMapped: false }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.01
    ground.receiveShadow = true
    scene.add(ground)
    const grid = preview
      ? new THREE.GridHelper(600, 300, 0x343b36, 0x2a302c)
      : new THREE.GridHelper(600, 300, 0x2a3036, 0x1a1f22)
    scene.add(grid)

    // The far ground fades into the page colour. Without fog the ground ended in a hard edge with a black band
    // above it, because the canvas is transparent over the page.
    const fogColour =
      getComputedStyle(document.documentElement)
        .getPropertyValue(preview ? '--bg-800' : '--bg-950')
        .trim() || '#0f1110'
    scene.fog = new THREE.Fog(fogColour, 60, 400)
    ground.material.color.set(fogColour)

    const world = new THREE.Group()
    scene.add(world)
    const pulses: {
      mesh: import('three').Mesh
      curve: import('three').Curve<import('three').Vector3>
      speed: number
      t: number
    }[] = []
    const disposables: { dispose: () => void }[] = []
    const positions = new Map<string, import('three').Vector3>()
    let built: Snapshot | null = null
    // Every edge's curve, so a packet can be placed on whichever edge it is crossing.
    const curves = new Map<
      string,
      { curve: import('three').Curve<import('three').Vector3>; source: string }
    >()
    // A packet is a flat card lying on the cable: a coloured header band and lines of payload, the way packet
    // diagrams draw it. No glow or sparkle, so it reads as a thing with a size and a direction.
    interface Packet {
      group: import('three').Group
      color: string
    }
    const dots = new Map<string, Packet>()
    const cardGeo = new RoundedBoxGeometry(0.42, 0.05, 0.26, 3, 0.02)
    const faceGeo = new THREE.PlaneGeometry(0.38, 0.22)
    const packetMats = new Map<
      string,
      {
        body: import('three').MeshStandardMaterial
        face: import('three').MeshStandardMaterial
        tex: import('three').CanvasTexture
      }
    >()
    const packetMat = (color: string) => {
      let m = packetMats.get(color)
      if (!m) {
        const c = document.createElement('canvas')
        c.width = 256
        c.height = 152
        const g = c.getContext('2d') as CanvasRenderingContext2D
        g.fillStyle = '#eef1f3'
        g.fillRect(0, 0, 256, 152)
        g.fillStyle = color
        g.fillRect(0, 0, 256, 48)
        g.fillStyle = '#3a4147'
        for (let i = 0; i < 3; i++) g.fillRect(18, 68 + i * 26, i === 2 ? 120 : 220, 10)
        const tex = new THREE.CanvasTexture(c)
        tex.colorSpace = THREE.SRGBColorSpace
        tex.anisotropy = 8
        m = {
          body: new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 }),
          face: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0 }),
          tex,
        }
        packetMats.set(color, m)
      }
      return m
    }
    const makePacket = (color: string): Packet => {
      const m = packetMat(color)
      const group = new THREE.Group()
      const body = new THREE.Mesh(cardGeo, m.body)
      body.castShadow = true
      const face = new THREE.Mesh(faceGeo, m.face)
      face.rotation.x = -Math.PI / 2
      face.position.y = 0.027
      group.add(body, face)
      return { group, color }
    }
    const traceStart = new Map<string, number>()
    const center = new THREE.Vector3()
    let radius = 10

    const labelTexture = (name: string, color: string) => {
      const text = name.length > 18 ? `${name.slice(0, 17)}…` : name
      const c = document.createElement('canvas')
      c.width = 512
      c.height = 128
      const g = c.getContext('2d') as CanvasRenderingContext2D
      g.font = '600 52px ui-monospace, monospace'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = 'rgba(10,12,13,0.82)'
      // The texture has a fixed width, so a long name gets smaller letters: at full size its ends were cut off.
      const room = 460 / g.measureText(text).width
      if (room < 1) g.font = `600 ${Math.floor(52 * room)}px ui-monospace, monospace`
      const w = g.measureText(text).width + 40
      g.beginPath()
      g.roundRect(256 - w / 2, 22, w, 84, 14)
      g.fill()
      g.fillStyle = color
      g.fillText(text, 256, 66)
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      return tex
    }

    // Preview only: the camera fit follows the shape of the card, and names keep one size on screen.
    let solids: Solid[] = []
    let names: { id: string; text: string; x: number; z: number; top: number; weight: number }[] = []
    let eye = 1
    let fitted = { w: 0, h: 0 }
    const labels = new Map<string, import('three').Sprite>()
    const dropLabels = () => {
      for (const sprite of labels.values()) {
        world.remove(sprite)
        sprite.material.map?.dispose()
        sprite.material.dispose()
      }
      labels.clear()
    }
    const frame = () => {
      const { x: w, y: h } = renderer.getSize(new THREE.Vector2())
      fitted = { w, h }
      if (!w || !h || solids.length === 0) return
      // The buttons sit in a column on the right, on phones in a row along the top (the classes of the toolbar below).
      const button = matchMedia('(pointer: coarse)').matches ? 40 : 32
      const row = matchMedia('(max-width: 639px)').matches
      const long = 5 * button + 4 * 6 + 20
      const bar = row
        ? { x0: w - long, x1: w, y0: 0, y1: button + 20 }
        : { x0: w - button - 20, x1: w, y0: 0, y1: long }
      const inset: Inset = {
        left: 16 / w,
        right: (row ? 16 : button + 24) / w,
        top: (row ? button + 24 : 36) / h,
        bottom: 16 / h,
      }
      const fit = fitCamera(solids, w / h, camera.fov, inset)
      view.current.fit = fit
      if (!view.current.userMoved) view.current.refit = true
      grid.scale.setScalar(Math.max(1, Math.round(fit.dist / 40)))

      dropLabels()
      const spriteH = row ? 26 : 30
      const unit = (2 * Math.tan((camera.fov * Math.PI) / 360)) / h
      const taken = [bar]
      const limit = Math.max(6, Math.round((w * h) / 24_000))
      for (const n of [...names].sort((a, b) => b.weight - a.weight)) {
        if (labels.size >= limit) break
        const at = project([{ x: n.x, z: n.z, h: n.top, r: 0 }], fit, w / h, camera.fov)
        const x = ((at[0]!.x + 1) / 2) * w
        const y = (1 - (Math.max(...at.map((q) => q.y)) + 1) / 2) * h
        const half = Math.min(18, n.text.length) * (spriteH / 8) + 6
        const box = { x0: x - half, x1: x + half, y0: y - spriteH * 0.87, y1: y }
        if (box.x0 < 4 || box.x1 > w - 4 || box.y0 < 4) continue
        if (taken.some((t) => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0)) continue
        taken.push(box)
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: labelTexture(n.text, '#e9e6dc'),
            transparent: true,
            depthTest: false,
            sizeAttenuation: false,
            toneMapped: false,
            fog: false,
          }),
        )
        sprite.center.set(0.5, 0)
        sprite.scale.set(spriteH * 4 * unit, spriteH * unit, 1)
        sprite.position.set(n.x, n.top, n.z)
        sprite.renderOrder = 10
        sprite.userData.nodeId = n.id
        labels.set(n.id, sprite)
        world.add(sprite)
      }
    }

    const clear = () => {
      dropLabels()
      for (const child of [...world.children]) world.remove(child)
      for (const d of disposables.splice(0)) d.dispose()
      pulses.length = 0
      curves.clear()
      positions.clear()
    }

    const rebuild = (snap: Snapshot) => {
      clear()
      const kit = createKit(disposables)
      const pos = new Map<string, import('three').Vector3>()
      const box = new THREE.Box3()
      for (const n of snap.nodes) {
        const v = new THREE.Vector3(n.position.x * SCALE, 0, n.position.y * SCALE)
        pos.set(n.id, v)
        positions.set(n.id, v)
        box.expandByPoint(v)
      }
      if (snap.nodes.length > 0) {
        box.getCenter(center)
        radius = Math.max(6, box.getSize(new THREE.Vector3()).length() * 0.5)
        // Perspective makes the near half of the network larger, so aim a little towards the camera or the
        // front row is cut off at the bottom edge.
        view.current.fit = {
          tx: center.x,
          tz: center.z + radius * 0.15,
          dist: clamp(radius * 2.45, 8, MAX_DIST),
          yaw: 0.6,
          pitch: 0.62,
        }
        if (!view.current.userMoved) view.current.refit = true
      }

      const power = new Set(snap.nodes.filter((n) => isPowerType(n.type)).map((n) => n.id))
      const isPowerEdge = (e: NetworkEdge) =>
        e.config?.medium === 'power' || power.has(e.source) || power.has(e.target)
      // A hundred devices at their real size are specks from where the camera has to stand, so the preview enlarges them.
      const scales = new Map<string, number>()
      const weight = new Map<string, number>()
      solids = []
      names = []
      if (preview) {
        const sizes = modelScales(snap.nodes.map((n) => ({ x: n.position.x * SCALE, y: n.position.y * SCALE })))
        snap.nodes.forEach((n, i) => scales.set(n.id, sizes[i]!))
        eye = [...sizes].sort((a, b) => a - b)[sizes.length >> 1] ?? 1
        for (const e of snap.edges)
          for (const id of [e.source, e.target])
            weight.set(id, (weight.get(id) ?? 0) + (isPowerEdge(e) ? 0.2 : 1))
      }

      for (const n of snap.nodes) {
        const m = meta(n.type)
        const s = scales.get(n.id) ?? 1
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
        const model = kit.make(n.type, { accent: m.color, on: !dead && !off })
        const { group } = model
        const h = model.h * s
        const w = model.w * s
        group.scale.setScalar(s)
        group.position.set(p.x, 0.06, p.z)
        group.traverse((o) => {
          o.castShadow = true
          o.receiveShadow = true
        })
        group.userData.nodeId = n.id
        world.add(group)

        const baseGeo = new THREE.CylinderGeometry(w * 0.78, w * 0.86, 0.06, 40)
        // In the preview the disc carries the colour of the device type. Unlit and dimmed, because the brighter light there
        // washed every colour out to white and the models disappeared on top of it.
        const baseMat = preview
          ? new THREE.MeshBasicMaterial({
              color: new THREE.Color(dead || off ? '#6b7280' : m.color).lerp(new THREE.Color('#1c201d'), 0.55),
              toneMapped: false,
            })
          : new THREE.MeshStandardMaterial({ color: 0x161a1c, roughness: 0.7 })
        const base = new THREE.Mesh(baseGeo, baseMat)
        base.position.set(p.x, 0.03, p.z)
        base.receiveShadow = true
        base.userData.nodeId = n.id
        world.add(base)
        disposables.push(baseGeo, baseMat)

        // A light on top: green when the device runs, amber on battery, red when dead.
        const stateColor = np ? POWER_STATE_COLOR[np.state] : off ? '#6b7280' : '#5ec27f'
        const ledGeo = new THREE.SphereGeometry(0.07 * s, 16, 12)
        const ledMat = new THREE.MeshBasicMaterial({ color: stateColor })
        const led = new THREE.Mesh(ledGeo, ledMat)
        led.position.set(p.x + w * 0.32, h + 0.14 * s, p.z + w * 0.32)
        // From far away a green dot over every healthy device is noise, so the preview only marks the others.
        led.visible = !preview || stateColor !== '#5ec27f'
        world.add(led)
        disposables.push(ledGeo, ledMat)

        if (preview) {
          solids.push({ x: p.x, z: p.z, h: h + 0.2 * s, r: w * 0.86 })
          const text = n.config.hostname ?? n.label
          names.push({ id: n.id, text, x: p.x, z: p.z, top: h + 0.25 * s, weight: weight.get(n.id) ?? 0 })
          continue
        }
        const tex = labelTexture(n.config.hostname ?? n.label, '#e8e6df')
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }),
        )
        sprite.scale.set(2.1, 0.525, 1)
        sprite.position.set(p.x, h + 0.62, p.z)
        sprite.renderOrder = 10
        sprite.userData.nodeId = n.id
        world.add(sprite)
        disposables.push(tex, sprite.material)
      }

      if (preview) {
        // The cables arch, so the top of each arch has to stay in view too.
        for (const e of snap.edges) {
          const a = pos.get(e.source)
          const b = pos.get(e.target)
          if (a && b)
            solids.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, h: 0.5 * eye + a.distanceTo(b) * 0.03, r: 0 })
        }
        frame()
      }

      for (const e of snap.edges) {
        const a = pos.get(e.source)
        const b = pos.get(e.target)
        if (!a || !b) continue
        const isPower = isPowerEdge(e)
        const ep = snap.power?.edges[e.id]
        const down = e.config?.status === 'down'
        const lift = (isPower ? 0.5 : 0.28) * (preview ? ((scales.get(e.source) ?? 1) + (scales.get(e.target) ?? 1)) / 2 : 1)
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
              : preview
                ? '#b98a3c'
                : '#4b5563'
            : '#58a6ff'
        curves.set(e.id, { curve, source: e.source })
        const crowded = preview && snap.edges.length > 150
        // Thickness follows the camera distance: a fixed one was thinner than a pixel once the whole network was in view.
        const thick = preview
          ? view.current.fit.dist * (isPower ? 0.0007 : 0.0012)
          : isPower
            ? 0.045
            : 0.03
        const geo = new THREE.TubeGeometry(curve, 28, thick, 8, false)
        const mat = preview
          ? new THREE.MeshBasicMaterial({
              color,
              toneMapped: false,
              fog: false,
              // Hundreds of links from one switch would pile up into a solid sheet that hides the devices under it.
              transparent: crowded,
              opacity: crowded ? 0.5 : 1,
              depthWrite: !crowded,
            })
          : new THREE.MeshStandardMaterial({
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

    // Packets: one parcel per flight on the edge it is crossing, plus the one of the trace being walked.
    const syncDots = () => {
      const l = live?.current
      const want = new Map<
        string,
        {
          curve: import('three').Curve<import('three').Vector3>
          t: number
          dir: number
          color: string
        }
      >()
      if (l) {
        for (const f of l.flightsRef.current) {
          if (f.family && !l.enabled[f.family]) continue
          const c = curves.get(f.edgePath[f.hop] ?? '')
          if (!c) continue
          const forward = f.path[f.hop] === c.source
          const t = Math.min(1, Math.max(0, forward ? f.progress : 1 - f.progress))
          want.set(`f-${f.id}`, { curve: c.curve, t, dir: forward ? 1 : -1, color: f.color })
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
            curve: c.curve,
            t,
            dir: tr.reversed ? -1 : 1,
            color: tr.state === 'blocked' ? '#ef6b5f' : '#5ec27f',
          })
        }
        if (traceStart.size > 400) traceStart.clear()
      }
      for (const [key, pk] of dots) {
        if (want.has(key)) continue
        world.remove(pk.group)
        dots.delete(key)
      }
      for (const [key, w] of want) {
        let pk = dots.get(key)
        if (pk && pk.color !== w.color) {
          world.remove(pk.group)
          pk = undefined
        }
        if (!pk) {
          pk = makePacket(w.color)
          world.add(pk.group)
          dots.set(key, pk)
        }
        const lift = 0.1
        const at = w.curve.getPoint(w.t)
        const tan = w.curve.getTangent(w.t)
        pk.group.position.set(at.x, at.y + lift, at.z)
        // The long side follows the cable, so the card points the way it travels.
        pk.group.rotation.y = Math.atan2(-tan.z * w.dir, tan.x * w.dir)
      }
    }

    // Clicking: a ray from the camera through the point finds the device whose model, plinth or label it meets first.
    const ray = new THREE.Raycaster()
    view.current.pick = (x, y) => {
      ray.setFromCamera(new THREE.Vector2(x, y), camera)
      for (const hit of ray.intersectObjects(world.children, true)) {
        for (let o: import('three').Object3D | null = hit.object; o; o = o.parent) {
          const id = o.userData.nodeId as string | undefined
          if (id) return id
        }
      }
      return null
    }
    // A ring on the floor marks the selected device, like the highlight on a selected card in 2D.
    const ringGeo = new THREE.TorusGeometry(1.05, 0.035, 10, 72)
    const ringMat = new THREE.MeshBasicMaterial({ color: '#f2b84b', toneMapped: false })
    const ring = new THREE.Mesh(ringGeo, ringMat)
    ring.rotation.x = Math.PI / 2
    ring.visible = false
    scene.add(ring)
    const syncRing = (time: number) => {
      const at = view.current.selectedId ? positions.get(view.current.selectedId) : undefined
      ring.visible = Boolean(at)
      if (at) {
        ring.position.set(at.x, 0.09, at.z)
        ring.scale.setScalar(1 + Math.sin(time * 3) * 0.03)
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
    const walkCur = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
    view.current.advance = (dt: number) => {
      const v = view.current
      const h = v.held
      const speed = (h.has('shift') ? 9 : 3.5) * eye * dt
      const f =
        (h.has('w') || h.has('arrowup') ? 1 : 0) - (h.has('s') || h.has('arrowdown') ? 1 : 0)
      const r = (h.has('d') ? 1 : 0) - (h.has('a') ? 1 : 0)
      // Forward is the way the camera faces on the floor, right is a quarter turn clockwise from it.
      v.wx += (-Math.sin(v.wyaw) * f + Math.cos(v.wyaw) * r) * speed
      v.wz += (-Math.cos(v.wyaw) * f - Math.sin(v.wyaw) * r) * speed
      v.wy = clamp(v.wy + ((h.has(' ') ? 1 : 0) - (h.has('c') ? 1 : 0)) * speed, 0.35 * eye, 8 * eye)
      v.wyaw += ((h.has('arrowleft') ? 1 : 0) - (h.has('arrowright') ? 1 : 0)) * 1.8 * dt
      // Keep the walker on the ground plane (WORLD wide); a quarter of it each way stays well inside the fog.
      v.wx = clamp(v.wx, -WORLD / 4, WORLD / 4)
      v.wz = clamp(v.wz, -WORLD / 4, WORLD / 4)
    }
    const applyWalk = (ease: number) => {
      const v = view.current
      if (v.walkInit) {
        // Start from the orbit camera and settle to eye height, still facing the network.
        walkCur.x = v.wx = camera.position.x
        walkCur.y = camera.position.y
        walkCur.z = v.wz = camera.position.z
        walkCur.yaw = v.wyaw = cur.yaw
        walkCur.pitch = -cur.pitch
        v.wy = 1.4 * eye
        v.wpitch = -0.2
        v.walkInit = false
      }
      walkCur.x += (v.wx - walkCur.x) * ease
      walkCur.y += (v.wy - walkCur.y) * ease
      walkCur.z += (v.wz - walkCur.z) * ease
      walkCur.yaw += (v.wyaw - walkCur.yaw) * ease
      walkCur.pitch += (v.wpitch - walkCur.pitch) * ease
      camera.position.set(walkCur.x, walkCur.y, walkCur.z)
      camera.lookAt(
        walkCur.x - Math.sin(walkCur.yaw) * Math.cos(walkCur.pitch),
        walkCur.y + Math.sin(walkCur.pitch),
        walkCur.z - Math.cos(walkCur.yaw) * Math.cos(walkCur.pitch),
      )
    }
    const applyCamera = (ease: number) => {
      const v = view.current
      if (v.walk) return applyWalk(ease === 1 ? 1 : 0.2)
      if (v.refit) {
        v.tx = v.fit.tx
        v.tz = v.fit.tz
        v.dist = v.fit.dist
        v.yaw = v.fit.yaw
        v.pitch = v.fit.pitch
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
      // Keep the nearest ground sharp and let the horizon dissolve, whatever the zoom.
      const fog = scene.fog as import('three').Fog | null
      if (fog) {
        fog.near = cur.dist * 1.4
        fog.far = cur.dist * 5
      }
      camera.lookAt(cur.tx, 0.3, cur.tz)
    }
    // True when the card changed shape: the network is framed again for the new one.
    const reshaped = () => {
      if (!preview) return false
      const { x, y } = renderer.getSize(new THREE.Vector2())
      if (x === fitted.w && y === fitted.h) return false
      frame()
      return true
    }
    // Without an animation loop (reduced motion) the controls draw their own frames, jumping straight to the target.
    view.current.render = () => {
      if (ref.current !== built) rebuild(ref.current)
      reshaped()
      applyCamera(1)
      syncRing(0)
      renderer.render(scene, camera)
    }
    return {
      update() {
        const first = preview && built === null
        if (ref.current !== built) rebuild(ref.current)
        // The preview fades in over the plan, so its first frame is already the framed view and not a flight towards it.
        const snap = reshaped() || first
        for (const p of pulses) {
          p.t = (p.t + 0.016 * p.speed) % 1
          p.mesh.position.copy(p.curve.getPoint(p.t))
        }
        syncDots()
        syncRing(performance.now() / 1000)
        if (view.current.walk) view.current.advance?.(0.016)
        // With reduced motion this is the only frame, so it has to land on the framed view, not 14% of the way.
        applyCamera(snap || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0.14)
        if (view.current.ready) {
          // After this frame is on screen, so the plan underneath is never faded out over an empty canvas.
          requestAnimationFrame(view.current.ready)
          view.current.ready = undefined
        }
      },
      dispose() {
        clear()
        ringGeo.dispose()
        ringMat.dispose()
        cardGeo.dispose()
        faceGeo.dispose()
        for (const m of packetMats.values()) {
          m.body.dispose()
          m.face.dispose()
          m.tex.dispose()
        }
        grid.geometry.dispose()
        ground.geometry.dispose()
        ;(ground.material as import('three').Material).dispose()
      },
    }
  }
}
