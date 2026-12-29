import { useEffect, useState } from 'react'
import { simulate, type ChallengeInfo } from '../../lib/api/simulate.ts'
import Dialog from './dialog.tsx'
import { solvedChallenges } from './solved-challenges.ts'

const LEVEL_COLOR = { Easy: 'var(--green)', Medium: 'var(--yellow)', Hard: 'var(--red)' } as const

/** Broken networks, listed the way they reach a technician: as tickets. */
export default function ChallengesDialog({ onOpen, onClose }: { onOpen: (key: string) => void; onClose: () => void }) {
  const [items, setItems] = useState<ChallengeInfo[] | null>(null)
  const [failed, setFailed] = useState(false)
  const solved = solvedChallenges()

  useEffect(() => {
    let live = true
    simulate
      .challenges()
      .then(({ data }) => live && setItems(data.items))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])

  return (
    <Dialog
      title="Fix the network"
      onClose={onClose}
      intro="Each ticket loads a broken network. Find the fault, repair it, then check. Your own network is kept and comes back when you leave."
    >
      {failed && <p className="text-xs text-[var(--red)]">The tickets could not be loaded. Check your connection and open this again.</p>}
      {!items && !failed && <p className="text-xs text-[var(--text-muted)]">Loading…</p>}
      <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {items?.map((c, i) => (
          <li key={c.key}>
            <button type="button" onClick={() => onOpen(c.key)} className="challenge-row group flex w-full items-start gap-3 py-3 text-left">
              <span className="w-8 shrink-0 pt-0.5 font-mono text-xs tabular-nums text-[var(--text-muted)]">#{String(i + 1).padStart(2, '0')}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">{c.name}</span>
                  <span className="text-xs" style={{ color: LEVEL_COLOR[c.level] }}>{c.level}</span>
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-[var(--text-secondary)]">{c.story}</span>
              </span>
              {solved.has(c.key) && (
                <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-xs text-[var(--green)]">
                  <span className="led bg-[var(--green)]" aria-hidden="true" /> Solved
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
