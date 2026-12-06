import { useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronUp, Zap } from 'lucide-react'
import type { NetworkNode } from '../../types/index.ts'
import type { PowerReport } from './power-model.ts'
import { formatWatts } from './power-context.tsx'

/** Floating summary of the grid: what is generated, drawn and lost, and every alarm. */
export default function PowerSummary({
  report,
  nodes,
  onAddGrid,
}: {
  report: PowerReport
  nodes: NetworkNode[]
  onAddGrid: () => void
}) {
  const [open, setOpen] = useState(true)
  const hasSource = nodes.some((n) => ['power_grid', 'generator', 'solar'].includes(n.type))
  const errors = report.alarms.filter((a) => a.severity === 'error').length
  return (
    <div className="absolute bottom-3 left-3 z-30 w-72 max-w-[calc(100%-1.5rem)] rounded-[4px] border border-[var(--border-strong)] bg-[var(--bg-900)] font-mono text-[11px] text-[var(--text-secondary)] shadow-lg">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-[var(--text-primary)]"
      >
        <Zap size={13} color="#f2b84b" />
        <span className="flex-1 text-left font-semibold">Power</span>
        {errors > 0 && (
          <span className="text-[#ef6b5f]">
            {errors} fault{errors > 1 ? 's' : ''}
          </span>
        )}
        {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
      </button>
      {open && (
        <div className="border-t border-[var(--border)] px-3 py-2">
          {!hasSource ? (
            <p className="leading-snug">
              Nothing generates power yet. Add a grid feed, solar array or generator, then wire it
              to your devices through a transformer, breaker or PDU.
            </p>
          ) : (
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 tabular-nums">
              <dt>Generating</dt>
              <dd className="text-right text-[var(--text-primary)]">
                {formatWatts(report.generationW)}
              </dd>
              <dt>Devices draw</dt>
              <dd className="text-right text-[var(--text-primary)]">
                {formatWatts(report.consumptionW)}
              </dd>
              <dt>Line losses</dt>
              <dd className="text-right text-[var(--text-primary)]">{formatWatts(report.lossW)}</dd>
              <dt>Spare capacity</dt>
              <dd className="text-right text-[var(--text-primary)]">
                {formatWatts(report.headroomW)}
              </dd>
            </dl>
          )}
          {(!hasSource || report.alarms.some((a) => a.text.endsWith('has no power'))) && (
            <button
              type="button"
              onClick={onAddGrid}
              className="btn-primary mt-2 w-full justify-center"
              title="Adds a grid feed, transformer, breaker, generator, UPS and PDUs sized for your devices"
            >
              <Zap size={12} />
              Add a power grid
            </button>
          )}
          {report.alarms.length > 0 && (
            <ul
              className="mt-2 space-y-1 border-t border-[var(--border)] pt-2"
              aria-label="Power alarms"
            >
              {report.alarms.slice(0, 6).map((a, i) => (
                <li key={`${a.nodeId}-${i}`} className="flex gap-1.5 leading-snug">
                  <AlertTriangle
                    size={12}
                    className="mt-px shrink-0"
                    color={a.severity === 'error' ? '#ef6b5f' : '#e0b040'}
                  />
                  <span>{a.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
