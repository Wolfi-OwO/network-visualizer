import { useState, useCallback, useEffect, useRef } from 'react'

const STORAGE_KEY = 'netviz.inspector.width'
const MIN = 280
const MAX = 720
const DEFAULT = 320

interface ResizablePanelProps {
  children: React.ReactNode
  /** Called when the mobile backdrop is tapped — parents should close the panel. */
  onBackdropClick?: () => void
}

/**
 * Right-docked panel the user can resize by dragging its left edge (`md` and up).
 * Width persists across sessions. Children should fill it (w-full h-full).
 *
 * Below `md` there isn't room for a palette + canvas + a wide side column, so
 * instead of squeezing the canvas to near-zero it becomes a fixed overlay
 * drawer with a backdrop; drag-to-resize stays a desktop-only affordance.
 */
export default function ResizablePanel({ children, onBackdropClick }: ResizablePanelProps) {
  const [width, setWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem(STORAGE_KEY))
    return saved >= MIN && saved <= MAX ? saved : DEFAULT
  })
  const dragging = useRef(false)

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
    dragging.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [])

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragging.current) return
      // Panel is docked on the right -> width grows as the pointer moves left
      const next = Math.min(MAX, Math.max(MIN, window.innerWidth - e.clientX))
      setWidth(next)
    }
    const onUp = () => {
      if (!dragging.current) return
      dragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      localStorage.setItem(STORAGE_KEY, String(width))
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [width])

  return (
    <>
      {/* Mobile-only backdrop — the panel becomes a fixed overlay below `md` */}
      <div
        onClick={onBackdropClick}
        aria-hidden="true"
        className="fade-in fixed inset-0 bg-black/40 z-30 md:hidden"
      />
      <div
        // A bottom sheet on phones: it keeps part of the canvas in view and sits where the thumb is.
        data-inspector
        // Escape closes the panel and hands the focus back to the device it belongs to.
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          onBackdropClick?.()
          document.querySelector<HTMLElement>('.react-flow__node.selected')?.focus()
        }}
        className="panel-in max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:h-[72dvh] max-md:overflow-hidden max-md:rounded-t-2xl max-md:border-t max-md:border-[var(--border-strong)] md:relative shrink-0 md:h-full md:w-[var(--panel-w)]"
        style={{ ['--panel-w' as string]: `min(${width}px, calc(100% - 1rem))` }}
      >
        {/* Drag handle on the left edge (desktop only — mouse-drag resizing isn't meaningful on the mobile overlay) */}
        <div
          onPointerDown={onPointerDown}
          onDoubleClick={() => setWidth(DEFAULT)}
          title="Drag to resize · double-click to reset"
          className="hidden md:block absolute left-0 top-0 h-full z-10 group"
          style={{ width: 6, marginLeft: -3, cursor: 'col-resize' }}
        >
          <div className="w-px h-full mx-auto bg-transparent group-hover:bg-[var(--accent)] transition-colors" />
        </div>
        {children}
      </div>
    </>
  )
}
