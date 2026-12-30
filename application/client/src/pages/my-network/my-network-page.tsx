import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Background, Controls, Handle, Position, ReactFlow, type Node, type NodeChange, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  Check, Cpu, Copy, ExternalLink, HardDrive, Laptop, Monitor, Network, Printer, Router, Server, ShieldCheck,
  Smartphone, Trash2,
} from 'lucide-react'
import { readOwnNetwork, type OwnNetwork } from '../../lib/own-network.ts'
import { SYSTEMS, handOff, keepEdits, loadMyNetwork, saveMyNetwork } from '../../lib/my-network.ts'

type Device = OwnNetwork['nodes'][number]

const KINDS = {
  router: { label: 'Router', Icon: Router, color: '#58a6ff' },
  switch: { label: 'Switch', Icon: Network, color: 'var(--green)' },
  pc: { label: 'Computer', Icon: Monitor, color: 'var(--accent-2)' },
  laptop: { label: 'Laptop', Icon: Laptop, color: 'var(--accent-2)' },
  phone: { label: 'Phone or tablet', Icon: Smartphone, color: 'var(--purple)' },
  printer: { label: 'Printer', Icon: Printer, color: 'var(--orange)' },
  server: { label: 'Server', Icon: Server, color: 'var(--yellow)' },
  nas: { label: 'Storage (NAS)', Icon: HardDrive, color: 'var(--yellow)' },
  iot: { label: 'TV or smart device', Icon: Cpu, color: 'var(--accent)' },
} as const

const kindOf = (type: string) => KINDS[type as keyof typeof KINDS] ?? KINDS.pc

function DeviceNode({ data, selected }: NodeProps<Node<{ device: Device }>>) {
  const { device } = data
  const { Icon, color } = kindOf(device.type)
  return (
    <div
      className="flex w-44 items-center gap-2 rounded-[6px] border bg-[var(--bg-900)] px-2.5 py-2"
      style={{ borderColor: selected ? 'var(--accent)' : 'var(--border-strong)' }}
    >
      <Handle type="target" position={Position.Top} className="!opacity-0" isConnectable={false} />
      <span className="grid size-8 shrink-0 place-items-center rounded-[5px] bg-[var(--bg-800)]" style={{ color }}>
        <Icon size={17} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">{device.label}</span>
        <span className="block truncate font-mono text-xs text-[var(--text-muted)]">
          {device.config.interfaces?.[0]?.ipAddress ?? kindOf(device.type).label}
        </span>
      </span>
      <Handle type="source" position={Position.Bottom} className="!opacity-0" isConnectable={false} />
    </div>
  )
}

const nodeTypes = { device: DeviceNode }

