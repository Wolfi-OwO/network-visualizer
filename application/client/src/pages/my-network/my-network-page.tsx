import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, Copy, ExternalLink, LoaderCircle, Monitor, PanelLeftClose, PanelLeftOpen, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { handOff, systems } from '../../lib/my-network.ts'
import {
  KIND_NAMES, below, change as changeByHand, keepEdits, loadMyNetwork, readScanLink, saveMyNetwork, toBuilder,
  type Device, type Field, type HomeNet, type Kind, type Link, type Backhaul,
} from '../../lib/home-net.ts'
import { scanTab } from '../../lib/scan-tab.ts'
import { useToast } from '../../hooks/use-toast.ts'
import HomeMap, { LINKS, LOOKS } from './home-map.tsx'
import Dialog from '../network/dialog.tsx'

// Upright phones by width, phones on their side by height. The scan runs on a computer, and a tree does not fit here.
const PHONE = '(max-width: 767px), (max-height: 500px) and (pointer: coarse)'

function PhoneNotice() {
  const [copied, setCopied] = useState(false)
  return (
    <div className="grid h-full place-items-center overflow-y-auto p-6 text-center">
      <div>
        <span className="mx-auto grid size-14 place-items-center rounded-[10px] bg-[var(--bg-900)] text-[var(--accent-2)]" aria-hidden="true">
          <Monitor size={28} />
        </span>
        <h1 className="mt-4 text-[1.25rem] font-semibold text-[var(--text-primary)]">Open this on a computer</h1>
        <p className="mx-auto mt-2 max-w-[34ch] text-[0.875rem] leading-relaxed text-[var(--text-secondary)]">
          My network scans from a Windows, macOS or Linux computer and draws the result there.
        </p>
        <button
          type="button"
          className="btn-primary mt-4 !px-4 !py-2.5"
          onClick={() => navigator.clipboard.writeText(`${window.location.origin}/my-network`).then(() => setCopied(true), () => {})}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Link copied' : 'Copy the link'}
        </button>
      </div>
    </div>
  )
}

