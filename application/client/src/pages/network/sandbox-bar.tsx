import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { CheckResult } from '../../lib/api/simulate.ts'
import type { Sandbox } from './use-sandbox.ts'

interface Props {
  sandbox: Sandbox
  checking: boolean
  /** Folded away while the terminal needs the canvas. */
  compact: boolean
  result: CheckResult | null
  onCheck: () => void
  onRestart: () => void
  onKeep: () => void
  onLeave: () => void
}

/** The strip over the canvas while it holds someone else's network: a ticket's goals, or a shared link. */
export default function SandboxBar({ sandbox, compact, checking, result, onCheck, onRestart, onKeep, onLeave }: Props) {
  const [open, setOpen] = useState(true)
  const [wasCompact, setWasCompact] = useState(compact)
  if (compact !== wasCompact) {
    setWasCompact(compact)
    setOpen(!compact)
  }
  const card = 'pointer-events-auto w-full max-w-md rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-900)] shadow-xl'

  return (
    <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex justify-center max-md:left-16">
      {sandbox.kind === 'shared' ? (
        <div className={`${card} flex flex-wrap items-center gap-2 px-3 py-2`} role="region" aria-label="Shared network">
          <p className="min-w-0 flex-1 basis-40 text-xs text-[var(--text-secondary)]">
            <span className="block truncate font-semibold text-[var(--text-primary)]">{sandbox.name}</span>
            {sandbox.note ?? 'Opened from a link. Your own network is untouched.'}
          </p>
          <button type="button" className="btn-ghost" onClick={onKeep}>Keep as mine</button>
          <button type="button" className="btn-ghost" onClick={onLeave}>Close</button>
        </div>
      ) : (
        <div className={card} role="region" aria-label="Ticket">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text-primary)]">{sandbox.name}</span>
            <span className="flex gap-1" aria-hidden="true">
              {sandbox.goals.map((g, i) => (
                <span key={g} className={`led ${!result ? 'bg-[var(--border-strong)]' : result.goals[i]?.passed ? 'bg-[var(--green)]' : 'bg-[var(--red)]'}`} />
              ))}
            </span>
            {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {open && (
            <div className="max-h-[38vh] overflow-auto border-t border-[var(--border)] px-3 pb-3 pt-2">
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{sandbox.story}</p>
              <ul className="mt-2 space-y-1.5" aria-live="polite">
                {sandbox.goals.map((goal, i) => {
                  const r = result?.goals[i]
                  return (
                    <li key={goal} className="flex items-start gap-2 text-xs">
                      <span className={`led mt-1 ${!r ? 'bg-[var(--border-strong)]' : r.passed ? 'bg-[var(--green)]' : 'bg-[var(--red)]'}`} aria-hidden="true" />
                      <span className="text-[var(--text-primary)]">
                        {goal}
                        {r && <span className={r.passed ? 'text-[var(--green)]' : 'text-[var(--red)]'}>{r.passed ? ' — met' : ' — not yet'}</span>}
                        {r?.detail && !r.passed && (
                          <details className="mt-0.5 text-[var(--text-muted)]">
                            <summary className="cursor-pointer">Hint</summary>
                            {r.detail}
                          </details>
                        )}
                      </span>
                    </li>
                  )
                })}
              </ul>
              {result?.solved && <p className="mt-2 text-xs font-semibold text-[var(--green)]">All goals met. Ticket closed.</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn-primary" onClick={onCheck} disabled={checking}>
                  {checking ? 'Checking…' : 'Check my fix'}
                </button>
                <button type="button" className="btn-ghost" onClick={onRestart}>Start again</button>
                <button type="button" className="btn-ghost" onClick={onLeave}>Leave</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