export default function MyNetworkPage() {
  const navigate = useNavigate()
  const [network, setNetwork] = useState(loadMyNetwork)
  const [system, setSystem] = useState(() => (/Mac/.test(navigator.userAgent) ? 1 : /Linux|CrOS/.test(navigator.userAgent) ? 2 : 0))
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<string | null>(null)

  const update = useCallback((next: OwnNetwork | null) => {
    setNetwork(next)
    saveMyNetwork(next)
  }, [])

  const draw = () => {
    const read = readOwnNetwork(text)
    if (!read) return setError('No addresses found. Paste everything the command printed.')
    update(keepEdits(read, network))
    setText('')
    setSelected(null)
  }
  const copy = () => navigator.clipboard.writeText(SYSTEMS[system].command).then(() => setCopied(true), () => {})
  const change = (id: string, patch: Partial<Device>) =>
    network && update({ ...network, nodes: network.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) })

  const nodes = useMemo(
    () => network?.nodes.map((device) => ({ id: device.id, type: 'device', position: device.position, selected: device.id === selected, data: { device } })) ?? [],
    [network, selected],
  )
  const edges = useMemo(
    () => network?.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, style: { stroke: 'var(--border-strong)', strokeWidth: 1.5 } })) ?? [],
    [network],
  )
  const onNodesChange = (changes: NodeChange[]) => {
    for (const c of changes) if (c.type === 'position' && c.position) change(c.id, { position: c.position })
  }

  const device = network?.nodes.find((n) => n.id === selected)
  const panel = 'rounded-lg border border-[var(--border)] bg-[var(--bg-900)] p-4'

  return (
    <div className="flex h-full flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      {/* On a phone the drawing comes first once there is one; before that, the steps do. */}
      <aside className={`${network ? 'order-2' : 'order-1'} flex shrink-0 flex-col gap-4 p-4 lg:order-1 lg:w-[26rem] lg:overflow-y-auto lg:border-r lg:border-[var(--border)] 3xl:w-[30rem]`}>
        <header>
          <h1 className="text-[1.5rem] font-semibold tracking-tight text-[var(--text-primary)]">My network</h1>
          <p className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--text-secondary)]">
            A web page is not allowed to scan your network, so your computer does it. Only do this on a network you own or may look at.
          </p>
        </header>

        {device && (
          <section className={panel} aria-label="Selected device">
            <label className="block text-xs text-[var(--text-secondary)]" htmlFor="device-name">Name</label>
            <input id="device-name" className="input mt-1 w-full" value={device.label} maxLength={40} onChange={(e) => change(device.id, { label: e.target.value })} />
            <label className="mt-2 block text-xs text-[var(--text-secondary)]" htmlFor="device-kind">What it is</label>
            <select id="device-kind" className="input mt-1 w-full" value={device.type} onChange={(e) => change(device.id, { type: e.target.value as Device['type'] })}>
              {Object.entries(KINDS).map(([type, k]) => (
                <option key={type} value={type}>{k.label}</option>
              ))}
            </select>
          </section>
        )}

        <section className={panel}>
          <h2 className="text-[0.875rem] font-semibold text-[var(--text-primary)]">1. Run this on your computer</h2>
          <div className="mt-2 flex gap-1" role="group" aria-label="Operating system">
            {SYSTEMS.map((s, i) => (
              <button
                key={s.name}
                type="button"
                className={i === system ? 'btn-primary' : 'btn-ghost'}
                aria-pressed={i === system}
                onClick={() => {
                  setSystem(i)
                  setCopied(false)
                }}
              >
                {s.name}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-[var(--text-secondary)]">{SYSTEMS[system].open} Paste the line below. It takes a few seconds.</p>
          <code className="mt-2 block max-h-32 overflow-auto break-all rounded-[5px] bg-[var(--bg-950)] p-2 font-mono text-xs leading-5 text-[var(--accent-2)]">
            {SYSTEMS[system].command}
          </code>
          <button type="button" className="btn-ghost mt-2" onClick={copy}>
            {copied ? <Check size={13} className="text-[var(--green)]" /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy command'}
          </button>
        </section>

        <section className={panel}>
          <h2 className="text-[0.875rem] font-semibold text-[var(--text-primary)]">
            <label htmlFor="own-output">2. Paste what it printed</label>
          </h2>
          <textarea
            id="own-output"
            className="input mt-2 h-28 w-full resize-y font-mono text-xs"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setError('')
            }}
            spellCheck={false}
          />
          {error && <p role="alert" className="mt-1 text-xs text-[var(--red)]">{error}</p>}
          <button type="button" className="btn-primary mt-2" onClick={draw} disabled={!text.trim()}>
            {network ? 'Draw it again' : 'Draw my network'}
          </button>
        </section>

        <section className="text-xs leading-relaxed text-[var(--text-secondary)]">
          <h2 className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-[var(--text-primary)]">
            <ShieldCheck size={15} className="text-[var(--green)]" aria-hidden="true" /> What you get
          </h2>
          <p className="mt-1">
            Every address that answered or that your computer knows, your router, and this computer. The text is read in your
            browser and the drawing stays in this browser.
          </p>
          <p className="mt-2">
            It cannot see what a device is (click one to say so), how devices are cabled, whether they use Wi-Fi, other
            subnets, or devices that are switched off.
          </p>
        </section>
      </aside>

      <div className={`relative shrink-0 lg:order-2 lg:h-auto lg:flex-1 ${network ? 'order-1 h-[55dvh]' : 'order-2 h-72'}`}>
        {network ? (
          <>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onNodeClick={(_, n) => setSelected(n.id)}
              onPaneClick={() => setSelected(null)}
              colorMode="dark"
              fitView
              fitViewOptions={{ maxZoom: 1.2, padding: 0.15 }}
              minZoom={0.15}
              nodesConnectable={false}
              deleteKeyCode={null}
            >
              <Background gap={24} />
              <Controls showInteractive={false} />
            </ReactFlow>
            <div className="absolute right-2 top-2 flex gap-2">
              <button
                type="button"
                className="btn-ghost !bg-[var(--bg-900)]"
                onClick={() => {
                  handOff(network)
                  navigate('/network')
                }}
              >
                <ExternalLink size={13} /> Try it in the builder
              </button>
              <button
                type="button"
                className="btn-ghost !bg-[var(--bg-900)]"
                onClick={() => window.confirm('Remove this drawing from your browser?') && update(null)}
              >
                <Trash2 size={13} /> Forget
              </button>
            </div>
          </>
        ) : (
          <div className="grid h-full place-items-center p-6 text-center">
            <div>
              <div className="flex justify-center gap-3" aria-hidden="true">
                {(['router', 'pc', 'phone', 'printer', 'iot'] as const).map((type) => {
                  const { Icon, color } = KINDS[type]
                  return (
                    <span key={type} className="grid size-11 place-items-center rounded-[8px] border border-dashed border-[var(--border-strong)]" style={{ color }}>
                      <Icon size={20} />
                    </span>
                  )
                })}
              </div>
              <p className="mt-4 text-[0.875rem] font-semibold text-[var(--text-primary)]">Your home network appears here</p>
              <p className="mt-1 max-w-[36ch] text-xs text-[var(--text-secondary)]">Run the command, paste the result and press Draw my network.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
