import { useState } from 'react'
import { Trash2, ChevronDown, ChevronRight } from 'lucide-react'
import type { RoutingTableEntry, NetworkInterface } from '../../types/index.ts'

import { Field, TinyInput } from './panel-fields.tsx'

// The mask and the prefix length say the same thing, and the engine reads the prefix first, so editing one
// has to rewrite the other or the edit is silently ignored.
const prefixOfMask = (mask: string): number | null => {
  const parts = mask.split('.').map(Number)
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null
  const bits = parts.map((p) => p.toString(2).padStart(8, '0')).join('')
  return /^1*0*$/.test(bits) ? bits.indexOf('0') === -1 ? 32 : bits.indexOf('0') : null
}
const maskOfPrefix = (n: number): string =>
  [0, 8, 16, 24].map((s) => (n >= s + 8 ? 255 : n <= s ? 0 : 256 - 2 ** (8 - (n - s)))).join('.')

// ── Interface row ────────────────────────────────────────────────────────────
export function InterfaceRow({
  iface,
  onUpdate,
  onDelete,
}: {
  iface: NetworkInterface
  onUpdate: (updated: NetworkInterface) => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const upd = (k: keyof NetworkInterface, v: string) => onUpdate({ ...iface, [k]: v })
  const setMask = (mask: string) => {
    const n = prefixOfMask(mask)
    onUpdate({ ...iface, subnetMask: mask, cidr: n === null ? undefined : `/${n}` })
  }
  const setCidr = (cidr: string) => {
    const n = Number(cidr.replace('/', ''))
    const valid = cidr.replace('/', '') !== '' && Number.isInteger(n) && n >= 0 && n <= 32
    onUpdate({ ...iface, cidr, ...(valid ? { subnetMask: maskOfPrefix(n) } : {}) })
  }

  return (
    <div className="card p-0 overflow-hidden">
      <div
        className="flex items-center gap-2 px-2 py-1.5 cursor-pointer hover:bg-[var(--bg-700)]"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? (
          <ChevronDown size={10} className="text-[var(--text-muted)]" />
        ) : (
          <ChevronRight size={10} className="text-[var(--text-muted)]" />
        )}
        <span className="text-xs font-mono font-semibold text-[var(--text-primary)] flex-1">
          {iface.name || 'eth?'}
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation()
            onUpdate({ ...iface, status: iface.status === 'up' ? 'down' : 'up' })
          }}
          className={`text-xs font-bold px-1.5 py-0.5 rounded ${iface.status === 'up' ? 'bg-[rgba(94,194,127,0.2)] text-[var(--green)]' : 'bg-[rgba(239,107,95,0.2)] text-[var(--red)]'}`}
        >
          {iface.status.toUpperCase()}
        </button>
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
        <div className="px-2 pb-2 space-y-1.5 border-t border-[var(--border)]">
          <div className="pt-1.5 grid grid-cols-1 gap-1.5">
            <Field compact label="Name">
              <TinyInput value={iface.name} onChange={(v) => upd('name', v)} placeholder="eth0" />
            </Field>
            <Field compact label="IP">
              <TinyInput
                value={iface.ipAddress ?? ''}
                onChange={(v) => upd('ipAddress', v)}
                placeholder="10.0.0.1"
              />
            </Field>
            <Field compact label="Mask">
              <TinyInput
                value={iface.subnetMask ?? ''}
                onChange={setMask}
                placeholder="255.255.255.0"
              />
            </Field>
            <Field compact label="CIDR">
              <TinyInput
                value={iface.cidr ?? ''}
                onChange={setCidr}
                placeholder="/24"
              />
            </Field>
            <Field compact label="IPv6">
              <TinyInput
                value={iface.ipv6 ?? ''}
                onChange={(v) => upd('ipv6', v.trim())}
                placeholder="2001:db8:1::1/64"
              />
            </Field>
            <Field compact label="GW v6">
              <TinyInput
                value={iface.ipv6Gateway ?? ''}
                onChange={(v) => upd('ipv6Gateway', v.trim())}
                placeholder="from router"
              />
            </Field>
            <Field compact label="Speed">
              <TinyInput
                value={iface.speed ?? ''}
                onChange={(v) => upd('speed', v)}
                placeholder="1 Gbps"
              />
            </Field>
            <Field compact label="MAC">
              <TinyInput
                value={iface.macAddress ?? ''}
                onChange={(v) => upd('macAddress', v)}
                placeholder="aa:bb:cc:dd:ee:ff"
              />
            </Field>
            <Field compact label="VLAN">
              <TinyInput
                value={iface.vlan != null ? String(iface.vlan) : ''}
                onChange={(v) =>
                  onUpdate({ ...iface, vlan: v === '' ? undefined : parseInt(v, 10) || undefined })
                }
                type="number"
                placeholder="1 (untagged)"
              />
            </Field>
          </div>
          <Field compact label="Desc">
            <TinyInput
              value={iface.description ?? ''}
              onChange={(v) => upd('description', v)}
              placeholder="WAN link"
            />
          </Field>
        </div>
      )}
    </div>
  )
}

// ── Route row ────────────────────────────────────────────────────────────────
export function RouteRow({
  route,
  onUpdate,
  onDelete,
}: {
  route: RoutingTableEntry
  onUpdate: (updated: RoutingTableEntry) => void
  onDelete: () => void
}) {
  const upd = (k: keyof RoutingTableEntry, v: string | number) => onUpdate({ ...route, [k]: v })
  const typeColors: Record<string, string> = {
    connected: 'text-[var(--green)]',
    static: 'text-[var(--accent)]',
    default: 'text-[var(--yellow)]',
    dynamic: 'text-[var(--purple)]',
  }
  return (
    <tr className="border-b border-[color-mix(in_srgb,var(--border)_30%,transparent)] hover:bg-[var(--bg-700)] group">
      <td className="px-1 py-1">
        <input
          className="input text-xs h-5 py-0 px-1 font-mono w-full"
          value={route.destination}
          onChange={(e) => upd('destination', e.target.value)}
          placeholder="0.0.0.0"
        />
      </td>
      <td className="px-1 py-1">
        <input
          className="input text-xs h-5 py-0 px-1 font-mono w-full"
          value={route.mask}
          onChange={(e) => upd('mask', e.target.value)}
          placeholder="0.0.0.0"
        />
      </td>
      <td className="px-1 py-1">
        <input
          className="input text-xs h-5 py-0 px-1 font-mono w-full"
          value={route.gateway}
          onChange={(e) => upd('gateway', e.target.value)}
          placeholder="10.0.0.1"
        />
      </td>
      <td className="px-1 py-1">
        <input
          className="input text-xs h-5 py-0 px-1 font-mono w-full"
          value={route.interface}
          onChange={(e) => upd('interface', e.target.value)}
          placeholder="eth0"
        />
      </td>
      <td className="px-1 py-1">
        <input
          className="input text-xs h-5 py-0 px-1 font-mono w-12"
          type="number"
          value={route.metric}
          onChange={(e) => upd('metric', parseInt(e.target.value) || 0)}
        />
      </td>
      <td className="px-1 py-1">
        <select
          className="select text-xs h-5 py-0 px-1"
          value={route.type}
          onChange={(e) => upd('type', e.target.value)}
        >
          {(['static', 'connected', 'default', 'dynamic'] as const).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </td>
      <td className="px-1 py-1">
        <button
          onClick={onDelete}
          className={`opacity-0 group-hover:opacity-100 ${typeColors[route.type] ?? ''} transition-opacity`}
        >
          <Trash2 size={10} className="text-[var(--red)]" />
        </button>
      </td>
    </tr>
  )
}
