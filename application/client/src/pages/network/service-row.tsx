import { useState } from 'react'
import { Trash2, ChevronDown, ChevronRight } from 'lucide-react'
import type { ServiceConfig } from '../../types/index.ts'

import { Field, TinyInput } from './panel-fields.tsx'

// ── Editable service / open-port row ──────────────────────────────────────────
export function ServiceRow({
  svc,
  onUpdate,
  onDelete,
}: {
  svc: ServiceConfig
  onUpdate: (s: ServiceConfig) => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const upd = (k: keyof ServiceConfig, v: string | number | boolean) => onUpdate({ ...svc, [k]: v })
  return (
    <div className={`card p-0 overflow-hidden ${svc.enabled ? '' : 'opacity-55'}`}>
      <div
        className="flex items-center gap-2 px-2 py-1.5 cursor-pointer hover:bg-[var(--bg-700)]"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? (
          <ChevronDown size={10} className="text-[var(--text-muted)]" />
        ) : (
          <ChevronRight size={10} className="text-[var(--text-muted)]" />
        )}
        <button
          onClick={(e) => {
            e.stopPropagation()
            upd('enabled', !svc.enabled)
          }}
          title={svc.enabled ? 'Stop service (close port)' : 'Start service (open port)'}
          className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${svc.enabled ? 'bg-[var(--green)] border-[var(--green)]' : 'bg-transparent border-[var(--bg-600)]'}`}
        />
        <span className="text-[11px] font-semibold text-[var(--text-primary)] flex-1 truncate">
          {svc.name || 'service'}
        </span>
        <span className="badge text-[10px] bg-[var(--bg-700)] text-[var(--text-secondary)] font-mono">
          {svc.protocol}/{svc.port}
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation()
            onDelete()
          }}
          className="text-[var(--red)] opacity-60 hover:opacity-100 p-0.5"
        >
          <Trash2 size={10} />
        </button>
      </div>
      {open && (
        <div className="px-2 pb-2 border-t border-[var(--border)] space-y-1.5 pt-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <Field label="Name">
              <TinyInput
                value={svc.name}
                onChange={(v) => upd('name', v)}
                placeholder="HTTP"
                className="w-full"
              />
            </Field>
            <Field label="Port">
              <TinyInput
                value={String(svc.port)}
                onChange={(v) => upd('port', parseInt(v) || 0)}
                type="number"
              />
            </Field>
            <Field label="Protocol">
              <select
                className="select text-[10px] h-6 py-0 px-2 w-full"
                value={svc.protocol}
                onChange={(e) => upd('protocol', e.target.value)}
              >
                <option value="tcp">tcp</option>
                <option value="udp">udp</option>
              </select>
            </Field>
            <Field label="Version">
              <TinyInput
                value={svc.version ?? ''}
                onChange={(v) => upd('version', v)}
                placeholder="1.0"
              />
            </Field>
          </div>
          <Field label="Description">
            <TinyInput
              value={svc.description ?? ''}
              onChange={(v) => upd('description', v)}
              placeholder="What this service does"
              className="w-full"
            />
          </Field>
        </div>
      )}
    </div>
  )
}
