import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { simulate, type AdventDoor, type Calendar } from '../../lib/api/simulate.ts'
import { LEVEL } from '../../components/board/symptom.ts'
import { formatTime } from '../../components/board/time.ts'
import { Skeleton } from '../../components/skeleton.tsx'
import NotFoundPage from '../error/not-found-page.tsx'
import './advent.css'

type State = 'locked' | 'open' | 'solved'

const stateOf = (d: AdventDoor): State => (!d.open ? 'locked' : d.solvedMs != null ? 'solved' : 'open')
const WORDS: Record<State, string> = { locked: 'locked', open: 'open, not solved', solved: 'solved' }

// The panel is the calendar: 24 sockets, and a port only comes up once the server says its day has started.
export default function AdventPage() {
  const [calendar, setCalendar] = useState<Calendar | null>(null)
  const [failed, setFailed] = useState<'gone' | 'error' | null>(null)
  const [picked, setPicked] = useState<number | null>(null)

  useEffect(() => {
    simulate
      .advent()
      .then(({ data }) => setCalendar(data))
      .catch((err: { response?: { status?: number } }) => setFailed(err.response?.status === 404 ? 'gone' : 'error'))
  }, [])

  // Outside December the page does not exist, the same answer the server gives.
  if (failed === 'gone') return <NotFoundPage />

  const day = picked ?? calendar?.today ?? 1
  const door = calendar?.doors[day - 1]
  const solved = calendar?.doors.filter((d) => stateOf(d) === 'solved').length ?? 0

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1240px] space-y-6 p-4 sm:p-8">
        <header>
          <h1 className="text-[1.75rem] font-semibold tracking-tight text-[var(--text-primary)]">Advent calendar</h1>
          <p className="mt-1 max-w-[65ch] text-[0.875rem] leading-relaxed text-[var(--text-secondary)]">
            One village network, 24 faults. A new port comes up every night at midnight, Central European Time. Your
            first fix of each day is the one that is ranked.
          </p>
          {failed === 'error' && (
            <p role="alert" className="mt-2 text-xs text-[var(--red)]">
              The calendar could not be loaded. Check your connection and reload the page.
            </p>
          )}
        </header>

        {!calendar ? (
          !failed && <Skeleton className="h-64 w-full rounded-lg" />
        ) : (
          <>
            <section aria-label="Days" className="faceplate">
              <ol className="ports">
                {calendar.doors.map((d) => {
                  const state = stateOf(d)
                  return (
                    <li key={d.day}>
                      <button
                        type="button"
                        className="port"
                        data-state={state}
                        data-today={d.day === calendar.today || undefined}
                        aria-pressed={d.day === day}
                        aria-label={`Day ${d.day}, ${WORDS[state]}${d.day === calendar.today ? ', today' : ''}`}
                        onClick={() => {
                          setPicked(d.day)
                          // On a phone the day's text sits under the panel, out of sight.
                          requestAnimationFrame(() =>
                            document.querySelector('.detail')?.scrollIntoView({
                              block: 'nearest',
                              behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                            }),
                          )
                        }}
                      >
                        <span className="link-led" aria-hidden="true" />
                        <span className="jack" aria-hidden="true">
                          {d.day}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
              <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                <span className="tabular-nums">{solved} of 24 solved</span>
                <span className="legend" data-state="solved">Solved</span>
                <span className="legend" data-state="open">Open</span>
                <span className="legend" data-state="locked">Locked</span>
              </p>
            </section>
            <div aria-live="polite">{door && <Detail key={door.day} door={door} today={calendar.today} />}</div>
          </>
        )}
      </div>
    </div>
  )
}

function Detail({ door, today }: { door: AdventDoor; today: number }) {
  if (!door.open)
    return (
      <section className="detail">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Day {door.day}</h2>
        <p className="mt-1 text-[0.875rem] text-[var(--text-secondary)]">
          This port comes up on {door.day} December at midnight.
        </p>
      </section>
    )
  return (
    <section className="detail grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          Day {door.day}: {door.name}
        </h2>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          <span style={{ color: LEVEL[door.level] }}>{door.level}</span>
          {door.day === today && ', today'}
          {door.solvedMs != null && `, your time ${formatTime(door.solvedMs)}`}
        </p>
        <p className="mt-3 max-w-[65ch] text-[0.875rem] leading-relaxed text-[var(--text-secondary)]">{door.story}</p>
        <Link to={`/network?ticket=${door.key}`} className="btn-primary mt-4 inline-flex pointer-coarse:min-h-11 items-center">
          {door.solvedMs != null ? `Open day ${door.day} again` : `Start day ${door.day}`}
        </Link>
      </div>
      <div>
        <h3 className="text-[0.875rem] font-semibold text-[var(--text-primary)]">Fastest on day {door.day}</h3>
        {door.entries.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--text-secondary)]">No time yet. The first fix takes first place.</p>
        ) : (
          <ol className="mt-2 divide-y divide-[var(--border)] text-xs">
            {door.entries.slice(0, 8).map((e, i) => (
              <li key={e.id} className="flex items-center gap-3 py-2">
                <span className="w-5 font-mono tabular-nums text-[var(--text-muted)]">{i + 1}</span>
                <span className={`min-w-0 flex-1 truncate ${e.you ? 'font-semibold text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>
                  {e.name}
                </span>
                <span className="font-mono tabular-nums text-[var(--text-primary)]">{formatTime(e.ms)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}
