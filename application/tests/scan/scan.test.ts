import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { keepEdits, layout, parseScan, toBuilder } from '../../client/src/lib/home-net.ts'

const device = (id: string, kind: string, parent?: string) => ({ id, kind, parent, name: id, mac: id, ip: `10.0.0.${id.length}` })

describe('network scanner', () => {
  it('passes its own tests against made-up networks', function () {
    this.timeout(30000)
    execFileSync('python3', [fileURLToPath(new URL('./test_scan.py', import.meta.url))], { stdio: 'pipe' })
  })
})

describe('home network tree', () => {
  const deep = () =>
    parseScan({
      netvizScan: 1,
      devices: [
        device('isp', 'router'), device('mesh', 'router', 'isp'), device('sat', 'repeater', 'mesh'), device('sw', 'switch', 'sat'),
        ...Array.from({ length: 14 }, (_, i) => device(`leaf${i}`, 'pc', ['mesh', 'sat', 'sw'][i % 3])),
      ],
    })!

  it('puts no two devices on the same place, however deep', () => {
    const places = [...layout(deep().devices).values()].map((p) => `${p.x},${p.y}`)
    assert.equal(places.length, 18)
    assert.equal(new Set(places).size, 18)
  })

  it('cuts loops, missing parents and unknown types from data it did not make', () => {
    const net = parseScan({
      netvizScan: 1,
      devices: [device('r', 'router'), device('a', 'switch', 'b'), device('b', 'switch', 'a'), device('c', '<img>', 'nobody'), { id: 'r' }],
    })!
    assert.equal(net.devices.length, 4)
    assert.equal(net.devices.filter((d) => !d.parent).length, 1)
    assert.equal(net.devices.find((d) => d.id === 'c')!.kind, 'unknown')
    for (const d of net.devices) {
      let at = d
      for (let i = 0; at.parent && i < 10; i++) at = net.devices.find((x) => x.id === at.parent)!
      assert.equal(at.id, 'r')
    }
    assert.equal(parseScan({ devices: [] }), null)
  })

  it('keeps hand corrections and added switches on the next scan', () => {
    const old = deep()
    old.devices.push({ id: 'added-1', name: 'Desk switch', kind: 'switch', parent: 'sat', link: 'wired', edited: true })
    Object.assign(old.devices.find((d) => d.id === 'leaf0')!, { name: 'My PC', parent: 'added-1', edited: true })
    const next = keepEdits(deep(), old)
    assert.equal(next.devices.find((d) => d.id === 'leaf0')!.name, 'My PC')
    assert.equal(next.devices.find((d) => d.id === 'leaf0')!.parent, 'added-1')
    assert.equal(next.devices.find((d) => d.id === 'added-1')!.parent, 'sat')
  })

  it('gives the builder a switch behind a router with several devices', () => {
    const { nodes, edges } = toBuilder(deep())
    assert.ok(nodes.some((n) => n.id === 'isp' && n.type === 'router'))
    assert.equal(edges.length, nodes.length - 1)
  })
})

describe('devices behind a mesh', () => {
  it('leaves a device with an unknown access point at the router', () => {
    const net = parseScan({
      netvizScan: 1,
      devices: [
        { id: 'r', kind: 'mesh_router' },
        { id: 's', kind: 'mesh_satellite', parent: 'r' },
        { id: 'd', kind: 'unknown', parent: 'r', guess: true },
      ],
    })!
    assert.equal(net.devices.find((d) => d.id === 'd')!.parent, 'r')
  })
})
