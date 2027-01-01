import { useBoard } from '../components/board/use-board.ts'
import Leaderboard from '../components/board/leaderboard.tsx'
import TicketGrid from '../components/board/ticket-grid.tsx'

export default function LeaderboardPage() {
  const { tickets, board, failed, reload } = useBoard()

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid grid-cols-[minmax(0,1fr)] max-w-[1240px] gap-6 p-4 sm:p-8 lg:grid-cols-12 3xl:max-w-none 3xl:px-12">
        <header className="lg:col-span-12">
          <h1 className="text-[1.75rem] font-semibold tracking-tight text-[var(--text-primary)]">Leaderboard</h1>
          <p className="mt-1 max-w-[65ch] text-[0.875rem] leading-relaxed text-[var(--text-secondary)]">
            The clock starts the first time you open a ticket and stops when your fix passes. Only that first time is ranked.
          </p>
          {failed && (
            <p role="alert" className="mt-2 text-xs text-[var(--red)]">
              The leaderboard could not be loaded. Check your connection and reload the page.
            </p>
          )}
        </header>
        <section aria-label="Ranking" className="rounded-lg border border-[var(--border)] bg-[var(--bg-900)] p-4 lg:col-span-5 lg:self-start">
          <Leaderboard tickets={tickets} board={board} onChange={reload} />
        </section>
        <section aria-label="Tickets" className="lg:col-span-7">
          <TicketGrid tickets={tickets} board={board} />
        </section>
      </div>
    </div>
  )
}
