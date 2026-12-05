import { Info, CheckCircle, AlertTriangle, XCircle, type LucideIcon } from 'lucide-react'
import type { StatusKind, StatusMessage } from './network-builder-page.reducer.ts'

export function MenuItem({
  icon: Icon,
  label,
  onClick,
  active,
  danger,
  disabled,
}: {
  icon: React.ComponentType<{ size?: number }>
  label: string
  onClick: () => void
  active?: boolean
  danger?: boolean
  disabled?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={[
        'flex items-center gap-2.5 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left transition-colors disabled:opacity-40',
        active
          ? 'bg-white/10 text-[var(--accent)]'
          : danger
            ? 'text-[var(--red)] hover:bg-white/5'
            : 'text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)]',
      ].join(' ')}
    >
      <Icon size={13} />
      {label}
      {active && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />}
    </button>
  )
}

// Transient message in the toolbar. Severity picks both the icon and the colour.
export const STATUS_STYLE: Record<StatusKind, { Icon: LucideIcon; className: string }> = {
  info: { Icon: Info, className: 'text-[var(--text-secondary)]' },
  success: { Icon: CheckCircle, className: 'text-[var(--green)]' },
  warn: { Icon: AlertTriangle, className: 'text-[var(--yellow)]' },
  error: { Icon: XCircle, className: 'text-[var(--red)]' },
}

export function StatusPill({ status }: { status: StatusMessage }) {
  const { Icon, className } = STATUS_STYLE[status.kind]
  return (
    <span
      title={status.text}
      className={`flex min-w-0 items-center gap-1.5 text-[11px] font-mono ${className}`}
    >
      <Icon size={12} className="shrink-0" />
      <span className="truncate">{status.text}</span>
    </span>
  )
}
