import { CheckCircle, XCircle, AlertTriangle, X, ArrowRight, Ban } from 'lucide-react'
import type { TraceResult } from '../../lib/api/index.ts'

export function ResultOverlay({ result, onClose }: { result: TraceResult; onClose: () => void }) {
  const blockedHop = result.hops.find((h) =>
    ['firewall_deny', 'firewall_drop', 'ttl_exceeded', 'no_route'].includes(h.action),
  )
  const deliveredHop = result.hops.find((h) => h.action === 'delivered')

  return (
    <div
      style={{
        position: 'absolute',
        top: 16,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 50,
        minWidth: 360,
        maxWidth: 520,
        animation: 'slideDown 0.25s ease-out',
        pointerEvents: 'auto',
      }}
    >
      <div
        style={{
          background: result.success ? '#0d2018' : '#1e0a0a',
          border: `1.5px solid ${result.success ? '#5ec27f' : '#ef6b5f'}`,
          borderRadius: 10,
          boxShadow: result.success ? '0 4px 24px #5ec27f44' : '0 4px 24px #ef6b5f44',
          padding: '12px 16px',
        }}
      >
        <div className="flex items-center gap-2 mb-2">
          {result.success ? (
            <CheckCircle size={16} color="#5ec27f" />
          ) : result.blocked ? (
            <XCircle size={16} color="#ef6b5f" />
          ) : (
            <AlertTriangle size={16} color="#e0b040" />
          )}
          <span
            style={{ fontSize: 13, fontWeight: 700, color: result.success ? '#5ec27f' : '#ef6b5f' }}
          >
            {result.success
              ? 'Packet Delivered'
              : result.blocked
                ? 'Packet Blocked'
                : 'Delivery Failed'}
          </span>
          <span style={{ fontSize: 11, color: '#a29f94', marginLeft: 4, fontFamily: 'monospace' }}>
            {result.hops.length - 1} hop{result.hops.length !== 2 ? 's' : ''} ·{' '}
            {result.totalLatencyMs.toFixed(2)} ms
          </span>
          <button
            onClick={onClose}
            style={{
              marginLeft: 'auto',
              color: '#8a887e',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: 2,
            }}
          >
            <X size={14} />
          </button>
        </div>

        {/* Packet summary */}
        <div
          style={{
            display: 'flex',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 8,
            fontSize: 11,
            fontFamily: 'monospace',
          }}
        >
          {[
            { k: 'Proto', v: result.packet.protocol.toUpperCase(), c: '#ffa657' },
            { k: 'Src', v: result.packet.srcIp, c: '#e9e6dc' },
            {
              k: 'Dst',
              v: `${result.packet.dstIp}${result.packet.dstPort ? `:${result.packet.dstPort}` : ''}`,
              c: '#e9e6dc',
            },
            { k: 'TTL', v: String(result.packet.ttl), c: '#e9e6dc' },
          ].map(({ k, v, c }) => (
            <span key={k} style={{ color: '#a29f94' }}>
              <span style={{ color: '#8a887e' }}>{k} </span>
              <span style={{ color: c }}>{v}</span>
            </span>
          ))}
        </div>

        {/* Path chips */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 4,
            fontSize: 11,
            fontFamily: 'monospace',
            marginBottom: blockedHop ? 8 : 0,
          }}
        >
          {result.hops.map((hop, i) => {
            const isBlocked = ['firewall_deny', 'firewall_drop'].includes(hop.action)
            const isDelivered = hop.action === 'delivered'
            return (
              <span key={hop.step} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                {i > 0 && <ArrowRight size={11} style={{ color: '#3a413b' }} />}
                <span
                  style={{
                    padding: '1px 6px',
                    borderRadius: 4,
                    fontSize: 10,
                    background: isBlocked ? '#3d0a0a' : isDelivered ? '#0d2a18' : '#1c201d',
                    color: isBlocked ? '#ef6b5f' : isDelivered ? '#5ec27f' : '#a29f94',
                    border: `1px solid ${isBlocked ? '#ef6b5f44' : isDelivered ? '#5ec27f44' : '#272c28'}`,
                  }}
                >
                  {hop.nodeName}
                </span>
              </span>
            )
          })}
        </div>

        {/* Block reason */}
        {blockedHop && (
          <div
            style={{
              marginTop: 8,
              padding: '8px 10px',
              borderRadius: 6,
              background: '#2d0a0a',
              border: '1px solid #ef6b5f33',
            }}
          >
            <div
              style={{
                fontSize: 11,
                color: '#ef6b5f',
                fontWeight: 600,
                marginBottom: 3,
                display: 'flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <Ban size={12} /> Blocked at {blockedHop.nodeName}
            </div>
            <div
              style={{ fontSize: 10, color: '#a29f94', fontFamily: 'monospace', lineHeight: 1.6 }}
            >
              {blockedHop.detail}
            </div>
            {blockedHop.firewallRule && (
              <div
                style={{
                  marginTop: 6,
                  padding: '4px 8px',
                  borderRadius: 4,
                  background: '#1a0808',
                  fontSize: 10,
                  fontFamily: 'monospace',
                  color: '#8a887e',
                  display: 'flex',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <span>
                  <span style={{ color: '#8a887e' }}>Rule #</span>
                  <span style={{ color: '#ffa657' }}>{blockedHop.firewallRule.priority}</span>
                </span>
                <span>
                  <span style={{ color: '#8a887e' }}>Action: </span>
                  <span style={{ color: '#ef6b5f', fontWeight: 700 }}>
                    {blockedHop.firewallRule.action.toUpperCase()}
                  </span>
                </span>
                <span style={{ color: '#a29f94' }}>"{blockedHop.firewallRule.description}"</span>
              </div>
            )}
          </div>
        )}

        {deliveredHop && (
          <div
            style={{
              marginTop: 8,
              padding: '6px 10px',
              borderRadius: 6,
              background: '#0a1e10',
              border: '1px solid #5ec27f33',
              fontSize: 10,
              color: '#5ec27f',
              fontFamily: 'monospace',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <CheckCircle size={12} style={{ flexShrink: 0 }} /> {deliveredHop.detail}
          </div>
        )}
      </div>
    </div>
  )
}

// A single row in the toolbar's "More" glass menu.
