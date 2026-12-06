// Procedural device models for the 3D view.
//
// These are original models drawn after the proportions of real hardware (rack switches, desktop routers, ceiling
// access points, 1U/2U servers, ...). They carry no vendor logos or marks: the vendors' own CAD models and trademarks
// cannot be redistributed in a public app, so the likeness comes from shape, material and port layout instead.

import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

type Mat = THREE.Material
type Disposable = { dispose: () => void }

export interface DeviceOptions {
  /** The device colour from the catalog; used for the status stripe and accents only. */
  accent: string
  /** False when the device is switched off or has no power: dark body, dead LEDs, black screens. */
  on: boolean
}

export interface DeviceModel {
  group: THREE.Group
  /** Height of the tallest part, so labels and the status light sit above it. */
  h: number
  /** Footprint width, which sizes the plinth. */
  w: number
}

export interface Kit {
  make: (type: string, opts: DeviceOptions) => DeviceModel
}

/** A deterministic 0..1 value, so every port row looks the same on every rebuild. */
const hash = (a: number, b = 0) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return s - Math.floor(s)
}

export function createKit(track: Disposable[]): Kit {
  const textures = new Map<string, THREE.CanvasTexture>()
  const materials = new Map<string, Mat>()

  const reg = <T extends Disposable>(d: T): T => {
    track.push(d)
    return d
  }

  const canvasTexture = (
    key: string,
    w: number,
    h: number,
    draw: (g: CanvasRenderingContext2D) => void,
  ) => {
    const cached = textures.get(key)
    if (cached) return cached
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    draw(c.getContext('2d') as CanvasRenderingContext2D)
    const t = reg(new THREE.CanvasTexture(c))
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    textures.set(key, t)
    return t
  }

  const mat = (key: string, make: () => Mat): Mat => {
    const cached = materials.get(key)
    if (cached) return cached
    const m = reg(make())
    materials.set(key, m)
    return m
  }

  // ── Materials ──────────────────────────────────────────────────────────────
  const plastic = (color: string, rough = 0.42) =>
    mat(
      `pl-${color}-${rough}`,
      () =>
        new THREE.MeshPhysicalMaterial({
          color,
          roughness: rough,
          metalness: 0.05,
          clearcoat: 0.45,
          clearcoatRoughness: 0.35,
        }),
    )
  const metal = (color = '#b4bcc4', rough = 0.34) =>
    mat(
      `mt-${color}-${rough}`,
      () => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: rough }),
    )
  const black = (color = '#0f1215') =>
    mat(
      `bk-${color}`,
      () => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.25 }),
    )
  const glass = (opacity = 0.22) =>
    mat(
      `gl-${opacity}`,
      () =>
        new THREE.MeshPhysicalMaterial({
          color: '#9fb4c4',
          roughness: 0.05,
          metalness: 0,
          transparent: true,
          opacity,
          clearcoat: 1,
          depthWrite: false,
        }),
    )
  const led = (color: string) =>
    mat(`led-${color}`, () => new THREE.MeshBasicMaterial({ color, toneMapped: false }))
  const glow = (color: string, intensity = 1.6) =>
    mat(
      `gw-${color}-${intensity}`,
      () =>
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: intensity,
          roughness: 0.4,
        }),
    )
  const textured = (tex: THREE.Texture, opts: { emissive?: boolean; rough?: number } = {}) =>
    mat(
      `tx-${tex.uuid}-${opts.emissive ? 1 : 0}`,
      () =>
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: opts.rough ?? 0.6,
          metalness: 0.15,
          ...(opts.emissive
            ? { emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.9 }
            : {}),
        }),
    )

  // ── Textures ───────────────────────────────────────────────────────────────
  /** Rows of RJ45 jacks with link/activity lights, the front of a switch. */
  const portPanel = (cols: number, rows: number, on: boolean, tint: string) =>
    canvasTexture(`ports-${cols}-${rows}-${on}-${tint}`, cols * 72 + 48, rows * 112 + 40, (g) => {
      const { width: W, height: H } = g.canvas
      g.fillStyle = '#15191c'
      g.fillRect(0, 0, W, H)
      g.fillStyle = tint
      g.fillRect(0, 0, W, 10)
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = 24 + c * 72
          const y = 30 + r * 112
          g.fillStyle = '#050607'
          g.fillRect(x + 6, y + 30, 52, 44)
          g.strokeStyle = '#4b535a'
          g.lineWidth = 3
          g.strokeRect(x + 6, y + 30, 52, 44)
          g.fillStyle = '#b8903c'
          for (let p = 0; p < 8; p++) g.fillRect(x + 12 + p * 5, y + 34, 3, 12)
          if (on) {
            const v = hash(c, r)
            g.fillStyle = v > 0.2 ? '#4be07f' : '#35402f'
            g.fillRect(x + 8, y + 12, 18, 9)
            g.fillStyle = v > 0.55 ? '#ffb347' : '#3a3326'
            g.fillRect(x + 36, y + 12, 18, 9)
          } else {
            g.fillStyle = '#242a2e'
            g.fillRect(x + 8, y + 12, 18, 9)
            g.fillRect(x + 36, y + 12, 18, 9)
          }
        }
      }
    })

  /** A perforated grille: rows of slots, the airflow side of an appliance. */
  const vents = (cols: number, rows: number) =>
    canvasTexture(`vent-${cols}-${rows}`, cols * 40, rows * 40, (g) => {
      g.fillStyle = '#1b2024'
      g.fillRect(0, 0, g.canvas.width, g.canvas.height)
      g.fillStyle = '#050607'
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          g.beginPath()
          g.roundRect(c * 40 + 8, r * 40 + 10, 24, 20, 8)
          g.fill()
        }
    })

  /** Hot-swap drive trays with a handle and an activity light each. */
  const driveBays = (cols: number, rows: number, on: boolean) =>
    canvasTexture(`bays-${cols}-${rows}-${on}`, cols * 128, rows * 140, (g) => {
      g.fillStyle = '#101316'
      g.fillRect(0, 0, g.canvas.width, g.canvas.height)
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const x = c * 128 + 8
          const y = r * 140 + 10
          g.fillStyle = '#272d32'
          g.fillRect(x, y, 112, 118)
          g.strokeStyle = '#3d454c'
          g.lineWidth = 3
          g.strokeRect(x, y, 112, 118)
          g.fillStyle = '#0b0d0f'
          g.fillRect(x + 14, y + 70, 84, 12)
          g.fillStyle = on ? (hash(c, r) > 0.3 ? '#4be07f' : '#ffb347') : '#2b3237'
          g.fillRect(x + 14, y + 18, 14, 8)
        }
    })

  const screen = (kind: 'desktop' | 'phone', on: boolean) =>
    canvasTexture(
      `screen-${kind}-${on}`,
      kind === 'phone' ? 256 : 1024,
      kind === 'phone' ? 512 : 640,
      (g) => {
        const { width: W, height: H } = g.canvas
        if (!on) {
          g.fillStyle = '#050607'
          g.fillRect(0, 0, W, H)
          return
        }
        const bg = g.createLinearGradient(0, 0, W, H)
        bg.addColorStop(0, '#0d1b30')
        bg.addColorStop(1, '#1f4a78')
        g.fillStyle = bg
        g.fillRect(0, 0, W, H)
        if (kind === 'desktop') {
          g.fillStyle = 'rgba(255,255,255,0.1)'
          g.fillRect(70, 70, 520, 330)
          g.fillStyle = 'rgba(255,255,255,0.18)'
          g.fillRect(70, 70, 520, 36)
          g.fillStyle = 'rgba(88,166,255,0.55)'
          g.fillRect(110, 140, 220, 16)
          g.fillRect(110, 176, 380, 12)
          g.fillRect(110, 204, 300, 12)
          g.fillStyle = 'rgba(0,0,0,0.45)'
          g.fillRect(0, H - 46, W, 46)
          g.fillStyle = 'rgba(255,255,255,0.5)'
          for (let i = 0; i < 5; i++) g.fillRect(24 + i * 54, H - 34, 34, 22)
          g.fillStyle = 'rgba(255,255,255,0.14)'
          g.fillRect(620, 150, 330, 230)
        } else {
          g.fillStyle = 'rgba(255,255,255,0.55)'
          g.font = '700 70px system-ui, sans-serif'
          g.textAlign = 'center'
          g.fillText('9:41', W / 2, 150)
          g.fillStyle = 'rgba(255,255,255,0.16)'
          for (let i = 0; i < 4; i++)
            for (let j = 0; j < 3; j++) {
              g.beginPath()
              g.roundRect(30 + i * 52, 230 + j * 74, 42, 42, 10)
              g.fill()
            }
        }
      },
    )

  const keyboard = (on: boolean) =>
    canvasTexture(`keys-${on}`, 1024, 512, (g) => {
      g.fillStyle = '#1b1f23'
      g.fillRect(0, 0, 1024, 512)
      const rowsN = 6
      for (let r = 0; r < rowsN; r++) {
        const keys = r === 5 ? 7 : 14
        const kw = 960 / keys
        for (let k = 0; k < keys; k++) {
          g.fillStyle = on ? '#2e353b' : '#262b30'
          g.beginPath()
          g.roundRect(32 + k * kw + 3, 28 + r * 70, kw - 6, 58, 8)
          g.fill()
        }
      }
    })

  const solarCells = () =>
    canvasTexture('solar', 512, 768, (g) => {
      g.fillStyle = '#0c2347'
      g.fillRect(0, 0, 512, 768)
      g.strokeStyle = '#7fa6d6'
      g.lineWidth = 2
      for (let x = 0; x <= 512; x += 64) {
        g.beginPath()
        g.moveTo(x, 0)
        g.lineTo(x, 768)
        g.stroke()
      }
      for (let y = 0; y <= 768; y += 64) {
        g.beginPath()
        g.moveTo(0, y)
        g.lineTo(512, y)
        g.stroke()
      }
      g.strokeStyle = 'rgba(200,220,255,0.35)'
      g.lineWidth = 5
      for (let x = 32; x < 512; x += 64) {
        g.beginPath()
        g.moveTo(x, 0)
        g.lineTo(x, 768)
        g.stroke()
      }
    })

  const globe = () =>
    canvasTexture('globe', 1024, 512, (g) => {
      g.fillStyle = '#0b2a52'
      g.fillRect(0, 0, 1024, 512)
      for (let y = 0; y < 512; y += 8)
        for (let x = 0; x < 1024; x += 8) {
          const lat = (y / 512 - 0.5) * Math.PI
          const lon = (x / 1024) * Math.PI * 2
          // Overlapping sine fields stand in for continents: land where they sum high.
          const v =
            Math.sin(lon * 2 + 1) * Math.cos(lat * 2.2) +
            Math.sin(lon * 3.7) * 0.6 * Math.cos(lat * 1.3) +
            hash(x, y) * 0.35
          if (v > 0.55) {
            g.fillStyle = '#6fd0a0'
            g.beginPath()
            g.arc(x + 4, y + 4, 3.2, 0, Math.PI * 2)
            g.fill()
          }
        }
      g.strokeStyle = 'rgba(160,200,255,0.22)'
      g.lineWidth = 1
      for (let x = 0; x < 1024; x += 64) {
        g.beginPath()
        g.moveTo(x, 0)
        g.lineTo(x, 512)
        g.stroke()
      }
      for (let y = 0; y < 512; y += 64) {
        g.beginPath()
        g.moveTo(0, y)
        g.lineTo(1024, y)
        g.stroke()
      }
    })

  const outlets = (n: number) =>
    canvasTexture(`outlets-${n}`, n * 96, 128, (g) => {
      g.fillStyle = '#16191c'
      g.fillRect(0, 0, g.canvas.width, 128)
      for (let i = 0; i < n; i++) {
        g.fillStyle = '#050607'
        g.beginPath()
        g.roundRect(i * 96 + 12, 24, 72, 80, 10)
        g.fill()
        g.fillStyle = '#c9a54a'
        g.fillRect(i * 96 + 30, 48, 8, 28)
        g.fillRect(i * 96 + 58, 48, 8, 28)
      }
    })

  // ── Model builder ──────────────────────────────────────────────────────────
  const make = (type: string, opts: DeviceOptions): DeviceModel => {
    const g = new THREE.Group()
    const { on } = opts
    const accent = on ? opts.accent : '#3b4148'
    const ok = on ? '#4be07f' : '#2b3237'
    const body = (c: string) => (on ? c : '#2a2f34')

    const place = <M extends THREE.Mesh>(
      m: M,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0,
    ): M => {
      m.position.set(x, y, z)
      m.rotation.set(rx, ry, rz)
      g.add(m)
      return m
    }
    const rbox = (w: number, h: number, d: number, r = 0.03) =>
      reg(
        new RoundedBoxGeometry(
          w,
          h,
          d,
          4,
          Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001),
        ),
      )
    const cyl = (rt: number, rb: number, h: number, seg = 40) =>
      reg(new THREE.CylinderGeometry(rt, rb, h, seg))
    const plane = (w: number, h: number) => reg(new THREE.PlaneGeometry(w, h))
    const sph = (r: number, seg = 28) =>
      reg(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)))
    const torus = (r: number, t: number) => reg(new THREE.TorusGeometry(r, t, 10, 64))
    const part = (
      geo: THREE.BufferGeometry,
      m: Mat,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0,
    ) => place(new THREE.Mesh(geo, m), x, y, z, rx, ry, rz)
    /** A textured panel laid on a front face, `z` slightly in front of the body. */
    const face = (
      tex: THREE.Texture,
      w: number,
      h: number,
      x: number,
      y: number,
      z: number,
      emissive = false,
    ) => part(plane(w, h), textured(tex, { emissive }), x, y, z)
    const light = (x: number, y: number, z: number, color = ok, r = 0.012) =>
      part(sph(r, 10), led(on ? color : '#2b3237'), x, y, z)
    const bar = (w: number, h: number, x: number, y: number, z: number, color = accent) =>
      part(rbox(w, h, 0.012, 0.004), on ? glow(color, 1.2) : black('#20252a'), x, y, z)

    let h: number
    let w = 1.1

    switch (type) {
      case 'router': {
        // Desktop router: glossy wedge-less slab, three hinged antennas, light bar on the front lip.
        part(rbox(1.3, 0.17, 0.82, 0.07), plastic(body('#1c1f24'), 0.3), 0, 0.1, 0)
        part(rbox(1.18, 0.02, 0.7, 0.01), black('#0b0d0f'), 0, 0.19, 0)
        face(vents(18, 9), 1.0, 0.5, 0, 0.202, 0, false).rotation.x = -Math.PI / 2
        bar(0.5, 0.012, 0, 0.1, 0.416)
        for (let i = 0; i < 5; i++) light(-0.26 + i * 0.13, 0.145, 0.41, i === 4 ? '#ffb347' : ok)
        for (const x of [-0.52, 0, 0.52]) {
          part(sph(0.045, 14), black(), x, 0.2, -0.36)
          part(
            rbox(0.05, 0.78, 0.035, 0.015),
            plastic(body('#15181b'), 0.35),
            x * 1.08,
            0.62,
            -0.38,
            0.1,
            0,
            -x * 0.28,
          )
        }
        h = 1.05
        w = 1.3
        break
      }
      case 'switch':
      case 'l3switch':
      case 'hub': {
        const big = type === 'l3switch'
        const hub = type === 'hub'
        const t = big ? 0.3 : hub ? 0.2 : 0.2
        const ww = hub ? 1.0 : 1.7
        part(
          rbox(ww, t, 0.62, 0.015),
          hub ? plastic(body('#8a8f96'), 0.5) : metal(body('#b8c0c8'), 0.36),
          0,
          t / 2,
          0,
        )
        const cols = hub ? 8 : big ? 24 : 12
        const rows = hub ? 1 : 2
        const pw = hub ? 0.86 : 1.36
        const pt = portPanel(cols, rows, on, accent)
        face(pt, pw, pw * (pt.image.height / pt.image.width), hub ? 0 : -0.06, t / 2, 0.312)
        if (!hub) {
          for (const sx of [-1, 1]) {
            part(
              rbox(0.07, t + 0.03, 0.02, 0.004),
              metal('#8e969e', 0.4),
              sx * (ww / 2 + 0.01),
              t / 2,
              0.31,
            )
            part(
              cyl(0.012, 0.012, 0.03, 10),
              black(),
              sx * (ww / 2 + 0.01),
              t * 0.28,
              0.325,
              Math.PI / 2,
            )
          }
          bar(0.2, 0.014, ww * 0.37, t * 0.82, 0.318)
          for (let i = 0; i < (big ? 4 : 2); i++)
            part(
              rbox(0.07, 0.04, 0.012, 0.004),
              black(),
              ww * 0.37 - 0.08 + i * 0.09,
              t * 0.35,
              0.318,
            )
        } else {
          bar(0.3, 0.012, 0, t * 0.86, 0.312)
        }
        h = t
        w = ww * 0.62
        break
      }
      case 'firewall':
      case 'vpn_gateway':
      case 'ids_ips': {
        part(rbox(1.55, 0.32, 0.78, 0.015), metal(body('#2d3238'), 0.42), 0, 0.16, 0)
        face(vents(14, 3), 0.7, 0.24, -0.38, 0.16, 0.392)
        const pt = portPanel(8, 1, on, accent)
        face(pt, 0.5, 0.5 * (pt.image.height / pt.image.width), 0.28, 0.14, 0.392)
        part(rbox(0.16, 0.1, 0.012, 0.01), black('#06080a'), 0.64, 0.2, 0.392) // status display
        bar(0.4, 0.014, 0.28, 0.285, 0.395)
        if (type === 'vpn_gateway') {
          // padlock: shackle ring above a body
          part(torus(0.04, 0.012), metal('#c8ced4', 0.3), 0.62, 0.4, 0.2, 0, 0, 0)
          part(rbox(0.1, 0.07, 0.04, 0.01), metal('#8e969e', 0.35), 0.62, 0.35, 0.2)
        }
        if (type === 'ids_ips') {
          // sensor eye on the lid
          part(cyl(0.07, 0.08, 0.04, 28), black(), 0.55, 0.34, 0.1)
          part(
            cyl(0.045, 0.045, 0.045, 24),
            on ? glow('#ef6b5f', 1.8) : black('#20252a'),
            0.55,
            0.345,
            0.1,
          )
        }
        h = 0.42
        w = 1.35
        break
      }
      case 'wifiap': {
        // Ceiling disc on a short mounting stem, the way a ceiling access point hangs.
        part(cyl(0.5, 0.52, 0.11, 56), plastic(body('#f1f3f5'), 0.28), 0, 0.62, 0)
        part(cyl(0.46, 0.5, 0.03, 56), plastic(body('#e3e7ea'), 0.5), 0, 0.555, 0)
        part(torus(0.17, 0.014), on ? glow(accent, 2.2) : black('#20252a'), 0, 0.68, 0, Math.PI / 2)
        part(cyl(0.05, 0.05, 0.3, 14), metal('#9aa3ab', 0.4), 0, 0.4, 0)
        part(cyl(0.2, 0.2, 0.02, 32), metal('#7d858c', 0.45), 0, 0.24, 0)
        h = 0.85
        w = 1.1
        break
      }
      case 'mesh_router':
      case 'mesh_satellite': {
        // A mesh node: a glossy white tower with a vented flank and a light ring on top. The router is the taller
        // one and carries its own uplink port; satellites are shorter.
        const router = type === 'mesh_router'
        const th = router ? 0.95 : 0.74
        part(cyl(0.3, 0.34, th, 56), plastic(body('#f3f4f6'), 0.26), 0, th / 2 + 0.02, 0)
        part(cyl(0.3, 0.3, 0.02, 56), plastic(body('#dfe3e6'), 0.4), 0, th + 0.03, 0)
        part(
          torus(0.2, 0.014),
          on ? glow(accent, 2.4) : black('#20252a'),
          0,
          th + 0.045,
          0,
          Math.PI / 2,
        )
        face(vents(5, 9), 0.3, th * 0.55, 0, th * 0.45, 0.322)
        part(cyl(0.34, 0.36, 0.04, 56), plastic(body('#c9ced2'), 0.5), 0, 0.02, 0)
        if (router) part(rbox(0.12, 0.05, 0.02, 0.006), black('#101214'), 0, 0.12, 0.33)
        h = th + 0.15
        w = 0.9
        break
      }
      case 'wifi_repeater': {
        // Plug-in extender seated in a wall socket.
        part(rbox(0.62, 0.9, 0.04, 0.02), plastic('#d9dde0', 0.5), 0, 0.46, -0.2)
        part(cyl(0.2, 0.2, 0.03, 32), plastic('#c8cdd1', 0.55), 0, 0.46, -0.17, Math.PI / 2)
        part(rbox(0.42, 0.62, 0.24, 0.05), plastic(body('#f4f5f6'), 0.32), 0, 0.46, -0.04)
        for (const x of [-0.07, 0.07])
          part(rbox(0.025, 0.1, 0.05, 0.005), metal('#c9a54a', 0.3), x, 0.46, -0.18)
        bar(0.22, 0.022, 0, 0.62, 0.082)
        for (let i = 0; i < 3; i++)
          light(-0.08 + i * 0.08, 0.5, 0.082, i === 2 ? '#ffb347' : ok, 0.016)
        part(cyl(0.012, 0.012, 0.28, 8), plastic('#e9ebed', 0.4), 0.17, 0.92, -0.04, 0, 0, -0.18)
        part(cyl(0.012, 0.012, 0.28, 8), plastic('#e9ebed', 0.4), -0.17, 0.92, -0.04, 0, 0, 0.18)
        h = 1.1
        w = 1.0
        break
      }
      case 'load_balancer':
      case 'proxy':
      case 'api_gateway': {
        part(rbox(1.55, 0.34, 0.8, 0.015), metal(body('#262b31'), 0.45), 0, 0.17, 0)
        for (const x of [-0.5, -0.22]) {
          part(cyl(0.12, 0.12, 0.02, 32), black('#06080a'), x, 0.17, 0.4, Math.PI / 2)
          part(torus(0.1, 0.008), metal('#555e66', 0.4), x, 0.17, 0.412)
        }
        const pt = portPanel(6, 1, on, accent)
        face(pt, 0.46, 0.46 * (pt.image.height / pt.image.width), 0.3, 0.17, 0.4)
        for (let i = 0; i < 6; i++)
          bar(
            0.03,
            0.1 * (0.5 + hash(i) * 0.5),
            0.62 + i * 0.045,
            0.14 + i * 0.01,
            0.4,
            i < 4 ? ok : '#ffb347',
          )
        bar(0.5, 0.012, -0.4, 0.31, 0.4)
        h = 0.45
        w = 1.35
        break
      }
      case 'server':
      case 'mailserver':
      case 'dns':
      case 'dhcp':
      case 'fileserver': {
        // 2U rack server: tray of 2.5" drive bays, power button, ears.
        part(rbox(1.55, 0.52, 0.86, 0.015), metal(body('#20252a'), 0.45), 0, 0.26, 0)
        const bays = driveBays(8, 2, on)
        face(bays, 1.14, 1.14 * (bays.image.height / bays.image.width), 0.12, 0.26, 0.432)
        for (const sx of [-1, 1])
          part(rbox(0.07, 0.54, 0.02, 0.004), metal('#8e969e', 0.4), sx * 0.8, 0.26, 0.42)
        part(cyl(0.035, 0.035, 0.02, 20), black('#06080a'), -0.64, 0.38, 0.435, Math.PI / 2)
        part(torus(0.033, 0.005), on ? glow('#4be07f', 2) : black('#20252a'), -0.64, 0.38, 0.446)
        bar(0.12, 0.012, -0.64, 0.14, 0.438)
        h = 0.56
        w = 1.35
        break
      }
      case 'database':
      case 'virtualhost': {
        // Full rack cabinet: frame, glass door, stacked units glowing behind it.
        part(rbox(0.96, 1.86, 0.96, 0.03), black('#161a1e'), 0, 0.93, 0)
        part(rbox(0.88, 1.74, 0.86, 0.02), black('#0b0d0f'), 0, 0.93, 0.05)
        const units = type === 'database' ? 7 : 9
        for (let i = 0; i < units; i++) {
          const y = 0.2 + i * (1.5 / units)
          part(
            rbox(0.82, 1.5 / units - 0.045, 0.06, 0.008),
            metal(body('#3a4046'), 0.5),
            0,
            y,
            0.45,
          )
          light(-0.34, y, 0.485, i % 4 === 3 ? '#ffb347' : ok, 0.014)
          light(-0.28, y, 0.485, ok, 0.014)
          bar(0.3, 0.012, 0.18, y, 0.485, i === units - 1 ? accent : '#46505a')
        }
        part(plane(0.88, 1.7), glass(0.18), 0, 0.93, 0.502)
        part(cyl(0.34, 0.34, 0.04, 36), black('#06080a'), 0, 1.88, 0)
        for (const [x, z] of [
          [-0.4, -0.4],
          [0.4, -0.4],
          [-0.4, 0.4],
          [0.4, 0.4],
        ] as const)
          part(cyl(0.035, 0.035, 0.04, 12), metal('#555e66', 0.4), x, 0.0, z)
        h = 1.95
        w = 1.3
        break
      }
      case 'nas': {
        // Desktop 4-bay NAS: rounded block, four tray fronts, one light each.
        part(rbox(0.74, 0.92, 0.62, 0.06), plastic(body('#2b3035'), 0.4), 0, 0.47, 0)
        for (let i = 0; i < 4; i++) {
          const y = 0.15 + i * 0.2
          part(rbox(0.6, 0.15, 0.02, 0.012), plastic(body('#3c434a'), 0.5), 0, y, 0.31)
          light(-0.25, y, 0.325, i === 3 ? '#ffb347' : ok, 0.014)
          part(rbox(0.3, 0.012, 0.012, 0.004), black(), 0.08, y - 0.03, 0.325)
        }
        bar(0.18, 0.016, 0.2, 0.86, 0.312)
        h = 0.95
        w = 1.0
        break
      }
      case 'storage': {
        // 2U disk array: three rows of bays.
        part(rbox(1.55, 0.78, 0.9, 0.015), metal(body('#242a30'), 0.45), 0, 0.39, 0)
        const bays = driveBays(12, 3, on)
        face(bays, 1.4, 1.4 * (bays.image.height / bays.image.width), 0, 0.39, 0.452)
        bar(0.3, 0.014, -0.5, 0.74, 0.455)
        h = 0.82
        w = 1.4
        break
      }
      case 'pc': {
        // Mid tower with a mesh front, a 24" monitor and keyboard.
        part(rbox(0.44, 0.96, 0.78, 0.035), plastic(body('#1c2025'), 0.38), -0.78, 0.5, 0)
        face(vents(8, 14), 0.3, 0.74, -0.78, 0.5, 0.392)
        bar(0.03, 0.78, -0.62, 0.5, 0.392)
        part(cyl(0.025, 0.025, 0.02, 20), black('#06080a'), -0.78, 0.9, 0.4, Math.PI / 2)
        part(torus(0.023, 0.004), on ? glow('#4be07f', 2) : black('#20252a'), -0.78, 0.9, 0.41)
        part(rbox(1.0, 0.6, 0.05, 0.03), black('#0b0d0f'), 0.22, 0.78, -0.02)
        face(screen('desktop', on), 0.92, 0.52, 0.22, 0.78, 0.0072, on)
        part(cyl(0.045, 0.06, 0.34, 18), metal('#8e969e', 0.4), 0.22, 0.34, -0.06)
        part(rbox(0.46, 0.025, 0.3, 0.01), metal('#8e969e', 0.4), 0.22, 0.014, -0.02)
        part(rbox(0.62, 0.025, 0.2, 0.012), plastic(body('#2a2f34'), 0.5), 0.22, 0.02, 0.38)
        part(rbox(0.07, 0.03, 0.11, 0.015), plastic(body('#2a2f34'), 0.5), 0.66, 0.02, 0.38)
        h = 1.2
        w = 1.5
        break
      }
      case 'laptop': {
        // Aluminium clamshell, opened to about 105 degrees.
        part(rbox(1.06, 0.045, 0.72, 0.022), metal(body('#aab2ba'), 0.38), 0, 0.03, 0.12)
        const kb = keyboard(on)
        face(kb, 0.86, 0.43, 0, 0.0535, 0.07).rotation.x = -Math.PI / 2
        part(rbox(0.3, 0.004, 0.19, 0.006), metal('#9aa3ab', 0.4), 0, 0.055, 0.34)
        const lid = new THREE.Group()
        lid.position.set(0, 0.055, -0.24)
        lid.rotation.x = -0.28
        g.add(lid)
        const lidBack = new THREE.Mesh(rbox(1.06, 0.72, 0.026, 0.02), metal(body('#aab2ba'), 0.38))
        lidBack.position.set(0, 0.36, 0)
        lid.add(lidBack)
        const scr = new THREE.Mesh(
          plane(0.98, 0.62),
          textured(screen('desktop', on), { emissive: on }),
        )
        scr.position.set(0, 0.37, 0.0135)
        lid.add(scr)
        h = 0.95
        w = 1.2
        break
      }
      case 'phone': {
        part(rbox(0.36, 0.74, 0.05, 0.06), metal(body('#2c3238'), 0.35), 0, 0.4, 0, -0.22)
        part(
          plane(0.32, 0.68),
          textured(screen('phone', on), { emissive: on }),
          0,
          0.4 + 0.0262 * Math.sin(0.22),
          0.0262 * Math.cos(0.22),
          -0.22,
        )
        part(rbox(0.2, 0.04, 0.2, 0.015), metal('#6c747c', 0.4), 0, 0.02, -0.05)
        h = 0.8
        w = 0.8
        break
      }
      case 'printer': {
        part(rbox(1.08, 0.36, 0.78, 0.04), plastic(body('#dfe2e5'), 0.5), 0, 0.2, 0)
        part(rbox(1.08, 0.12, 0.78, 0.035), plastic(body('#c9cdd1'), 0.4), 0, 0.44, -0.02)
        part(rbox(0.86, 0.012, 0.56, 0.006), glass(0.5), 0, 0.5, -0.02)
        part(rbox(0.7, 0.16, 0.04, 0.01), plastic(body('#f1f3f5'), 0.55), 0, 0.12, 0.4)
        part(rbox(0.6, 0.012, 0.3, 0.003), plastic('#ffffff', 0.8), 0, 0.36, 0.36)
        part(
          rbox(0.26, 0.012, 0.16, 0.004),
          on ? glow(accent, 0.5) : black('#20252a'),
          0.34,
          0.425,
          0.4,
        )
        light(0.28, 0.48, 0.2, ok, 0.014)
        h = 0.6
        w = 1.2
        break
      }
      case 'iot': {
        // A smart hub puck with a light ring and a short antenna.
        part(cyl(0.34, 0.36, 0.2, 48), plastic(body('#e6e9ec'), 0.32), 0, 0.12, 0)
        part(torus(0.3, 0.014), on ? glow(accent, 2.2) : black('#20252a'), 0, 0.23, 0, Math.PI / 2)
        part(cyl(0.012, 0.012, 0.32, 8), black(), 0.2, 0.42, -0.1)
        part(sph(0.055, 16), plastic(body('#e6e9ec'), 0.3), 0.2, 0.6, -0.1)
        h = 0.7
        w = 0.9
        break
      }
      case 'isp': {
        // Carrier exchange: a concrete block, roof plant, door, lit windows and a lattice mast with a dish.
        part(rbox(1.4, 0.95, 1.0, 0.03), plastic(body('#9aa0a6'), 0.85), 0, 0.48, 0)
        part(rbox(1.46, 0.05, 1.06, 0.01), plastic(body('#5e646a'), 0.8), 0, 0.97, 0)
        part(rbox(0.3, 0.55, 0.02, 0.005), black('#262b30'), -0.4, 0.28, 0.51)
        for (let i = 0; i < 3; i++)
          part(
            rbox(0.22, 0.16, 0.012, 0.004),
            on ? glow('#ffe3a1', 1.2) : black('#20252a'),
            0.02 + i * 0.3,
            0.55,
            0.505,
          )
        part(rbox(0.3, 0.2, 0.3, 0.02), metal('#b5bcc2', 0.45), -0.35, 1.1, -0.2)
        for (const [x, z] of [
          [0.45, -0.3],
          [0.62, -0.3],
          [0.45, -0.1],
          [0.62, -0.1],
        ] as const)
          part(cyl(0.012, 0.012, 1.3, 6), metal('#c4c9ce', 0.4), x, 1.6, z)
        for (let i = 0; i < 4; i++)
          part(rbox(0.2, 0.012, 0.2, 0.004), metal('#c4c9ce', 0.4), 0.535, 1.1 + i * 0.3, -0.2)
        part(sph(0.15, 20), plastic('#eef0f2', 0.4), 0.54, 2.0, -0.1)
        part(sph(0.025, 10), led(on ? '#ef6b5f' : '#2b3237'), 0.54, 2.3, -0.2)
        h = 2.4
        w = 1.4
        break
      }
      case 'www': {
        // The internet as a globe on a plinth.
        const globeMesh = part(
          sph(0.62, 64),
          mat(
            `globe-${on}`,
            () =>
              new THREE.MeshStandardMaterial({
                map: globe(),
                roughness: 0.5,
                metalness: 0.1,
                emissive: '#0a1d3a',
                emissiveIntensity: on ? 0.5 : 0.05,
              }),
          ),
          0,
          0.95,
          0,
        )
        globeMesh.rotation.y = 0.8
        part(torus(0.7, 0.012), metal('#c8ced4', 0.3), 0, 0.95, 0, Math.PI / 2.4, 0, 0.3)
        part(cyl(0.24, 0.3, 0.3, 36), metal('#59626a', 0.4), 0, 0.15, 0)
        part(cyl(0.04, 0.04, 0.22, 12), metal('#c8ced4', 0.3), 0, 0.4, 0)
        h = 1.7
        w = 1.2
        break
      }
      // ── Power ──────────────────────────────────────────────────────────────
      case 'power_grid': {
        // Lattice pylon: four tapering legs, two cross arms, insulator strings.
        for (const [x, z] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const)
          part(
            rbox(0.04, 2.4, 0.04, 0.005),
            metal('#8a949e', 0.45),
            x * 0.22,
            1.2,
            z * 0.22,
            z * 0.05,
            0,
            -x * 0.08,
          )
        for (let i = 0; i < 5; i++)
          part(
            rbox(0.56 - i * 0.07, 0.025, 0.025, 0.004),
            metal('#8a949e', 0.45),
            0,
            0.3 + i * 0.4,
            0,
          )
        for (const y of [2.0, 2.4]) {
          part(rbox(1.6, 0.04, 0.04, 0.006), metal('#8a949e', 0.45), 0, y, 0)
          for (const x of [-0.7, 0.7])
            part(cyl(0.025, 0.025, 0.22, 8), plastic('#cfd6d0', 0.4), x, y - 0.12, 0)
        }
        h = 2.6
        w = 1.2
        break
      }
      case 'solar': {
        // Two panels on a ground frame, tilted towards the sun.
        const cells = solarCells()
        for (const x of [-0.5, 0.5]) {
          // The slab and its cell plane share one tilt so the cells sit exactly on the frame.
          part(rbox(0.92, 0.04, 1.2, 0.01), metal('#aab2ba', 0.35), x, 0.55, 0, 0.5)
          part(
            plane(0.86, 1.14),
            textured(cells, { rough: 0.25 }),
            x,
            0.55 + 0.0225 * Math.cos(0.5),
            0.0225 * Math.sin(0.5),
            0.5 - Math.PI / 2,
          )
        }
        part(rbox(1.5, 0.04, 0.04, 0.005), metal('#7d858c', 0.4), 0, 0.2, 0.18)
        for (const x of [-0.7, 0, 0.7])
          part(rbox(0.04, 0.5, 0.04, 0.005), metal('#7d858c', 0.4), x, 0.25, 0.3)
        h = 1.2
        w = 1.4
        break
      }
      case 'generator': {
        // Diesel gen-set on a skid: engine block, alternator, radiator, exhaust, control panel.
        part(rbox(1.5, 0.08, 0.8, 0.01), black('#20252a'), 0, 0.05, 0)
        part(rbox(1.5, 0.62, 0.78, 0.04), plastic(on ? '#d9a21b' : '#4a4630', 0.5), 0, 0.42, 0)
        part(cyl(0.26, 0.26, 0.5, 32), metal('#4a5259', 0.45), -0.4, 0.45, 0, 0, 0, Math.PI / 2)
        face(vents(6, 6), 0.36, 0.5, 0.58, 0.42, 0.392)
        part(rbox(0.3, 0.3, 0.02, 0.01), black('#101315'), -0.3, 0.55, 0.4)
        part(
          rbox(0.2, 0.08, 0.012, 0.004),
          on ? glow('#4be07f', 1.2) : black('#20252a'),
          -0.3,
          0.62,
          0.412,
        )
        part(cyl(0.05, 0.05, 0.46, 14), metal('#3a4046', 0.5), 0.55, 0.95, -0.2)
        part(cyl(0.06, 0.05, 0.05, 14), black(), 0.55, 1.2, -0.2)
        h = 1.3
        w = 1.5
        break
      }
      case 'transformer': {
        // Pad-mount transformer: finned tank, three ribbed bushings.
        part(rbox(0.96, 0.78, 0.8, 0.03), plastic(body('#5f7d5e'), 0.5), 0, 0.46, 0)
        for (let i = 0; i < 9; i++)
          part(
            rbox(0.04, 0.6, 0.08, 0.004),
            plastic(body('#4f6a4e'), 0.55),
            -0.4 + i * 0.1,
            0.44,
            0.44,
          )
        for (const x of [-0.3, 0, 0.3]) {
          part(cyl(0.05, 0.05, 0.1, 14), black('#101315'), x, 0.92, 0)
          for (let k = 0; k < 4; k++)
            part(
              cyl(0.085 - k * 0.012, 0.085 - k * 0.012, 0.045, 18),
              plastic('#e9dfd0', 0.35),
              x,
              1.0 + k * 0.07,
              0,
            )
        }
        part(
          rbox(0.16, 0.12, 0.012, 0.005),
          on ? glow('#ffc857', 1.1) : black('#20252a'),
          0.32,
          0.7,
          0.41,
        )
        h = 1.4
        w = 1.2
        break
      }
      case 'breaker': {
        // Wall cabinet with a big lever and a window.
        part(rbox(0.78, 1.0, 0.36, 0.03), metal(body('#7d8890'), 0.5), 0, 0.5, 0)
        part(rbox(0.5, 0.5, 0.02, 0.01), black('#101315'), 0, 0.62, 0.185)
        part(
          rbox(0.14, 0.3, 0.06, 0.02),
          plastic(on ? '#ef6b5f' : '#4a4d50', 0.35),
          0,
          0.62,
          0.22,
          on ? -0.35 : 0.35,
        )
        part(
          rbox(0.5, 0.1, 0.012, 0.004),
          on ? glow('#4be07f', 1.0) : black('#20252a'),
          0,
          0.2,
          0.188,
        )
        h = 1.05
        w = 1.0
        break
      }
      case 'pdu': {
        // Rack power strip with a row of outlets and a current meter.
        part(rbox(1.5, 0.22, 0.4, 0.02), metal(body('#2d3238'), 0.45), 0, 0.12, 0)
        const o = outlets(8)
        face(o, 1.14, 1.14 * (o.image.height / o.image.width), -0.08, 0.12, 0.202)
        part(
          rbox(0.16, 0.1, 0.012, 0.004),
          on ? glow('#ffc857', 1.2) : black('#20252a'),
          0.6,
          0.13,
          0.205,
        )
        h = 0.3
        w = 1.3
        break
      }
      case 'ups': {
        // Tower UPS: front LCD, battery bar, vented flanks.
        part(rbox(0.9, 1.16, 0.8, 0.05), plastic(body('#252a30'), 0.4), 0, 0.6, 0)
        part(rbox(0.5, 0.14, 0.012, 0.006), black('#06080a'), 0, 0.88, 0.402)
        part(
          rbox(0.4, 0.045, 0.012, 0.004),
          on ? glow('#4be07f', 1.3) : black('#20252a'),
          0,
          0.88,
          0.41,
        )
        for (let i = 0; i < 5; i++)
          part(
            rbox(0.07, 0.04, 0.012, 0.004),
            on ? glow(i < 4 ? '#4be07f' : '#ffc857', 1.4) : black('#20252a'),
            -0.2 + i * 0.1,
            0.7,
            0.402,
          )
        face(vents(10, 5), 0.6, 0.3, 0, 0.3, 0.404)
        h = 1.25
        w = 1.1
        break
      }
      default: {
        part(sph(0.5, 32), plastic(body('#c8ced4'), 0.4), 0, 0.55, 0)
        h = 1.2
      }
    }
    return { group: g, h, w }
  }

  return { make }
}
