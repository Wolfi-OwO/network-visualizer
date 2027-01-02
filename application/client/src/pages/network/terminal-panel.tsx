import { useEffect, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { Download, SquareTerminal, X } from 'lucide-react'
import { simulate, type Neighbor, type NetworkPayload, type ShellFlight } from '../../lib/api/simulate.ts'
import { downloadPcap, type Frame } from '../../lib/pcap.ts'

export interface Session {
  lines: string[]
  history: string[]
  neighbors: Neighbor[]
  frames: Frame[]
  why?: string
}

interface Props {
  nodeId: string
  name: string
  windows: boolean
  /** Device names, offered while typing a target. */
  targets: string[]
  sessions: MutableRefObject<Map<string, Session>>
  getNetwork: () => NetworkPayload
  animate: (flight: ShellFlight) => Promise<void>
  onClose: () => void
  /** Inside the laptop window the panel fills its parent and brings no title bar of its own. */
  embedded?: boolean
}

const newSession = (): Session => ({ lines: ['Type help for the list of commands.'], history: [], neighbors: [], frames: [] })
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export default function TerminalPanel({ nodeId, name, windows, targets, sessions, getNetwork, animate, onClose, embedded }: Props) {
  if (!sessions.current.has(nodeId)) sessions.current.set(nodeId, newSession())
  const session = sessions.current.get(nodeId)!
  const [, setVersion] = useState(0)
  const render = () => setVersion((v) => v + 1)
  const [input, setInput] = useState('')
  const [running, setRunning] = useState(false)
  const [showWhy, setShowWhy] = useState(false)
  const [cursor, setCursor] = useState(-1)
  const log = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  // Raised when the panel closes or changes device, so a running command stops printing and animating.
  const generation = useRef(0)
  const prompt = windows ? `C:\\Users\\${name}>` : `${name}#`

  useEffect(() => {
    setInput('')
    setRunning(false)
    setShowWhy(false)
    // A phone keyboard would cover the canvas the packets move on.
    if (window.matchMedia('(pointer: fine)').matches) field.current?.focus()
    return () => {
      generation.current++
    }
  }, [nodeId])

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight })
  })

  const run = async (line: string) => {
    const command = line.trim()
    if (running || !command) return
    setInput('')
    setCursor(-1)
    setShowWhy(false)
    session.why = undefined
    session.history.push(command)
    if (/^(cls|clear)$/i.test(command)) {
      session.lines = []
      render()
      return
    }
    session.lines.push(`${prompt} ${command}`)
    setRunning(true)
    const mine = ++generation.current
    try {
      const { data } = await simulate.command({ ...getNetwork(), nodeId, line: command, neighbors: session.neighbors })
      const now = Date.now()
      session.frames = [...session.frames, ...data.frames.map((bytes, i) => ({ bytes, time: now + i }))].slice(-2000)
      for (const step of data.steps) {
        if (mine !== generation.current) return
        session.lines.push(...step.lines)
        render()
        if (step.flight) await animate(step.flight)
        else if (step.lines.length) await pause(120)
      }
      if (mine !== generation.current) return
      for (const { nodeId: owner, ...entry } of data.learned) {
        if (!sessions.current.has(owner)) sessions.current.set(owner, newSession())
        const s = sessions.current.get(owner)!
        s.neighbors = [...s.neighbors.filter((n) => n.ip !== entry.ip), entry]
      }
      session.why = data.why
    } catch {
      session.lines.push('The command could not be run. Check your connection and try again.')
    } finally {
      if (mine === generation.current) {
        session.lines = session.lines.slice(-600)
        setRunning(false)
        render()
      }
    }
  }

  const recall = (step: number) => {
    const list = session.history
    const next = Math.max(-1, Math.min(list.length - 1, cursor + step))
    setCursor(next)
    setInput(next < 0 ? '' : list[list.length - 1 - next])
  }

  const prefill = (text: string) => {
    setInput(text)
    field.current?.focus()
  }

  const chip = 'min-h-8 [@media(pointer:coarse)]:min-h-11 shrink-0 rounded-[4px] border border-[var(--border)] px-2 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50'

  return (
    <section aria-label={`Command line of ${name}`} className={embedded ? 'flex h-full min-h-0 flex-col bg-[var(--bg-950)] font-mono' : 'terminal-in absolute inset-x-0 bottom-0 z-40 flex h-[46%] min-h-[230px] flex-col border-t border-[var(--border-strong)] bg-[var(--bg-950)] font-mono [@media(max-height:500px)]:left-auto [@media(max-height:500px)]:top-0 [@media(max-height:500px)]:h-auto [@media(max-height:500px)]:min-h-0 [@media(max-height:500px)]:w-3/5 [@media(max-height:500px)]:border-l'}>
      <header className={`flex items-center gap-2 border-b border-[var(--border)] px-3 py-1 ${embedded ? 'justify-end' : ''}`}>
        {!embedded && (
          <>
            <SquareTerminal size={14} className="text-[var(--accent)]" aria-hidden="true" />
            <h2 className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--text-primary)]">{name} — command line</h2>
          </>
        )}
        <button type="button" className={chip} disabled={!session.frames.length} onClick={() => downloadPcap(`${name}-session.pcap`, session.frames)} title="Frames sent in this session, for Wireshark">
          <span className="flex items-center gap-1.5"><Download size={12} /> .pcap</span>
        </button>
        {!embedded && (
          <button type="button" onClick={onClose} aria-label="Close command line" className="p-2 [@media(pointer:coarse)]:p-3.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X size={14} />
          </button>
        )}
      </header>

      <div ref={log} role="log" aria-live="polite" tabIndex={0} className="min-h-0 flex-1 overflow-auto px-3 py-2 text-[11px] sm:text-xs leading-5 text-[var(--text-primary)]" onClick={() => window.getSelection()?.isCollapsed && field.current?.focus()}>
        <pre className="whitespace-pre-wrap break-words font-mono">{session.lines.join('\n')}</pre>
        {session.why && !running && (
          <div className="mt-1">
            <button type="button" className="min-h-8 text-[var(--accent)] underline underline-offset-4" aria-expanded={showWhy} onClick={() => setShowWhy((s) => !s)}>
              Why did that happen?
            </button>
            {showWhy && <p className="max-w-[72ch] border-l border-[var(--accent)] pl-2 text-[var(--text-secondary)]">{session.why}</p>}
          </div>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto px-3 pb-1.5">
        <button type="button" className={chip} onClick={() => prefill('ping ')}>ping …</button>
        <button type="button" className={chip} onClick={() => prefill('tracert ')}>tracert …</button>
        <button type="button" className={chip} disabled={running} onClick={() => run('ipconfig')}>ipconfig</button>
        <button type="button" className={chip} disabled={running} onClick={() => run('arp -a')}>arp -a</button>
        <button type="button" className={chip} disabled={running} onClick={() => run('ndp -a')}>ndp -a</button>
      </div>

      <form
        className="flex items-center gap-2 border-t border-[var(--border)] px-3 py-1.5 focus-within:bg-[var(--bg-900)] focus-within:shadow-[inset_2px_0_0_var(--accent)]"
        onSubmit={(e) => {
          e.preventDefault()
          run(input)
        }}
      >
        <label htmlFor="terminal-input" className="max-w-[40%] shrink-0 truncate text-xs text-[var(--accent-2)]">{prompt}</label>
        <input
          id="terminal-input"
          aria-label={`Command for ${name}`}
          maxLength={200}
          ref={field}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // The canvas listens for Delete and Backspace; typing must not reach it.
            e.stopPropagation()
            if (e.key === 'ArrowUp') { e.preventDefault(); recall(1) }
            if (e.key === 'ArrowDown') { e.preventDefault(); recall(-1) }
            if (e.key === 'Escape') onClose()
          }}
          list="terminal-targets"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="send"
          placeholder={running ? 'running…' : 'ping File-Server'}
          className="min-h-8 [@media(pointer:coarse)]:min-h-11 min-w-0 flex-1 bg-transparent text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] sm:text-xs"
        />
        <datalist id="terminal-targets">
          {/^(ping|tracert|traceroute)\s/i.test(input) &&
            targets.map((t) => <option key={t} value={`${input.replace(/\S*$/, '')}${t}`} />)}
        </datalist>
      </form>
    </section>
  )
}
