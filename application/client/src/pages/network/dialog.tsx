import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'

// Canvas dialog: Escape and a click outside close it, and focus returns to where it came from.
export default function Dialog({ title, intro, onClose, children }: { title: string; intro: ReactNode; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    box.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current()
      if (e.key !== 'Tab' || !box.current) return
      const items = box.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, a[href]')
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      before?.focus()
    }
  }, [])

  return (
    <div className="fade-in absolute inset-0 z-50 flex items-center justify-center bg-black/55 p-3" onClick={onClose} role="presentation">
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="dialog-in max-h-full w-full max-w-xl overflow-auto overscroll-contain rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-900)] p-4 shadow-2xl outline-none sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-m-2 p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X size={16} />
          </button>
        </div>
        <p className="mb-4 text-xs leading-relaxed text-[var(--text-secondary)]">{intro}</p>
        {children}
      </div>
    </div>
  )
}
