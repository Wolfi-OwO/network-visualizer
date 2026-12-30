import { useMedia } from '../../hooks/use-media.ts'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Packet } from '../../types/index.ts'

const COL_WIDTHS = ['5.25rem', '7.25rem', '8.75rem', '8.75rem', '4.875rem', '4.25rem', 'auto']
const HEADERS = ['No.', 'Time', 'Source', 'Destination', 'Protocol', 'Length', 'Info']

function protoClass(proto: string) {
  const known = [
    'HTTP',
    'HTTPS',
    'DNS',
    'mDNS',
    'TCP',
    'UDP',
    'ICMP',
    'ARP',
    'TLS',
    'SSH',
    'DHCP',
    'STP',
    'NTP',
    'LLDP',
    'SNMP',
    'OSPF',
    'SSDP',
    'SIP',
  ]
  return known.includes(proto) ? `proto-${proto}` : 'proto-default'
}

interface PacketListProps {
  /** Shown when there is nothing to list. */
  empty: string
  packets: Packet[]
  selectedId: number | null
  onSelect: (p: Packet) => void
  autoScroll: boolean
  onAutoScrollChange?: (on: boolean) => void
}

// Sum of the fixed columns plus a comfortable floor for the flexible Info
// column — on narrow screens the table can't shrink below this, so the
// shared scroll container below scrolls it horizontally instead of clipping it.
const TABLE_MIN_WIDTH = '47.1875rem'
const ROW_HEIGHT = 21
// Phones get two lines per packet: seven columns cannot fit, and scrolling sideways hid protocol and info.
const PHONE_ROW_HEIGHT = 46
const OVERSCAN = 20

const rootScale = () => parseFloat(getComputedStyle(document.documentElement).fontSize) / 16
const onResize = (change: () => void) => {
  window.addEventListener('resize', change)
  return () => window.removeEventListener('resize', change)
}
const useRootScale = () => useSyncExternalStore(onResize, rootScale)

