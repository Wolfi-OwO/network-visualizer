import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { change, keepEdits, layout, parseScan, toBuilder } from '../../client/src/lib/home-net.ts'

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

  it('does not move your change from a speaker to the soundbar that owns the shared address', () => {
    const net = (devices: object[]) => ({ devices }) as unknown as Parameters<typeof keepEdits>[0]
    const speaker = { ...device('a', 'speaker', 'r'), mac: 'shared', ip: '10.0.0.20' }
    const bar = { ...device('b', 'speaker', 'r'), mac: 'shared', ip: '10.0.0.21' }
    const old = net([device('r', 'router'), change(speaker, { name: 'Kitchen' })])
    const next = keepEdits(net([device('r', 'router'), bar, { ...speaker, mac: undefined, parent: 'b' }]), old)
    const at = (id: string) => next.devices.find((d) => d.id === id)!
    assert.equal(at('a').name, 'Kitchen')
    assert.ok(!at('b').edited)
    // the other way round: the soundbar is asleep and the speaker holds the address again
    const bare = net([device('r', 'router'), change(bar, { name: 'Living room' }), { ...speaker, mac: undefined, parent: 'b' }])
    assert.ok(!keepEdits(net([device('r', 'router'), speaker]), bare).devices.find((d) => d.id === 'a')!.edited)
  })

  it('keeps your change on a device when its hardware address turns out to belong to an unseen extender', () => {
    const net = (devices: object[]) => ({ devices }) as unknown as Parameters<typeof keepEdits>[0]
    const sw = device('sw', 'switch')
    const mine = { ...device('added-1', 'switch', 'sw'), edited: true }
    const a = { ...device('a', 'pc', 'sw'), mac: 'shared', ip: '10.0.0.50' }
    const old = net([sw, mine, change(a, { parent: mine.id })])
    const box = { ...device('hidden-shared', 'repeater', 'sw'), mac: 'shared', ip: undefined }
    const behind = net([sw, box, { ...a, id: 'a2', mac: undefined, parent: box.id }])

    const next = keepEdits(behind, old)
    const at = (id: string) => next.devices.find((d) => d.id === id)
    assert.equal(at('a2')!.parent, mine.id)
    assert.ok(!at(box.id)?.edited)
    // and back again: the next scan does not see the extender
    const again = keepEdits(net([sw, a]), next).devices.find((d) => d.id === 'a')!
    assert.equal(again.parent, mine.id)
  })

  it('lets the switch you added take the place of the one the scan only guessed', () => {
    const net = (devices: object[]) => ({ devices }) as unknown as Parameters<typeof keepEdits>[0]
    const sw = device('sw', 'switch')
    const hidden = device('hidden-sw-3', 'switch', 'sw')
    const first = net([sw, hidden, device('a', 'pc', hidden.id), device('bb', 'pc', hidden.id)])
    const mine = { ...device('added-1', 'switch', 'sw'), edited: true }
    const old = net([
      sw,
      mine,
      ...first.devices.filter((d) => d.parent === hidden.id).map((d) => change(d, { parent: mine.id })),
    ])

    const next = keepEdits(net([...first.devices, device('ccc', 'pc', hidden.id)]), old)
    const parent = Object.fromEntries(next.devices.map((d) => [d.id, d.parent]))
    assert.deepEqual([parent.a, parent.bb, parent.ccc], ['added-1', 'added-1', 'added-1'])
    assert.equal(hidden.id in parent, false)
    assert.ok(hidden.id in Object.fromEntries(keepEdits(first, first).devices.map((d) => [d.id, d.parent])))
  })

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

  it('moves a renamed device to where the new scan saw it', () => {
    const old = deep()
    old.devices = old.devices.map((d) => (d.id === 'leaf1' ? change(d, { name: 'TV upstairs' }) : d))
    const scan = deep()
    scan.devices.find((d) => d.id === 'leaf1')!.parent = 'mesh'
    const next = keepEdits(scan, old).devices.find((d) => d.id === 'leaf1')!
    assert.equal(next.name, 'TV upstairs')
    assert.equal(next.parent, 'mesh')
  })

  it('keeps a place chosen by hand over every later scan, until that place is gone', () => {
    let net = deep()
    net.devices = net.devices.map((d) => (d.id === 'leaf1' ? change(d, { parent: 'isp' }) : d))
    for (let scans = 0; scans < 2; scans++) net = keepEdits(deep(), net)
    assert.equal(net.devices.find((d) => d.id === 'leaf1')!.parent, 'isp')

    net.devices = net.devices.map((d) => (d.id === 'leaf0' ? change(d, { parent: 'sat' }) : d))
    const without = deep()
    without.devices = without.devices.filter((d) => d.id !== 'sat').map((d) => (d.parent === 'sat' ? { ...d, parent: 'mesh' } : d))
    const back = keepEdits(deep(), keepEdits(without, net)).devices.find((d) => d.id === 'leaf0')!
    assert.equal(back.parent, 'mesh')
    assert.ok(!back.fixed!.includes('parent'))
  })

  it('lets a measured place win over one saved by an older version', () => {
    const old = deep()
    Object.assign(old.devices.find((d) => d.id === 'leaf1')!, { parent: 'mesh', edited: true })
    assert.equal(keepEdits(deep(), old).devices.find((d) => d.id === 'leaf1')!.parent, 'sat')
    const unsure = deep()
    unsure.devices.find((d) => d.id === 'leaf1')!.guess = true
    assert.equal(keepEdits(unsure, old).devices.find((d) => d.id === 'leaf1')!.parent, 'mesh')
  })

  it('reads powerline adapters, sockets and power over the cable', () => {
    const [, plug, camera] = parseScan({
      netvizScan: 1,
      devices: [
        { id: 'r', kind: 'router' },
        { id: 'p', kind: 'powerline', parent: 'r', link: 'powerline' },
        { id: 'c', kind: 'camera', parent: 'r', link: 'wired', port: 'Port 4', poe: true },
      ],
    })!.devices
    assert.equal(plug.kind, 'powerline')
    assert.equal(plug.link, 'powerline')
    assert.equal(camera.port, 'Port 4')
    assert.equal(camera.poe, true)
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
