import { useMemo, useRef } from 'react'
import { Scene3D, type SceneBuilder } from './scene-3d.tsx'
import { meta } from './device-catalog.tsx'
import { POWER_STATE_COLOR, VOLTAGE_COLOR } from './power-context.tsx'
import { isPowerType, type PowerReport } from './power-model.ts'
import type { NetworkEdge, NetworkNode } from '../../types/index.ts'

interface Props {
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

/** A read-only isometric view of the same network. Editing stays in the 2D diagram. */
export default function Network3DView({ nodes, edges, power }: Props) {
  const ref = useRef<Snapshot>({ nodes, edges, power })
  ref.current = useMemo(() => ({ nodes, edges, power }), [nodes, edges, power])
  const build = useMemo<SceneBuilder>(() => makeBuilder(ref), [])
  return (
    <div className="absolute inset-0" role="img" aria-label="Isometric 3D view of the network">
      <Scene3D
        build={build}
        fallback={
          <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
            3D view needs WebGL. Switch back to 2D to keep editing.
          </div>
        }
        className="h-full w-full"
      />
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
    case 'router':
    case 'l3switch':
    case 'firewall':
    case 'wifiap':
    case 'vpn_gateway':
      add(box(1.3, 0.24, 0.8), mat, 0, 0.12, 0)
      for (const x of [-0.45, 0.45]) add(cyl(0.025, 0.55, 6), dark, x, 0.5, -0.25)
      h = 0.8
      break
    case 'switch':
    case 'hub':
      add(box(1.5, 0.2, 0.6), mat, 0, 0.1, 0)
      for (let i = -3; i <= 3; i++) add(box(0.1, 0.07, 0.04), dark, i * 0.18, 0.12, 0.31)
      h = 0.25
      break
    case 'server':
    case 'database':
    case 'mailserver':
    case 'fileserver':
    case 'dns':
    case 'dhcp':
    case 'virtualhost':
    case 'storage':
    case 'nas':
      add(box(0.8, 1.6, 0.8), mat, 0, 0.8, 0)
      for (let i = 0; i < 5; i++) add(box(0.7, 0.05, 0.03), dark, 0, 0.3 + i * 0.28, 0.41)
      h = 1.6
      break
    case 'pc':
    case 'laptop':
      add(box(0.9, 0.55, 0.06), dark, 0, 0.62, 0)
      add(box(0.85, 0.5, 0.03), mat, 0, 0.62, 0.04)
      add(box(0.12, 0.3, 0.1), dark, 0, 0.15, -0.05)
      add(box(0.5, 0.03, 0.3), dark, 0, 0.015, 0.05)
      h = 0.95
      break
    case 'phone':
    case 'iot':
    case 'printer':
      add(box(0.5, 0.7, 0.5), mat, 0, 0.35, 0)
      h = 0.7
      break
    default: // isp, www, cloud
      add(new THREE.SphereGeometry(0.6, 24, 16), mat, 0, 0.6, 0)
      h = 1.2
  }
  return { group: g, h, w: 1.1 }
}

function makeBuilder(ref: { current: Snapshot }): SceneBuilder {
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
        sprite.scale.set(2.6, 0.65, 1)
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

    let yaw = 0.6
    return {
      update(time, pointer) {
        if (ref.current !== built) rebuild(ref.current)
        for (const p of pulses) {
          p.t = (p.t + 0.016 * p.speed) % 1
          p.mesh.position.copy(p.curve.getPoint(p.t))
        }
        // The pointer swings the camera around the network; at rest it drifts a little so depth reads.
        const target = 0.6 + pointer.x * 0.9 + Math.sin(time * 0.15) * 0.06
        yaw += (target - yaw) * 0.06
        const dist = radius * 1.35
        camera.position.set(
          center.x + Math.sin(yaw) * dist,
          radius * (0.8 - pointer.y * 0.25),
          center.z + Math.cos(yaw) * dist,
        )
        camera.lookAt(center.x, 0.3, center.z)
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