export default function PacketList({
  empty,
  packets,
  selectedId,
  onSelect,
  autoScroll,
  onAutoScrollChange,
}: PacketListProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  // Narrow or short: a phone either way up, and a tablet beside its sidebar.
  const phone = useMedia('(max-width: 1023px), (max-height: 500px)')
  // Large screens raise the root font size; rows of a fixed pixel height would then overlap.
  const scale = useRootScale()
  const rowHeight = Math.round((phone ? PHONE_ROW_HEIGHT : ROW_HEIGHT) * scale)
  // Only the rows in view are mounted: thousands of full DOM rows made the tab crawl, and
  // content-visibility still keeps every node in the tree. Row height is fixed so the window is plain arithmetic.
  const [view, setView] = useState({ top: 0, height: 600 })

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () =>
      setView((v) => (v.height === el.clientHeight ? v : { ...v, height: el.clientHeight }))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [packets.length, autoScroll])

  // While following the tail, the window is derived from the packet count: the scroll event arrives a frame after
  // a new batch, which left the list blank for that frame.
  const top = autoScroll ? Math.max(0, packets.length * rowHeight - view.height) : view.top
  // Opening the lower panel shrinks the list; keep the tapped packet in view.
  useEffect(() => {
    const el = scrollRef.current
    const index = packets.findIndex((p) => p.id === selectedId)
    if (!phone || !el || index < 0) return
    el.scrollTop = index * rowHeight - el.clientHeight / 2 + rowHeight
    // Only on selection and resize: new packets must not drag the view back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, view.height])

  const startIndex = Math.max(0, Math.floor(top / rowHeight) - OVERSCAN)
  const endIndex = Math.min(packets.length, Math.ceil((top + view.height) / rowHeight) + OVERSCAN)
  const visible = packets.slice(startIndex, endIndex)

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Shared scroll container for header + rows, so they never desync horizontally */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-auto"
        // Following the tail used to snap back to the bottom on every new packet, so the list could
        // never be scrolled up. Scrolling away from the bottom now pauses it; reaching the bottom resumes it.
        onScroll={(e) => {
          const el = e.currentTarget
          setView({ top: el.scrollTop, height: el.clientHeight })
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24
          if (atBottom !== autoScroll) onAutoScrollChange?.(atBottom)
        }}
        tabIndex={0}
        role="region"
        aria-label="Captured packets"
      >
        <div style={{ minWidth: phone ? undefined : TABLE_MIN_WIDTH }}>
          {/* Header (sticky within the scroll container) */}
          <div
            className={`${phone ? 'hidden' : 'flex'} items-center bg-[var(--bg-950)] border-b border-[var(--border)] sticky top-0 z-10`}
          >
            {HEADERS.map((h, i) => (
              <div
                key={h}
                className="px-2 py-1.5 text-xs font-semibold text-[var(--text-muted)] shrink-0 border-r border-[var(--border)] last:border-r-0"
                style={{
                  width: COL_WIDTHS[i],
                  minWidth: COL_WIDTHS[i],
                  flex: i === 6 ? '1' : undefined,
                }}
              >
                {h}
              </div>
            ))}
          </div>

          {/* Rows */}
          {packets.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-xs text-[var(--text-muted)]">
              {empty}
            </div>
          ) : (
            <>
              <div style={{ height: startIndex * rowHeight }} />
              {visible.map((p) =>
                phone ? (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => {
                      onAutoScrollChange?.(false)
                      onSelect(p)
                    }}
                    aria-pressed={selectedId === p.id}
                    className={[
                      'block w-full overflow-hidden px-3 text-left font-mono text-xs border-b border-[var(--border)] active:bg-[var(--bg-800)]',
                      protoClass(p.protocol),
                      selectedId === p.id ? 'row-selected' : '',
                    ].join(' ')}
                    style={{ height: rowHeight }}
                  >
                    <span className="flex items-center gap-2">
                      <span className={['badge shrink-0', protoBadgeColor(p.protocol)].join(' ')}>
                        {p.protocol}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[var(--text-primary)]">
                        {p.ip?.srcIp ?? p.ethernet?.srcMac ?? '—'} →{' '}
                        {p.ip?.dstIp ?? p.ethernet?.dstMac ?? '—'}
                      </span>
                      <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                        {p.length} B
                      </span>
                    </span>
                    <span className="block truncate text-[var(--text-secondary)]">{p.info}</span>
                  </button>
                ) : (
                  <div
                    key={p.id}
                    onClick={() => onSelect(p)}
                    className={[
                      'flex items-center cursor-pointer transition-colors border-b border-[color-mix(in_srgb,var(--border)_30%,transparent)]',
                      protoClass(p.protocol),
                      selectedId === p.id ? 'row-selected' : '',
                    ].join(' ')}
                    style={{ height: rowHeight }}
                  >
                    <Cell width={COL_WIDTHS[0]} mono>
                      {p.id}
                    </Cell>
                    <Cell width={COL_WIDTHS[1]} mono>
                      {p.relativeTime.toFixed(6)}
                    </Cell>
                    <Cell width={COL_WIDTHS[2]} mono truncate>
                      {p.ip?.srcIp ?? p.ethernet?.srcMac ?? '—'}
                    </Cell>
                    <Cell width={COL_WIDTHS[3]} mono truncate>
                      {p.ip?.dstIp ?? p.ethernet?.dstMac ?? '—'}
                    </Cell>
                    <Cell width={COL_WIDTHS[4]}>
                      <span className={['badge text-xs', protoBadgeColor(p.protocol)].join(' ')}>
                        {p.protocol}
                      </span>
                    </Cell>
                    <Cell width={COL_WIDTHS[5]} mono>
                      {p.length}
                    </Cell>
                    <Cell flex mono truncate>
                      {p.info}
                    </Cell>
                  </div>
                ),
              )}
              <div style={{ height: (packets.length - endIndex) * rowHeight }} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

interface CellProps {
  width?: string
  children: React.ReactNode
  mono?: boolean
  flex?: boolean
  truncate?: boolean
}

function Cell({ width, children, mono, flex, truncate }: CellProps) {
  return (
    <div
      className={[
        'px-2 py-0.5 text-xs border-r border-[color-mix(in_srgb,var(--border)_20%,transparent)] last:border-r-0 shrink-0',
        mono ? 'font-mono' : '',
        truncate ? 'overflow-hidden text-ellipsis whitespace-nowrap' : 'whitespace-nowrap',
        'text-[var(--text-primary)]',
      ].join(' ')}
      style={{
        width: flex ? undefined : width,
        minWidth: flex ? undefined : width,
        flex: flex ? 1 : undefined,
        overflow: truncate ? 'hidden' : undefined,
      }}
    >
      {children}
    </div>
  )
}

function protoBadgeColor(proto: string): string {
  const map: Record<string, string> = {
    HTTP: 'bg-[rgba(94,194,127,0.2)] text-[#5ec27f]',
    HTTPS: 'bg-[rgba(94,194,127,0.15)] text-[#4aa869]',
    DNS: 'bg-[rgba(88,166,255,0.2)] text-[#58a6ff]',
    TCP: 'bg-[rgba(139,148,158,0.2)] text-[#a29f94]',
    UDP: 'bg-[rgba(210,153,34,0.2)] text-[#e0b040]',
    ICMP: 'bg-[rgba(239,107,95,0.2)] text-[#f58a80]',
    ARP: 'bg-[rgba(188,140,255,0.2)] text-[#bc8cff]',
    TLS: 'bg-[rgba(255,166,87,0.2)] text-[#ffa657]',
    SSH: 'bg-[rgba(94,194,127,0.15)] text-[#5ec27f]',
    mDNS: 'bg-[rgba(121,192,255,0.2)] text-[#79c0ff]',
    DHCP: 'bg-[rgba(45,212,191,0.2)] text-[#2dd4bf]',
    STP: 'bg-[rgba(227,179,65,0.2)] text-[#e8c15a]',
    NTP: 'bg-[rgba(86,212,221,0.2)] text-[#56d4dd]',
    LLDP: 'bg-[rgba(163,113,247,0.2)] text-[#a371f7]',
    SNMP: 'bg-[rgba(247,120,186,0.2)] text-[#f778ba]',
    OSPF: 'bg-[rgba(94,194,127,0.2)] text-[#5ec27f]',
    SSDP: 'bg-[rgba(156,163,175,0.2)] text-[#9ca3af]',
    SIP: 'bg-[rgba(255,123,114,0.2)] text-[#ff7b72]',
  }
  return map[proto] ?? 'bg-[rgba(110,118,129,0.2)] text-[#a29f94]'
}
