import { Link } from 'react-router-dom'
import type { Board, ChallengeInfo } from '../../lib/api/simulate.ts'
import { Skeleton } from '../skeleton.tsx'
import { LEVEL, LEVELS } from './symptom.ts'
import TicketCard from './ticket-card.tsx'

/**
 * The tickets by level, the next unsolved one marked. With `limit`, only the next unsolved ones and a way to the rest.
 * While loading, cards of the same size hold their places.
 */
export default function TicketGrid({ tickets, board, limit }: { tickets: ChallengeInfo[] | null; board: Board | null; limit?: number }) {
  const mine = new Map(board?.me.solved.map((s) => [s.key, s.ms]))
  // As many columns as fit with the ticket names readable; the grid sits in a wide and in a narrow column.
  const grid = 'grid gap-2 grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))]'

  if (!tickets || !board) {
    return (
      <div className={grid} aria-busy="true">
        {Array.from({ length: limit ?? 6 }, (_, i) => (
          <Skeleton key={i} className="h-[4.75rem] rounded-lg" />
        ))}
      </div>
    )
  }

  const ordered = LEVELS.flatMap((level) => tickets.filter((t) => t.level === level))
  const next = ordered.find((t) => !mine.has(t.key))?.key
  const cards = (list: ChallengeInfo[]) => (
    <div className={grid}>
      {list.map((t) => (
        <TicketCard
          key={t.key}
          ticket={t}
          next={t.key === next}
          mine={mine.get(t.key)}
          best={board.tickets.find((b) => b.key === t.key)?.entries[0]}
        />
      ))}
    </div>
  )

  if (limit) {
    return (
      <>
        {cards(ordered.filter((t) => !mine.has(t.key)).slice(0, limit))}
        <p className="mt-2 text-xs text-[var(--text-secondary)]">
          {ordered.filter((t) => mine.has(t.key)).length} of {tickets.length} solved.{' '}
          <Link to="/leaderboard" className="inline-block py-1 font-semibold text-[var(--accent)] hover:underline">
            See all tickets
          </Link>
        </p>
      </>
    )
  }

  return (
    <div className="space-y-5">
      {LEVELS.map((level) => {
        const list = ordered.filter((t) => t.level === level)
        if (!list.length) return null
        return (
          <section key={level} aria-labelledby={`level-${level}`}>
            <h2 id={`level-${level}`} className="mb-2 flex items-center gap-2 text-[0.875rem] font-semibold text-[var(--text-primary)]">
              <span className="led" style={{ background: LEVEL[level] }} aria-hidden="true" />
              {level}
              <span className="text-xs font-normal tabular-nums text-[var(--text-secondary)]">
                {list.filter((t) => mine.has(t.key)).length} of {list.length} solved
              </span>
            </h2>
            {cards(list)}
          </section>
        )
      })}
    </div>
  )
}
