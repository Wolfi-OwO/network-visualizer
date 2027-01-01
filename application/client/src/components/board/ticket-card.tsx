import { Link } from 'react-router-dom'
import { CircleCheck, Play, Unplug } from 'lucide-react'
import type { ChallengeInfo, Entry } from '../../lib/api/simulate.ts'
import { AREA, LEVEL, SYMPTOM } from './symptom.ts'
import { formatTime } from './time.ts'

/** One row of the ticket list. The whole row starts the ticket. */
export default function TicketCard({ ticket, best, mine, next }: { ticket: ChallengeInfo; best?: Entry; mine?: number; next: boolean }) {
  const Symptom = SYMPTOM[ticket.key] ?? (ticket.area ? AREA[ticket.area] : Unplug)
  const color = LEVEL[ticket.level]
  return (
    <Link
      to={`/network?ticket=${ticket.key}`}
      className={`group flex h-[4.75rem] items-center gap-3 rounded-lg border bg-[var(--bg-900)] px-3 transition-colors hover:bg-[var(--bg-800)] ${next ? 'border-[var(--accent)]' : 'border-[var(--border)]'}`}
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-[8px]" style={{ color, background: `color-mix(in srgb, ${color} 18%, transparent)` }}>
        <Symptom size={22} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.875rem] font-semibold text-[var(--text-primary)]">{ticket.name}</span>
        <span className="block truncate text-xs text-[var(--text-secondary)]">
          <span style={{ color }}>{ticket.level}</span>
          {best ? `, fastest ${formatTime(best.ms)} by ${best.name}` : ', no time yet'}
        </span>
      </span>
      {mine != null ? (
        <span className="flex shrink-0 items-center gap-1 font-mono text-xs tabular-nums text-[var(--green)]">
          <CircleCheck size={15} aria-label="Solved" /> {formatTime(mine)}
        </span>
      ) : (
        <Play size={16} className="shrink-0 text-[var(--accent)]" aria-hidden="true" />
      )}
    </Link>
  )
}
