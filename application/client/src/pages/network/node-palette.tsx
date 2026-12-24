import { Power } from 'lucide-react'
import { useMedia } from '../../hooks/use-media.ts'
import type { NodeType } from '../../types/index.ts'
import { PALETTE_CATEGORIES, POWER_PALETTE, meta } from './device-catalog.tsx'

interface NodePaletteProps {
  onDragStart: (event: React.DragEvent, type: NodeType) => void
  /** Click or Enter/Space on a palette entry — the only way a keyboard-only
   *  user can add a device, since dragging has no keyboard equivalent. */
  onActivate: (type: NodeType) => void
  /** The power group only exists in the realistic difficulty. */
  showPower?: boolean
}

export default function NodePalette({ onDragStart, onActivate, showPower }: NodePaletteProps) {
  const touch = useMedia('(pointer: coarse)')
  const categories = showPower ? [POWER_PALETTE, ...PALETTE_CATEGORIES] : PALETTE_CATEGORIES
  return (
    <div
      data-tour="palette"
      className="flex flex-col h-full overflow-hidden bg-[var(--glass-bg)] border-r border-[var(--glass-border)]"
    >
      <div className="panel-header">Devices</div>
      <div className="flex-1 overflow-y-auto p-2 space-y-3">
        {categories.map(({ category, types }) => (
          <div key={category} className="space-y-1.5">
            <div className="text-xs font-semibold text-[var(--text-muted)] px-1 pb-0.5">
              {category}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {types.map((type) => {
                const m = meta(type)
                const Icon = m.Icon
                return (
                  <div
                    key={type}
                    draggable
                    role="button"
                    tabIndex={0}
                    aria-label={`Add ${m.label} to canvas — ${m.hint}`}
                    onDragStart={(e) => onDragStart(e, type)}
                    onClick={() => onActivate(type)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onActivate(type)
                      }
                    }}
                    title={m.hint}
                    className="group relative flex flex-col items-start gap-1.5 rounded-[4px] border border-[var(--glass-border)] px-1.5 pb-2 pt-2.5 cursor-grab select-none transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-800)] active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-2"
                  >
                    {/* the device-type colour is a stripe, the same mark the device carries on the canvas */}
                    <span
                      className="absolute left-2 right-2 top-0 h-[2px] rounded-b-[2px]"
                      style={{ background: m.color }}
                      aria-hidden="true"
                    />
                    <Icon size={16} color={m.color} strokeWidth={1.75} className="shrink-0" />
                    <div className="min-w-0 w-full">
                      <div className="font-mono text-xs font-medium leading-tight text-[var(--text-primary)]">
                        {m.label}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="p-2 border-t border-[var(--glass-border)]">
        <p className="text-xs text-[var(--text-muted)] text-center leading-relaxed">
          {touch
            ? 'Tap a device to add it.'
            : 'Drag devices onto the canvas, or focus one and press Enter.'}{' '}
          Connect handles to wire them. Use the <Power size={10} className="inline -mt-0.5" />{' '}
          button to power a device on.
        </p>
      </div>
    </div>
  )
}
