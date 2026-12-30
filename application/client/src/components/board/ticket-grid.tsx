import type { Board, ChallengeInfo } from '../../lib/api/simulate.ts'
import { Skeleton } from '../skeleton.tsx'
import TicketCard from './ticket-card.tsx'

/** The tickets, the next unsolved one marked. While loading, cards of the same size hold their places. */
export default function TicketGrid({ tickets, board }: { tickets: ChallengeInfo[] | null; board: Board | null }) {
  const mine = new Map(board?.me.solved.map((s) => [s.key, s.ms]))
  const next = tickets?.find((t) => !mine.has(t.key))?.key
  const grid = 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3'

  if (!tickets || !board) {
    return (
      <div className={grid} aria-busy="true">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[18.5rem] rounded-lg" />
        ))}
      </div>
    )
  }
  return (
    <div className={grid}>
      {tickets.map((t) => (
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
}
