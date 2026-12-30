import { Link } from 'react-router-dom'
import { Play, Timer } from 'lucide-react'
import type { Board, ChallengeInfo } from '../../lib/api/simulate.ts'
import { Skeleton } from '../skeleton.tsx'
import TicketDiagram from './ticket-diagram.tsx'
import { LEVEL } from './symptom.ts'
import { formatTime } from './time.ts'

/** The next ticket you have not solved, large: what to do now. */
export default function FeaturedTicket({ tickets, board }: { tickets: ChallengeInfo[] | null; board: Board | null }) {
  const box = 'h-[26rem] sm:h-[29rem]'
  if (!tickets || !board) return <Skeleton className={`${box} w-full rounded-xl`} />

  const solved = new Set(board.me.solved.map((s) => s.key))
  const ticket = tickets.find((t) => !solved.has(t.key)) ?? tickets[0]
  const best = board.tickets.find((t) => t.key === ticket.key)?.entries[0]

  return (
    <article className={`${box} flex flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-900)]`}>
      <div
        className="min-h-0 flex-1 bg-[var(--bg-950)] p-3"
        style={{ backgroundImage: 'radial-gradient(var(--border) 1px, transparent 1px)', backgroundSize: '22px 22px' }}
      >
        {ticket.shape && <TicketDiagram shape={ticket.shape} />}
      </div>
      <div className="flex flex-col gap-2 border-t border-[var(--border)] p-3 sm:flex-row sm:items-end sm:gap-3 sm:p-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: LEVEL[ticket.level] }}>
            <span className="led" style={{ background: LEVEL[ticket.level] }} aria-hidden="true" />
            {ticket.level}
          </p>
          <h3 className="mt-1 text-[1.5rem] font-semibold leading-tight tracking-tight text-[var(--text-primary)]">{ticket.name}</h3>
          <p className="mt-1 line-clamp-2 max-w-[60ch] text-[0.8125rem] leading-relaxed text-[var(--text-secondary)] sm:line-clamp-2">{ticket.story}</p>
        </div>
        <div className="shrink-0 sm:text-right">
          <p className="mb-2 hidden items-center sm:flex gap-1.5 font-mono text-xs tabular-nums text-[var(--accent-2)] sm:justify-end">
            <Timer size={14} aria-hidden="true" />
            {best ? `${formatTime(best.ms)} by ${best.name}` : 'No time yet'}
          </p>
          <Link to={`/network?ticket=${ticket.key}`} className="btn-primary w-full justify-center !px-5 !py-2.5 !text-[0.875rem] sm:w-auto">
            <Play size={16} aria-hidden="true" /> Start the clock
          </Link>
        </div>
      </div>
    </article>
  )
}
