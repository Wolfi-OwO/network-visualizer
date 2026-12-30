import { Link } from 'react-router-dom'
import { Building2, CircleCheck, GlobeLock, Hash, MailQuestion, Play, Timer, Unplug, UserRound, type LucideIcon } from 'lucide-react'
import type { ChallengeInfo, Entry } from '../../lib/api/simulate.ts'
import { formatTime } from './time.ts'

const LEVEL = { Easy: 'var(--green)', Medium: 'var(--yellow)', Hard: 'var(--red)' } as const
const DEVICE: Record<string, string> = {
  router: '#58a6ff',
  l3switch: '#58a6ff',
  switch: 'var(--green)',
  firewall: 'var(--red)',
  server: 'var(--purple)',
}

// One picture per symptom, not per fault: the icon must not give the answer away.
const SYMPTOM: Record<string, LucideIcon> = {
  mask: UserRound,
  gateway: Unplug,
  duplicate: MailQuestion,
  firewall: GlobeLock,
  route: Building2,
  ipv6: Hash,
}

function Shape({ shape }: { shape: NonNullable<ChallengeInfo['shape']> }) {
  const xs = shape.nodes.map((n) => n.x)
  const ys = shape.nodes.map((n) => n.y)
  const [minX, minY] = [Math.min(...xs), Math.min(...ys)]
  const at = new Map(shape.nodes.map((n) => [n.id, n]))
  return (
    <svg
      viewBox={`${minX - 40} ${minY - 40} ${Math.max(...xs) - minX + 80} ${Math.max(...ys) - minY + 80}`}
      className="h-24 w-full"
      aria-hidden="true"
    >
      {shape.edges.map(([a, b]) => (
        <line key={a + b} x1={at.get(a)?.x} y1={at.get(a)?.y} x2={at.get(b)?.x} y2={at.get(b)?.y} stroke="var(--border-strong)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      ))}
      {shape.nodes.map((n) => (
        <circle key={n.id} cx={n.x} cy={n.y} r={16} fill={DEVICE[n.type] ?? 'var(--accent)'} />
      ))}
    </svg>
  )
}

export default function TicketCard({ ticket, best, mine, next }: { ticket: ChallengeInfo; best?: Entry; mine?: number; next: boolean }) {
  const Symptom = SYMPTOM[ticket.key] ?? Unplug
  return (
    <article
      className={`flex flex-col rounded-lg border bg-[var(--bg-900)] p-3 ${next ? 'border-[var(--accent)]' : 'border-[var(--border)]'}`}
    >
      <div className="relative rounded-[4px] bg-[var(--bg-950)]">
        {ticket.shape && <Shape shape={ticket.shape} />}
        <span
          className="absolute right-1.5 top-1.5 grid size-8 place-items-center rounded-[5px]"
          style={{ color: LEVEL[ticket.level], background: `color-mix(in srgb, ${LEVEL[ticket.level]} 16%, transparent)` }}
          aria-hidden="true"
        >
          <Symptom size={17} />
        </span>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5" style={{ color: LEVEL[ticket.level] }}>
          <span className="led" style={{ background: LEVEL[ticket.level] }} aria-hidden="true" />
          {ticket.level}
        </span>
        {mine != null && (
          <span className="flex items-center gap-1 text-[var(--green)]">
            <CircleCheck size={13} aria-hidden="true" /> Your time {formatTime(mine)}
          </span>
        )}
      </div>
      <h3 className="mt-1 text-[0.875rem] font-semibold text-[var(--text-primary)]">{ticket.name}</h3>
      <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-xs leading-5 text-[var(--text-secondary)]">{ticket.story}</p>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
        <Timer size={13} className="shrink-0 text-[var(--accent-2)]" aria-hidden="true" />
        <span className="truncate">{best ? `Fastest: ${best.name}, ${formatTime(best.ms)}` : 'No time on the board yet'}</span>
      </p>
      <Link to={`/network?ticket=${ticket.key}`} className={`mt-3 justify-center ${next ? 'btn-primary' : 'btn-ghost'}`}>
        <Play size={13} aria-hidden="true" /> {mine != null ? 'Practise again' : 'Start the clock'}
      </Link>
    </article>
  )
}
