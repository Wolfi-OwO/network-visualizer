import { useState } from 'react'
import { Medal, Trash2 } from 'lucide-react'
import { simulate, type Board, type ChallengeInfo } from '../../lib/api/simulate.ts'
import { useAuth } from '../../context/auth-context.tsx'
import { Skeleton } from '../skeleton.tsx'
import NameForm from './name-form.tsx'
import { formatTime } from './time.ts'

const PLACE = ['var(--accent)', '#c9cdd4', '#c9844a']

interface Props {
  tickets: ChallengeInfo[] | null
  board: Board | null
  onChange: () => void
  /** How many rows to show. The same number of rows is held while loading, so nothing below moves. */
  rows?: number
}

export default function Leaderboard({ tickets, board, onChange, rows = 10 }: Props) {
  const { user } = useAuth()
  const [tab, setTab] = useState('overall')
  const entries = tab === 'overall' ? board?.overall : board?.tickets.find((t) => t.key === tab)?.entries
  const shown = entries?.slice(0, rows) ?? []
  const solved = board?.me.solved.length ?? 0

  const remove = (id: string) => simulate.removeEntry(id).then(onChange)

  return (
    <div>
      <label className="sr-only" htmlFor="board-tab">
        Ticket
      </label>
      <select id="board-tab" className="input w-full" value={tab} onChange={(e) => setTab(e.target.value)}>
        <option value="overall">All tickets</option>
        {tickets?.map((t) => (
          <option key={t.key} value={t.key}>
            {t.name}
          </option>
        ))}
      </select>

      <ol className="mt-2" style={{ minHeight: `${rows * 2}rem` }} aria-busy={!board}>
        {!board &&
          Array.from({ length: rows }, (_, i) => (
            <li key={i} className="flex h-8 items-center">
              <Skeleton className="h-3 w-full" />
            </li>
          ))}
        {shown.map((e, i) => (
          <li key={e.id} className={`flex h-8 items-center gap-2 rounded-[4px] px-1.5 text-xs ${e.you ? 'bg-[var(--bg-800)]' : ''}`}>
            <span className="flex w-5 justify-center font-mono tabular-nums text-[var(--text-muted)]">
              {i < 3 ? <Medal size={14} style={{ color: PLACE[i] }} aria-label={`Place ${i + 1}`} /> : i + 1}
            </span>
            <span className="min-w-0 flex-1 truncate text-[var(--text-primary)]">
              {e.name}
              {e.you && <span className="text-[var(--accent-2)]"> (you)</span>}
            </span>
            {'solved' in e && <span className="text-[var(--text-muted)]">{(e as { solved: number }).solved} solved</span>}
            <span className="font-mono tabular-nums text-[var(--text-primary)]">{formatTime(e.ms)}</span>
            {user?.role === 'admin' && (
              <button type="button" className="btn-ghost !min-h-6 !px-1.5" onClick={() => remove(e.id)} aria-label={`Remove ${e.name} from the board`}>
                <Trash2 size={12} />
              </button>
            )}
          </li>
        ))}
        {/* Free places are shown as such: they are an invitation, and the list keeps its height. */}
        {board &&
          Array.from({ length: rows - shown.length }, (_, k) => {
            const place = shown.length + k
            return (
              <li key={`open-${place}`} className="flex h-8 items-center gap-2 border-b border-dashed border-[var(--border)] px-1.5 text-xs text-[var(--text-muted)]">
                <span className="flex w-5 justify-center font-mono tabular-nums">
                  {place < 3 ? <Medal size={14} style={{ color: PLACE[place] }} aria-label={`Place ${place + 1}`} /> : place + 1}
                </span>
                <span className="flex-1">{place === 0 ? 'Solve a ticket and take first place' : 'Open'}</span>
                <span className="font-mono">-:--.-</span>
              </li>
            )
          })}
      </ol>

      {board && !board.me.name && solved > 0 && <NameForm onSaved={onChange} />}
      {board?.me.name && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          You are shown as {board.me.name}.{' '}
          <button type="button" className="underline underline-offset-2 hover:text-[var(--accent)]" onClick={() => simulate.removeName().then(onChange)}>
            Take me off
          </button>
        </p>
      )}
    </div>
  )
}
