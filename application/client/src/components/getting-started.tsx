import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, X } from 'lucide-react'

const DISMISSED_KEY = 'netviz.gettingStarted.dismissed'

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

export interface GettingStartedProps {
  tourSeen: boolean

  builtOwn: boolean
}

/**
 * A checklist instead of a forced tour: it sits next to the work, lets people begin anywhere, and ticks itself from
 * what actually happened in the app.
 */
export function GettingStarted({ tourSeen, builtOwn }: GettingStartedProps) {
  const [hidden, setHidden] = useState(readDismissed)
  const steps = [
    {
      title: 'Take the Network Builder tour',
      hint: 'Two minutes on layers, devices and links.',
      to: '/network',
      done: tourSeen,
    },
    {
      title: 'Build a network of your own',
      hint: 'Start from an empty canvas or edit the example.',
      to: '/network',
      done: builtOwn,
    },
  ]
  const finished = steps.filter((s) => s.done).length
  if (hidden || finished === steps.length) return null
  const close = () => {
    try {
      localStorage.setItem(DISMISSED_KEY, '1')
    } catch {
      /* it simply returns on the next visit */
    }
    setHidden(true)
  }
  return (
    <section aria-labelledby="gs-title" className="border border-[var(--border)] p-4">
      <header className="flex items-center gap-3">
        <h2 id="gs-title" className="flex-1 text-sm font-semibold text-[var(--text-primary)]">
          Getting started
        </h2>
        <span className="text-xs text-[var(--text-muted)] tabular-nums">
          {finished} of {steps.length}
        </span>
        <button
          type="button"
          aria-label="Hide the checklist"
          onClick={close}
          className="-m-1.5 grid h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 place-items-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </header>
      <ol className="mt-3 space-y-3">
        {steps.map((s) => (
          <li key={s.title} className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={`mt-0.5 grid h-5 w-5 flex-none place-items-center rounded-full border transition-colors ${s.done ? 'border-[var(--green)] bg-[var(--green)] text-[var(--bg-900,#000)]' : 'border-[var(--border)]'}`}
            >
              {s.done ? <Check size={12} /> : null}
            </span>
            <Link
              to={s.to}
              className="grid gap-0.5 pointer-coarse:min-h-11 pointer-coarse:content-center"
            >
              <span
                className={`text-sm font-medium ${s.done ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-primary)]'}`}
              >
                {s.title}
                {s.done ? <span className="sr-only"> (done)</span> : null}
              </span>
              <span className="text-xs text-[var(--text-muted)]">{s.hint}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
