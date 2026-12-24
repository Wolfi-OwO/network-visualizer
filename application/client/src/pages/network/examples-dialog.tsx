import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { network as networkApi, type ExampleInfo } from '../../lib/api/index.ts'

/** Picker for the ready-made example networks; loading one replaces the canvas and can be undone. */
export default function ExamplesDialog({
  onLoad,
  onClose,
}: {
  onLoad: (example: ExampleInfo) => void
  onClose: () => void
}) {
  const [items, setItems] = useState<ExampleInfo[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    networkApi
      .examples()
      .then(({ data }) => live && setItems(data.items))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fade-in absolute inset-0 z-30 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Example networks"
        className="dialog-in overscroll-contain max-h-full w-full max-w-2xl overflow-auto rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-900)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-start justify-between">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Example networks</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X size={16} />
          </button>
        </div>
        <p className="mb-4 text-xs text-[var(--text-secondary)]">
          Loading one replaces the canvas. Undo brings your own network back.
        </p>
        {failed && (
          <p className="text-xs text-[var(--red)]">
            The examples could not be loaded. Try again in a moment.
          </p>
        )}
        {!items && !failed && <p className="text-xs text-[var(--text-muted)]">Loading…</p>}
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {items?.map((ex, i) => (
            <li
              key={ex.key}
              className={`flex flex-col rounded-[4px] border border-[var(--border)] bg-[var(--bg-800)] p-3 ${i === 0 ? 'sm:col-span-2' : ''}`}
            >
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">{ex.name}</h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {ex.description}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
                <span className="font-mono text-[var(--accent)]">Try</span> {ex.tryThis}
              </p>
              <button
                type="button"
                onClick={() => onLoad(ex)}
                className="btn-primary mt-3 self-start"
              >
                Load {i === 0 ? 'the whole world' : 'this network'}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
