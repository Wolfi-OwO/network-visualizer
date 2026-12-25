import { Trash2 } from 'lucide-react'
import type { DnsRecord, DnsRecordType } from '../../types/index.ts'

// ── DNS record row ─────────────────────────────────────────────────────────
export function DnsRecordRow({
  record,
  onUpdate,
  onDelete,
}: {
  record: DnsRecord
  onUpdate: (r: DnsRecord) => void
  onDelete: () => void
}) {
  const upd = (k: keyof DnsRecord, v: string | number) => onUpdate({ ...record, [k]: v })
  return (
    <tr className="border-b border-[color-mix(in_srgb,var(--border)_30%,transparent)] hover:bg-[var(--bg-700)] group">
      <td className="px-1 py-1">
        <input
          className="input text-xs h-5 py-0 px-1 font-mono w-full"
          value={record.hostname}
          onChange={(e) => upd('hostname', e.target.value)}
          placeholder="www.site.com"
        />
      </td>
      <td className="px-1 py-1">
        <select
          className="select text-xs h-5 py-0 px-1"
          value={record.type}
          onChange={(e) => upd('type', e.target.value as DnsRecordType)}
        >
          {(['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT'] as const).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </td>
      <td className="px-1 py-1">
        <input
          className="input text-xs h-5 py-0 px-1 font-mono w-full"
          value={record.value}
          onChange={(e) => upd('value', e.target.value)}
          placeholder="10.0.0.5"
        />
      </td>
      <td className="px-1 py-1">
        <input
          className="input text-xs h-5 py-0 px-1 font-mono w-14"
          type="number"
          value={record.ttl}
          onChange={(e) => upd('ttl', parseInt(e.target.value) || 0)}
        />
      </td>
      <td className="px-1 py-1">
        <button onClick={onDelete} className="opacity-0 group-hover:opacity-100 transition-opacity">
          <Trash2 size={10} className="text-[var(--red)]" />
        </button>
      </td>
    </tr>
  )
}
