import { useState } from 'react'
import { Trash2, ChevronDown, ChevronRight } from 'lucide-react'
import type { FirewallRule } from '../../types/index.ts'

import { Field, TinyInput } from './panel-fields.tsx'

// ── Firewall rule row ────────────────────────────────────────────────────────
export function FirewallRuleRow({
  rule,
  onUpdate,
  onDelete,
}: {
  rule: FirewallRule
  onUpdate: (updated: FirewallRule) => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const upd = (k: keyof FirewallRule, v: string | number | boolean) => onUpdate({ ...rule, [k]: v })
  const actionColor = rule.action === 'allow' ? 'text-[var(--green)]' : 'text-[var(--red)]'

  return (
    <div
      className={`card p-0 overflow-hidden border-l-2 ${rule.action === 'allow' ? 'border-l-[var(--green)]' : 'border-l-[var(--red)]'} ${rule.enabled ? '' : 'opacity-50'}`}
    >
      <div
        className="flex items-center gap-2 px-2 py-1.5 cursor-pointer hover:bg-[var(--bg-700)]"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? (
          <ChevronDown size={10} className="text-[var(--text-muted)]" />
        ) : (
          <ChevronRight size={10} className="text-[var(--text-muted)]" />
        )}
        <span className="text-[10px] text-[var(--text-muted)] font-mono w-4">#{rule.priority}</span>
        <span className={`text-[10px] font-bold ${actionColor} w-10`}>
          {rule.action.toUpperCase()}
        </span>
        <span className="badge text-[10px] bg-[var(--bg-700)] text-[var(--text-secondary)]">
          {rule.protocol.toUpperCase()}
        </span>
        <span className="text-[10px] text-[var(--text-muted)] flex-1 truncate">
          {rule.description}
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation()
            upd('enabled', !rule.enabled)
          }}
          className={`w-4 h-4 rounded-full border flex items-center justify-center transition-colors ${rule.enabled ? 'bg-[var(--green)] border-[var(--green)]' : 'bg-transparent border-[var(--bg-600)]'}`}
        />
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
          <div className="grid grid-cols-1 gap-1.5">
            <Field label="Description">
              <TinyInput
                value={rule.description}
                onChange={(v) => upd('description', v)}
                placeholder="Allow HTTP"
                className="w-full"
              />
            </Field>
            <Field label="Priority">
              <TinyInput
                value={String(rule.priority)}
                onChange={(v) => upd('priority', parseInt(v) || 1)}
                type="number"
              />
            </Field>
            <Field label="Action">
              <select
                className="select text-[10px] h-6 py-0 px-2 w-full"
                value={rule.action}
                onChange={(e) => upd('action', e.target.value)}
              >
                <option value="allow">allow</option>
                <option value="deny">deny</option>
                <option value="drop">drop</option>
                <option value="reject">reject</option>
              </select>
            </Field>
            <Field label="Protocol">
              <select
                className="select text-[10px] h-6 py-0 px-2 w-full"
                value={rule.protocol}
                onChange={(e) => upd('protocol', e.target.value)}
              >
                <option value="any">any</option>
                <option value="tcp">tcp</option>
                <option value="udp">udp</option>
                <option value="icmp">icmp</option>
              </select>
            </Field>
            <Field label="Src IP">
              <TinyInput value={rule.srcIp} onChange={(v) => upd('srcIp', v)} placeholder="any" />
            </Field>
            <Field label="Src Port">
              <TinyInput
                value={rule.srcPort}
                onChange={(v) => upd('srcPort', v)}
                placeholder="any"
              />
            </Field>
            <Field label="Dst IP">
              <TinyInput value={rule.dstIp} onChange={(v) => upd('dstIp', v)} placeholder="any" />
            </Field>
            <Field label="Dst Port">
              <TinyInput
                value={rule.dstPort}
                onChange={(v) => upd('dstPort', v)}
                placeholder="any"
              />
            </Field>
            <Field label="Direction">
              <select
                className="select text-[10px] h-6 py-0 px-2 w-full"
                value={rule.direction}
                onChange={(e) => upd('direction', e.target.value)}
              >
                <option value="in">in</option>
                <option value="out">out</option>
                <option value="both">both</option>
              </select>
            </Field>
          </div>
        </div>
      )}
    </div>
  )
}