export default function MyNetworkPage() {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches)
  useEffect(() => {
    const query = window.matchMedia(PHONE)
    const update = () => setPhone(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return phone ? <PhoneNotice /> : <HomeNetwork />
}

function HomeNetwork() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [network, setNetwork] = useState(loadMyNetwork)
  const [system, setSystem] = useState(() => (/Mac/.test(navigator.userAgent) ? 1 : /Linux|CrOS/.test(navigator.userAgent) ? 2 : 0))
  const [copied, setCopied] = useState('')
  const [error, setError] = useState('')
  // After a reload the tab goes on waiting for the scan it asked for.
  const [waiting, setWaiting] = useState(scanTab.expecting)
  const [arrived, setArrived] = useState(false)
  // A question waiting for an answer. Never window.confirm: it freezes the whole tab until answered.
  const [ask, setAsk] = useState<{ title: string; intro: string; action: string; run: () => void } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [panelShown, setPanelShown] = useState(() => localStorage.getItem('netviz.mynetwork.panel') !== 'hidden')
  // Without a drawing the steps are the page, so there is nothing to hide them for.
  const open = panelShown || !network
  const showPanel = (shown: boolean) => {
    setPanelShown(shown)
    localStorage.setItem('netviz.mynetwork.panel', shown ? 'shown' : 'hidden')
  }
  // Clicking a device is how you edit it, and the editor is in the panel.
  const select = (id: string | null) => {
    setSelected(id)
    if (id) showPanel(true)
  }

  const update = useCallback((next: HomeNet | null) => {
    setNetwork(next)
    saveMyNetwork(next)
  }, [])
  const show = useCallback(
    (read: HomeNet) => {
      update(keepEdits(read, loadMyNetwork()))
      setError('')
      setSelected(null)
    },
    [update],
  )

  // The scan script opens this page with its result after the "#", which never reaches the server.
  useEffect(() => {
    const open = () => {
      const { hash, pathname } = window.location
      if (!hash.startsWith('#scan=')) return
      window.history.replaceState(null, '', pathname)
      void readScanLink(hash).then((read) => {
        if (!read) return setError('That scan could not be read. Run the script again.')
        if (!loadMyNetwork()) return show(read)
        setAsk({ title: 'Draw this scan?', intro: 'Your own changes to the current drawing are kept.', action: 'Draw the scan', run: () => show(read) })
      })
    }
    open()
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [show])

  // The scan comes back to the tab the command was copied from, and is drawn at once: this tab asked for it.
  useEffect(() => {
    if (!waiting) return
    const stop = new AbortController()
    void scanTab
      .listen(stop.signal, (packed) => {
        scanTab.expect() // the same line may be run again
        void readScanLink(`#scan=${packed}`).then((read) => {
          if (!read) return setError('That scan could not be read. Run the line again.')
          show(read)
          setArrived(true)
          showToast(`Your scan is here: ${read.devices.length} devices`, 'success')
        })
      })
      .finally(() => {
        if (!stop.signal.aborted) setWaiting(false)
      })
    return () => stop.abort()
  }, [waiting, show, showToast])

  const SYSTEMS = systems(scanTab.code(), window.location.origin)
  const command = SYSTEMS[system].command
  const expect = () => {
    scanTab.expect()
    setArrived(false)
    setWaiting(true)
  }
  const copy = () => {
    expect()
    navigator.clipboard.writeText(command).then(() => setCopied(command), () => {})
  }
  // From the latest drawing, not the rendered one: a drop reports the new place and the new parent in one go.
  const apply = (next: (current: HomeNet) => HomeNet) =>
    setNetwork((current) => {
      if (!current) return current
      const result = next(current)
      saveMyNetwork(result)
      return result
    })
  const change = (id: string, patch: Partial<Device>) =>
    apply((current) => ({ ...current, devices: current.devices.map((d) => (d.id === id ? { ...d, ...patch } : d)) }))
  const edit = (id: string, patch: Partial<Pick<Device, Field>>) =>
    apply((current) => ({ ...current, devices: current.devices.map((d) => (d.id === id ? changeByHand(d, patch) : d)) }))
  /** A change of place moves the whole tree, so earlier dragging is dropped. */
  const hang = (id: string, parent: string) =>
    apply((current) => ({
      ...current,
      devices: current.devices.map((d) => ({ ...(d.id === id ? changeByHand(d, { parent }) : d), position: undefined })),
    }))
  const addSwitch = (parent: string) => {
    if (!network) return
    const id = `added-${Date.now()}`
    update({ ...network, devices: [...network.devices.map((d) => ({ ...d, position: undefined })), { id, name: 'Switch', kind: 'switch', parent, link: 'wired', edited: true }] })
    setSelected(id)
  }
  const remove = (device: Device) => {
    if (!network || !device.parent) return
    update({
      ...network,
      devices: network.devices.filter((d) => d.id !== device.id).map((d) => ({ ...d, position: undefined, parent: d.parent === device.id ? device.parent : d.parent })),
    })
    setSelected(null)
  }

  const device = network?.devices.find((d) => d.id === selected)
  const excluded = device && network ? below(network.devices, device.id) : null
  const panel = 'rounded-lg border border-[var(--border)] bg-[var(--bg-900)] p-4'

  return (
    <div className="relative flex h-full flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      {/* On a phone the drawing comes first once there is one; before that, the steps do. */}
      <aside data-shown={open} className={`${network ? 'order-2' : 'order-1'} side-panel flex shrink-0 flex-col gap-4 p-4 lg:order-1 lg:w-[var(--side)] lg:[--side:26rem] lg:overflow-y-auto lg:border-r lg:border-[var(--border)] 3xl:[--side:30rem]`}>
        <header>
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-[1.5rem] font-semibold tracking-tight text-[var(--text-primary)]">My network</h1>
            {network && (
              <button type="button" className="btn-ghost" onClick={() => showPanel(false)} aria-label="Hide the panel">
                <PanelLeftClose size={14} /> Hide
              </button>
            )}
          </div>
          <p className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--text-secondary)]">
            A web page is not allowed to scan your network, so your computer does it. Only do this on a network you own or may look at.
          </p>
        </header>

        {device && network && (
          <section className={`${panel} flex flex-col gap-2`} aria-label="Selected device">
            <label className="text-xs text-[var(--text-secondary)]">
              Name
              <input className="input mt-1 w-full" value={device.name} maxLength={40} onChange={(e) => edit(device.id, { name: e.target.value })} />
            </label>
            <label className="text-xs text-[var(--text-secondary)]">
              What it is
              <select className="input mt-1 w-full" value={device.kind} onChange={(e) => edit(device.id, { kind: e.target.value as Kind })}>
                {Object.entries(KIND_NAMES).map(([kind, label]) => (
                  <option key={kind} value={kind}>{label}</option>
                ))}
              </select>
            </label>
            {device.parent && (
              <div className="grid grid-cols-[1fr_7rem] gap-2">
                <label className="min-w-0 text-xs text-[var(--text-secondary)]">
                  Connected to
                  <select className="input mt-1 w-full" value={device.parent} onChange={(e) => hang(device.id, e.target.value)}>
                    {network.devices.filter((d) => !excluded!.has(d.id)).map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-[var(--text-secondary)]">
                  By
                  <select className="input mt-1 w-full" value={device.link} onChange={(e) => edit(device.id, { link: e.target.value as Link })}>
                    {Object.entries(LINKS).map(([link, l]) => (
                      <option key={link} value={link}>{l.label}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {(['repeater', 'mesh_satellite'] as Kind[]).includes(device.kind) && (
              <label className="text-xs text-[var(--text-secondary)]">
                Backhaul
                <select className="input mt-1 w-full" value={device.backhaul ?? ''} onChange={(e) => edit(device.id, { backhaul: e.target.value as Backhaul || undefined })}>
                  <option value="">Not known</option>
                  <option value="dedicated">Dedicated</option>
                  <option value="shared">Shared</option>
                </select>
              </label>
            )}
            <p className="break-words font-mono text-xs text-[var(--text-muted)]">{[device.model, device.ip, device.mac, device.band, device.backhaul, device.port, device.poe && 'PoE'].filter(Boolean).join('  ')}</p>
            {device.parent && (device.guess || device.fixed?.includes('parent')) && (
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {device.guess
                  ? 'The scan could not see where this device is connected. Choose the right place above and new scans keep it.'
                  : 'You chose this place. New scans keep it.'}
              </p>
            )}
            <div className="flex gap-2">
              <button type="button" className="btn-ghost" onClick={() => addSwitch(device.id)}>
                <Plus size={13} /> Add a switch below
              </button>
              {device.parent && (
                <button type="button" className="btn-ghost" onClick={() => remove(device)}>
                  <Trash2 size={13} /> Remove
                </button>
              )}
            </div>
          </section>
        )}

        <section className={panel}>
          <h2 className="text-[0.875rem] font-semibold text-[var(--text-primary)]">Scan from your computer</h2>
          <div className="mt-2 flex gap-1" role="group" aria-label="Operating system">
            {SYSTEMS.map((s, i) => (
              <button key={s.name} type="button" className={i === system ? 'btn-primary' : 'btn-ghost'} aria-pressed={i === system} onClick={() => setSystem(i)}>
                {s.name}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
            {SYSTEMS[system].open} Paste this one line and press Enter. Your network then appears in this tab.
          </p>
          <code onCopy={expect} className="mt-2 block break-all rounded-[5px] bg-[var(--bg-950)] p-2 font-mono text-xs leading-5 text-[var(--accent-2)]">{command}</code>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary" onClick={copy}>
              {copied === command ? <Check size={13} /> : <Copy size={13} />} {copied === command ? 'Copied' : 'Copy'}
            </button>
            <a href={SYSTEMS[system].script} target="_blank" rel="noreferrer" className="btn-ghost">
              <ExternalLink size={13} /> Read what it runs
            </a>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
            If it knows how to read your router, mesh, switch or powerline adapter, it asks for that device's password. Only
            the device itself knows what is connected where. The password goes to that device and nowhere else. Press Enter
            to skip it. A Freebox wants no password, you allow the access on the box itself. eero is different: only eero's
            servers know your network, so the script asks first, then signs in there with a code eero sends you.
          </p>
          {waiting && (
            <p role="status" className="fade-in mt-3 flex items-center gap-2 rounded-[5px] bg-[var(--bg-950)] px-2.5 py-2 text-xs text-[var(--text-primary)]">
              {arrived ? (
                <Check size={14} className="shrink-0 text-[var(--green)]" aria-hidden="true" />
              ) : (
                <LoaderCircle size={14} className="shrink-0 animate-spin text-[var(--accent-2)] motion-reduce:animate-none" aria-hidden="true" />
              )}
              {arrived ? 'Your scan is drawn. Run the same line again to update it.' : 'Waiting for your scan. Keep this tab open.'}
            </p>
          )}
        </section>

        {error && <p role="alert" className="text-xs text-[var(--red)]">{error}</p>}

        <section className="text-xs leading-relaxed text-[var(--text-secondary)]">
          <h2 className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-[var(--text-primary)]">
            <ShieldCheck size={15} className="text-[var(--green)]" aria-hidden="true" /> Good to know
          </h2>
          <p className="mt-1">
            Your computer locks the scan before sending it, and only this tab has the key. Our server passes it on without
            being able to read it, then deletes it. The drawing stays in your browser.
          </p>
          <p className="mt-1">
            Simple switches and some brands do not say what is plugged into them. The scan can sometimes tell that
            one is there and then draws an unseen box. Anything it is not sure about gets a question mark. Click a device to correct it, or drag
            it onto the one it connects to. New scans keep your changes.
          </p>
          {network?.notes.map((note) => (
            <p key={note} className="mt-1">{note}</p>
          ))}
        </section>
      </aside>

      <div className={`relative shrink-0 lg:order-2 lg:h-auto lg:flex-1 ${network ? 'order-1 h-[55dvh]' : 'order-2 h-72'}`}>
        {network ? (
          <>
            <HomeMap wide={!open} network={network} selected={selected} onSelect={select} onMove={(id, position) => change(id, { position })} onHang={hang} />
            {!open && (
              <button type="button" className="btn-ghost fade-in absolute left-2 top-2 !bg-[var(--bg-900)]" onClick={() => showPanel(true)}>
                <PanelLeftOpen size={14} /> My network
              </button>
            )}
            <div className="absolute right-2 top-2 flex gap-2">
              <button
                type="button"
                className="btn-ghost !bg-[var(--bg-900)]"
                onClick={() => {
                  handOff(toBuilder(network))
                  navigate('/network')
                }}
              >
                <ExternalLink size={13} /> Try it in the builder
              </button>
              <button
                type="button"
                className="btn-ghost !bg-[var(--bg-900)]"
                onClick={() => setAsk({ title: 'Forget this drawing?', intro: 'It is removed from this browser, with your own changes.', action: 'Forget the drawing', run: () => update(null) })}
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
                  const [Icon, color] = LOOKS[type]
                  return (
                    <span key={type} className="grid size-11 place-items-center rounded-[8px] border border-dashed border-[var(--border-strong)]" style={{ color }}>
                      <Icon size={20} />
                    </span>
                  )
                })}
              </div>
              <p className="mt-4 text-[0.875rem] font-semibold text-[var(--text-primary)]">Your home network appears here</p>
              <p className="mt-1 max-w-[36ch] text-xs text-[var(--text-secondary)]">Copy the line and run it. The drawing appears in this tab.</p>
            </div>
          </div>
        )}
      </div>
      {ask && (
        <Dialog title={ask.title} intro={ask.intro} onClose={() => setAsk(null)}>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setAsk(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                ask.run()
                setAsk(null)
              }}
            >
              {ask.action}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
