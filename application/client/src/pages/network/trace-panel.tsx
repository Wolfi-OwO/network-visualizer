import {
  X,
  CheckCircle,
  XCircle,
  AlertTriangle,
  ArrowRight,
  Clock,
  Play,
  MoveRight,
  Route,
  ShieldCheck,
  ShieldX,
  ShieldOff,
  TimerOff,
  RouteOff,
  Ban,
  HelpCircle,
  type LucideIcon,
} from 'lucide-react'
import type { TraceResult, TraceHop } from '../../lib/api/index.ts'
import { meta } from './device-catalog.tsx'

const ACTION_CONFIG: Record<
  string,
  { label: string; color: string; bg: string; Icon: LucideIcon }
> = {
  start: { label: 'Start', color: '#58a6ff', bg: 'rgba(88,166,255,0.12)', Icon: Play },
  switch_forward: {
    label: 'L2 Forward',
    color: '#5ec27f',
    bg: 'rgba(94,194,127,0.10)',
    Icon: MoveRight,
  },
  route: { label: 'L3 Route', color: '#58a6ff', bg: 'rgba(88,166,255,0.10)', Icon: Route },
  firewall_allow: {
    label: 'FW Allow',
    color: '#5ec27f',
    bg: 'rgba(94,194,127,0.12)',
    Icon: ShieldCheck,
  },
  firewall_deny: { label: 'FW Deny', color: '#ef6b5f', bg: 'rgba(239,107,95,0.12)', Icon: ShieldX },
  firewall_drop: {
    label: 'FW Drop',
    color: '#e0b040',
    bg: 'rgba(210,153,34,0.12)',
    Icon: ShieldOff,
  },
  delivered: {
    label: 'Delivered',
    color: '#5ec27f',
    bg: 'rgba(94,194,127,0.15)',
    Icon: CheckCircle,
  },
  ttl_exceeded: {
    label: 'TTL Exceeded',
    color: '#ef6b5f',
    bg: 'rgba(239,107,95,0.12)',
    Icon: TimerOff,
  },
  no_route: { label: 'No Route', color: '#ef6b5f', bg: 'rgba(239,107,95,0.12)', Icon: RouteOff },
  port_closed: { label: 'Port Closed', color: '#ef6b5f', bg: 'rgba(239,107,95,0.12)', Icon: Ban },
}

interface TracePanelProps {
  result: TraceResult
  activeStep: number
  onClose: () => void
}

function HopRow({ hop, active, done }: { hop: TraceHop; active: boolean; done: boolean }) {
  const cfg = ACTION_CONFIG[hop.action] ?? {
    label: hop.action,
    color: '#a29f94',
    bg: 'rgba(139,148,158,0.1)',
    Icon: HelpCircle,
  }
  const nm = meta(hop.nodeType)
  const NodeIcon = nm.Icon
  const ActionIcon = cfg.Icon
  return (
    <div
      // The route is read in order: each hop arrives just after the one before it.
      style={{ animationDelay: `${Math.min(hop.step, 12) * 70}ms` }}
      className={[
        'side-in flex gap-2 p-2 rounded-md border transition-[background-color,border-color,opacity] duration-300',
        active ? 'border-[var(--accent)] bg-[rgba(230,162,60,0.08)]' : '',
        !active && done ? 'border-[color-mix(in_srgb,var(--border)_50%,transparent)] opacity-90' : '',
        !active && !done ? 'border-transparent opacity-40' : '',
      ].join(' ')}
    >
      {/* Step badge */}
      <div
        className="w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-0.5"
        style={{ background: cfg.bg, color: cfg.color }}
      >
        {hop.step}
      </div>

      <div className="flex-1 min-w-0">
        {/* Header */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <NodeIcon size={13} color={nm.color} strokeWidth={1.9} />
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {hop.nodeName}
          </span>
          <ArrowRight size={9} className="text-[var(--text-muted)]" />
          <span
            className="inline-flex items-center gap-1 text-xs font-mono font-bold px-1.5 py-0.5 rounded"
            style={{ background: cfg.bg, color: cfg.color }}
          >
            <ActionIcon size={10} strokeWidth={2.4} /> {cfg.label}
          </span>
          {hop.latencyMs > 0 && (
            <span className="text-xs font-mono text-[var(--text-muted)] flex items-center gap-0.5 ml-auto">
              <Clock size={8} /> {hop.latencyMs.toFixed(2)}ms
            </span>
          )}
        </div>

        {/* Detail */}
        <p className="text-xs text-[var(--text-muted)] mt-0.5 font-mono leading-relaxed">
          {hop.detail}
        </p>

        {/* Firewall rule */}
        {hop.firewallRule && (
          <div className="mt-1 px-2 py-1 rounded text-xs font-mono bg-[var(--bg-700)] text-[var(--text-muted)]">
            Rule #{hop.firewallRule.priority}: {hop.firewallRule.description}
          </div>
        )}
      </div>
    </div>
  )
}

export default function TracePanel({ result, activeStep, onClose }: TracePanelProps) {
  return (
    <div className="flex flex-col h-full bg-[var(--bg-900)] border-l border-[var(--border)] w-full">
      {/* Header */}
      <div
        className={[
          'flex items-center justify-between px-3 py-2 border-b border-[var(--border)] shrink-0',
          result.success ? 'bg-[rgba(94,194,127,0.08)]' : 'bg-[rgba(239,107,95,0.08)]',
        ].join(' ')}
      >
        <div className="flex items-center gap-2">
          {result.success ? (
            <CheckCircle size={14} className="dialog-in text-[var(--green)]" />
          ) : result.blocked ? (
            <XCircle size={14} className="dialog-in text-[var(--red)]" />
          ) : (
            <AlertTriangle size={14} className="text-[var(--yellow)]" />
          )}
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {result.success ? 'Delivered' : result.blocked ? 'Blocked' : 'Failed'}
          </span>
          <span className="text-xs text-[var(--text-muted)] font-mono">
            {result.hops.length} hops · {result.totalLatencyMs.toFixed(2)}ms
          </span>
        </div>
        <button
          onClick={onClose}
          className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 transition-colors"
        >
          <X size={13} />
        </button>
      </div>

      {/* Packet info */}
      <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--bg-950)] shrink-0">
        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
          {[
            ['Protocol', result.packet.protocol.toUpperCase()],
            ['Source', result.packet.srcIp],
            [
              'Destination',
              `${result.packet.dstIp}${result.packet.dstPort ? `:${result.packet.dstPort}` : ''}`,
            ],
            ['TTL', String(result.packet.ttl)],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center gap-1">
              <span className="text-xs text-[var(--text-muted)] uppercase">{k}:</span>
              <span className="text-xs font-mono text-[var(--text-primary)]">{v}</span>
            </div>
          ))}
        </div>
        {result.blocked && result.blockedAt && (
          <div className="mt-1 text-xs text-[var(--red)] font-mono">
            Blocked at: {result.blockedAt} — {result.blockedBy}
          </div>
        )}
      </div>

      {/* Hop list */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {result.hops.map((hop) => (
          <HopRow
            key={hop.step}
            hop={hop}
            active={hop.step === activeStep}
            done={hop.step < activeStep}
          />
        ))}
      </div>
    </div>
  )
}
