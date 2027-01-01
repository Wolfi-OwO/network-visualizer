import { useState, useEffect } from 'react'
import {
  X,
  Server,
  GitBranch,
  Shield,
  Wifi,
  Plus,
  Trash2,
  Network,
  Globe,
  Boxes,
  Power,
  Cpu,
  Cable,
} from 'lucide-react'
import type { NetworkNode, NetworkNodeConfig } from '../../types/index.ts'
import { meta, canHostServices, hardwareFor, isWireless, isDhcpClient } from './device-catalog.tsx'

import {
  SECURITY_ZONES,
  SERVICE_CATALOG,
  defaultDhcp,
  defaultDns,
  newDnsRecord,
  newIface,
  newRoute,
  newRule,
  newService,
} from './panel-defaults.ts'
import { Field, TinyInput } from './panel-fields.tsx'
import {
  WIFI_STANDARDS,
  isWifiCell,
  radiusOf,
  standardOf,
  type WifiStandard,
  bandsOf,
  WIFI_BAND_LABELS,
  type WifiBands,
} from './wifi-model.ts'

const isWifiDevice = (t: string) =>
  [
    'wifiap',
    'wifi_repeater',
    'mesh_router',
    'mesh_satellite',
    'laptop',
    'phone',
    'printer',
    'iot',
  ].includes(t)
import { InterfaceRow, RouteRow } from './network-rows.tsx'
import { FirewallRuleRow } from './firewall-rule-row.tsx'
import { ServiceRow } from './service-row.tsx'
import { DnsRecordRow } from './dns-record-row.tsx'
type PropsTab =
  'info' | 'interfaces' | 'routing' | 'firewall' | 'vlans' | 'dhcp' | 'dns' | 'services'

// Security zones a device can be assigned to
interface PropertiesPanelProps {
  node: NetworkNode | null
  onClose: () => void
  onChange?: (nodeId: string, config: NetworkNodeConfig) => void
}

// ── Main ─────────────────────────────────────────────────────────────────────
export default function PropertiesPanel({ node, onClose, onChange }: PropertiesPanelProps) {
  const [config, setConfig] = useState<NetworkNodeConfig>(node?.config ?? {})
  const [tab, setTab] = useState<PropsTab>('info')

  useEffect(() => {
    if (node) {
      setConfig(node.config)
      setTab('info')
    }
  }, [node?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // The power switch is flipped outside this panel (the node's own button, the power model), so mirror it here.
  // Without this the header kept saying "On" and the next edit wrote the stale value back over the new one.
  const nodePowered = node?.config.powered
  const nodeGridOff = node?.config.gridOff
  useEffect(() => {
    setConfig((c) =>
      c.powered === nodePowered && c.gridOff === nodeGridOff
        ? c
        : { ...c, powered: nodePowered, gridOff: nodeGridOff },
    )
  }, [nodePowered, nodeGridOff])

  // A DHCP lease (or any other change made outside this panel) rewrites the interface list while the panel is open.
  // Without mirroring it the new address stayed invisible until the device was selected again, and the next edit
  // here wrote the stale list back over the lease.
  const nodeInterfaces = node?.config.interfaces
  useEffect(() => {
    setConfig((c) => (c.interfaces === nodeInterfaces ? c : { ...c, interfaces: nodeInterfaces }))
  }, [nodeInterfaces])

  if (!node) return null

  const push = (partial: Partial<NetworkNodeConfig>) => {
    const next = { ...config, ...partial }
    setConfig(next)
    onChange?.(node.id, next)
  }

  const canShowTab = (id: PropsTab) => {
    if (id === 'info') return true
    if (id === 'interfaces') return node.type !== 'cloud' && node.type !== 'www'
    // Any device with a route gets the tab: repair tickets break the default gateway of PCs and printers too.
    if (id === 'routing')
      return ['router', 'firewall', 'server'].includes(node.type) || !!config.routingTable?.length
    if (id === 'firewall') return ['router', 'firewall'].includes(node.type)
    if (id === 'vlans') return ['switch', 'router'].includes(node.type)
    if (id === 'dhcp')
      return ['dhcp', 'router', 'l3switch', 'firewall', 'server'].includes(node.type)
    if (id === 'dns') return ['dns', 'www', 'server'].includes(node.type)
    if (id === 'services') return canHostServices(node.type)
    return false
  }

  const allTabs: { id: PropsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'info', label: 'Info', icon: <Server size={11} /> },
    { id: 'interfaces', label: 'Interfaces', icon: <Wifi size={11} /> },
    { id: 'services', label: 'Services', icon: <Boxes size={11} /> },
    { id: 'routing', label: 'Routing', icon: <GitBranch size={11} /> },
    { id: 'firewall', label: 'Firewall', icon: <Shield size={11} /> },
    { id: 'dhcp', label: 'DHCP', icon: <Network size={11} /> },
    { id: 'dns', label: 'DNS', icon: <Globe size={11} /> },
    { id: 'vlans', label: 'VLANs', icon: null as React.ReactNode },
  ]
  const tabs = allTabs.filter((t) => canShowTab(t.id))

  const ifaces = config.interfaces ?? []
  const routes = config.routingTable ?? []
  const rules = config.firewallRules ?? []
  const dhcp = config.dhcp ?? null
  const dns = config.dns ?? null
  const services = config.services ?? []
  const webPage = config.webPage ?? null
  const httpOn = services.some((s) => s.enabled && (s.port === 80 || s.port === 443))
  const m = meta(node.type)
  const HeaderIcon = m.Icon
  const powered = config.powered !== false && !config.gridOff

  return (
    <div className="flex flex-col h-full bg-[var(--bg-900)] border-l border-[var(--border)] w-full">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--border)] bg-[var(--bg-950)] shrink-0">
        <div className="flex items-center gap-2">
          <span
            className="w-7 h-7 rounded-md flex items-center justify-center shrink-0"
            style={{ background: m.bg, border: `1px solid ${m.color}55` }}
          >
            <HeaderIcon size={15} color={m.color} strokeWidth={1.9} />
          </span>
          <div>
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              {config.hostname ?? node.label}
            </div>
            <div className="text-xs text-[var(--text-muted)]">{m.label}</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('netviz:togglePower', { detail: { id: node.id } }),
              )
            }
            title={powered ? 'Power off' : 'Power on (auto-requests DHCP)'}
            className="flex items-center gap-1 px-1.5 py-1 rounded text-xs font-medium transition-colors"
            style={{
              background: powered ? 'rgba(94,194,127,0.15)' : 'var(--bg-800)',
              color: powered ? 'var(--green)' : 'var(--text-muted)',
            }}
          >
            <Power size={11} />
            {powered ? 'On' : 'Off'}
          </button>
          <button
            onClick={onClose}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors p-1"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-[var(--border)] bg-[var(--bg-950)] overflow-x-auto shrink-0">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={[
              'flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors',
              tab === t.id
                ? 'border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]',
            ].join(' ')}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {/* ── Info ── */}
        {tab === 'info' && (
          <div className="p-3 space-y-2">
            <Field label="Hostname">
              <TinyInput
                value={config.hostname ?? ''}
                onChange={(v) => push({ hostname: v })}
                placeholder="e.g. router-01"
              />
            </Field>
            {isWifiDevice(node.type) && (
              <>
                <Field label="Wi-Fi generation">
                  <select
                    value={standardOf({ type: node.type, config })}
                    onChange={(e) => push({ wifiStandard: e.target.value as WifiStandard })}
                    className="w-full rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-950)] px-1.5 py-1 font-mono text-xs text-[var(--text-primary)]"
                  >
                    {(Object.keys(WIFI_STANDARDS) as WifiStandard[]).map((k) => (
                      <option key={k} value={k}>
                        {WIFI_STANDARDS[k].label} · {WIFI_STANDARDS[k].band}
                      </option>
                    ))}
                  </select>
                </Field>
                {isWifiCell(node.type) && (
                  <Field label="Radios">
                    <select
                      value={bandsOf({ type: node.type, config })}
                      onChange={(e) => push({ wifiBands: Number(e.target.value) as WifiBands })}
                      className="w-full rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-950)] px-1.5 py-1 font-mono text-xs text-[var(--text-primary)]"
                    >
                      {([1, 2, 3, 4] as WifiBands[]).map((b) => (
                        <option key={b} value={b}>
                          {WIFI_BAND_LABELS[b]}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                {isWifiCell(node.type) && (
                  <Field label="Wi-Fi range (px)">
                    <TinyInput
                      value={String(radiusOf({ type: node.type, config }))}
                      onChange={(v) => {
                        const r = Math.round(Number(v))
                        if (Number.isFinite(r) && r >= 40 && r <= 1200) push({ wifiRadius: r })
                      }}
                      placeholder="e.g. 260"
                    />
                  </Field>
                )}
              </>
            )}
            <Field label="Description">
              <TinyInput
                value={config.description ?? ''}
                onChange={(v) => push({ description: v })}
                placeholder="e.g. Core router"
              />
            </Field>
            <Field label="Model">
              <TinyInput
                value={config.model ?? ''}
                onChange={(v) => push({ model: v })}
                placeholder="e.g. Cisco ISR 4321"
              />
            </Field>
            <Field label="OS">
              <TinyInput
                value={config.osType ?? ''}
                onChange={(v) => push({ osType: v })}
                placeholder="e.g. IOS 15.7"
              />
            </Field>
            <Field label="Mgmt IP">
              <TinyInput
                value={config.mgmtIp ?? ''}
                onChange={(v) => push({ mgmtIp: v })}
                placeholder="e.g. 192.168.1.1"
              />
            </Field>
            <Field label="Serial">
              <TinyInput
                value={config.serialNumber ?? ''}
                onChange={(v) => push({ serialNumber: v })}
                placeholder="e.g. SN-000001"
              />
            </Field>
            <Field label="Security Zone">
              <select
                className="select text-xs h-6 py-0 px-2 w-full"
                value={config.zone ?? ''}
                onChange={(e) => push({ zone: e.target.value || undefined })}
              >
                <option value="">— none —</option>
                {SECURITY_ZONES.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </Field>

            {/* Hardware / capabilities */}
            <div className="pt-2 mt-1 border-t border-[var(--border)]">
              <div className="text-xs font-semibold text-[var(--text-muted)] mb-1.5 flex items-center gap-1">
                <Cpu size={10} /> Hardware &amp; capabilities
              </div>
              <div className="flex flex-wrap gap-1">
                {hardwareFor(node.type).map((h) => (
                  <span
                    key={h}
                    className="text-xs px-1.5 py-0.5 rounded bg-[var(--bg-800)] border border-[var(--border)] text-[var(--text-secondary)]"
                  >
                    {h}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-2 mt-2 text-xs text-[var(--text-muted)]">
                <span className="flex items-center gap-1">
                  {isWireless(node.type) ? (
                    <>
                      <Wifi size={10} className="text-[var(--green)]" /> Wireless
                    </>
                  ) : (
                    <>
                      <Cable size={10} /> Wired only
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* ── Interfaces ── */}
        {tab === 'interfaces' && (
          <div className="p-2 space-y-1.5">
            {ifaces.map((iface, i) => (
              <InterfaceRow
                key={i}
                iface={iface}
                onUpdate={(updated) => {
                  const next = ifaces.map((x, j) => (j === i ? updated : x))
                  push({ interfaces: next })
                }}
                onDelete={() => {
                  push({ interfaces: ifaces.filter((_, j) => j !== i) })
                }}
              />
            ))}
            <button
              onClick={() =>
                push({
                  // A host gets its address from DHCP like its first card; a router or switch keeps a static one.
                  interfaces: [
                    ...ifaces,
                    isDhcpClient(node.type)
                      ? { ...newIface(ifaces), ipAddress: undefined }
                      : newIface(ifaces),
                  ],
                })
              }
              className="btn-ghost w-full justify-center text-xs"
            >
              <Plus size={10} /> Add Interface
            </button>
            {isDhcpClient(node.type) && (
              <button
                onClick={() =>
                  push({
                    interfaces: [
                      ...ifaces,
                      {
                        ...newIface(ifaces),
                        ipAddress: undefined,
                        virtual: true,
                        description: 'Virtual card',
                      },
                    ],
                  })
                }
                className="btn-ghost w-full justify-center text-xs"
                title="A virtual card inside the device asks DHCP too and gets the address the device already has"
              >
                <Plus size={10} /> Add virtual card
              </button>
            )}
          </div>
        )}

        {/* ── Routing ── */}
        {tab === 'routing' && (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    {['Dest', 'Mask', 'Gateway', 'Iface', 'M', 'Type', ''].map((h) => (
                      <th
                        key={h}
                        className="px-1 py-1.5 text-left text-[var(--text-muted)] font-semibold uppercase tracking-wider whitespace-nowrap"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {routes.map((r, i) => (
                    <RouteRow
                      key={r.id}
                      route={r}
                      onUpdate={(updated) => {
                        const next = routes.map((x, j) => (j === i ? updated : x))
                        push({ routingTable: next })
                      }}
                      onDelete={() => push({ routingTable: routes.filter((_, j) => j !== i) })}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="p-2">
              <button
                onClick={() => push({ routingTable: [...routes, newRoute(routes.length + 1)] })}
                className="btn-ghost w-full justify-center text-xs"
              >
                <Plus size={10} /> Add Route
              </button>
            </div>
          </div>
        )}

        {/* ── Firewall ── */}
        {tab === 'firewall' && (
          <div className="p-2 space-y-1.5">
            {rules.map((rule, i) => (
              <FirewallRuleRow
                key={rule.id}
                rule={rule}
                onUpdate={(updated) => {
                  const next = rules.map((x, j) => (j === i ? updated : x))
                  push({ firewallRules: next })
                }}
                onDelete={() => push({ firewallRules: rules.filter((_, j) => j !== i) })}
              />
            ))}
            <button
              onClick={() => push({ firewallRules: [...rules, newRule(rules.length + 1)] })}
              className="btn-ghost w-full justify-center text-xs"
            >
              <Plus size={10} /> Add Rule
            </button>
          </div>
        )}

        {/* ── Services ── */}
        {tab === 'services' && (
          <div className="p-3 space-y-3">
            {/* Quick-add common services */}
            <div>
              <div className="text-xs font-semibold text-[var(--text-muted)] mb-1.5">Quick add</div>
              <div className="flex flex-wrap gap-1">
                {SERVICE_CATALOG.map((svc) => {
                  const on = services.some((s) => s.name === svc.name)
                  return (
                    <button
                      key={svc.name}
                      disabled={on}
                      onClick={() =>
                        push({
                          services: [
                            ...services,
                            {
                              id: `svc-${Date.now()}-${svc.port}`,
                              name: svc.name,
                              port: svc.port,
                              protocol: svc.protocol,
                              enabled: true,
                            },
                          ],
                        })
                      }
                      className="text-xs font-mono px-1.5 py-0.5 rounded border transition-colors disabled:opacity-40"
                      style={{
                        background: 'var(--bg-800)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }}
                      title={on ? 'Already added' : `Open ${svc.protocol}/${svc.port}`}
                    >
                      + {svc.name}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Open ports / running services — fully editable */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--text-muted)]">
                Open ports / services
              </div>
              {services.map((s, i) => (
                <ServiceRow
                  key={s.id}
                  svc={s}
                  onUpdate={(updated) =>
                    push({ services: services.map((x, j) => (j === i ? updated : x)) })
                  }
                  onDelete={() => push({ services: services.filter((_, j) => j !== i) })}
                />
              ))}
              <button
                onClick={() => push({ services: [...services, newService()] })}
                className="btn-ghost w-full justify-center text-xs"
              >
                <Plus size={10} /> Add custom service / open port
              </button>
              {services.length === 0 && (
                <p className="text-xs text-[var(--text-muted)] text-center py-1">
                  No open ports. Add a service to make this host respond to traffic on that port.
                </p>
              )}
            </div>

            {/* Mini web page editor (when HTTP/HTTPS is on) */}
            {httpOn && (
              <div className="space-y-1.5 border-t border-[var(--border)] pt-2">
                <div className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-1">
                  <Globe size={10} /> Hosted web page
                </div>
                <Field label="Title">
                  <TinyInput
                    value={webPage?.title ?? ''}
                    onChange={(v) => push({ webPage: { title: v, body: webPage?.body ?? '' } })}
                    placeholder="e.g. My Company Intranet"
                    className="w-full"
                  />
                </Field>
                <textarea
                  className="input text-xs w-full h-24 font-mono resize-none"
                  value={webPage?.body ?? ''}
                  onChange={(e) =>
                    push({ webPage: { title: webPage?.title ?? '', body: e.target.value } })
                  }
                  placeholder={'<h1>Welcome</h1>\n<p>This page is served by this device.</p>'}
                />
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  When another device sends an HTTP request to this host, the trace shows the page
                  title in the response.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── DHCP ── */}
        {tab === 'dhcp' && (
          <div className="p-3 space-y-2">
            {['router', 'l3switch', 'firewall'].includes(node.type) && (
              <div className="rounded-md border border-[var(--border)] p-2 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    DHCP relay (ip helper-address)
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.dhcpRelay === true}
                    aria-label="DHCP relay"
                    onClick={() => push({ dhcpRelay: config.dhcpRelay !== true })}
                    className={`w-8 h-4 rounded-full transition-colors relative ${config.dhcpRelay ? 'bg-[var(--green)]' : 'bg-[var(--bg-600)]'}`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white transition-transform ${config.dhcpRelay ? 'translate-x-3.5' : ''}`}
                    />
                  </button>
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  DHCP requests are broadcasts and stop at this device. With the relay on, it passes
                  them on to a DHCP server in another subnet.
                </p>
              </div>
            )}
            {!dhcp ? (
              <div className="text-center py-6 space-y-3">
                <p className="text-xs text-[var(--text-muted)]">
                  No DHCP scope configured on this device.
                </p>
                <button
                  onClick={() => push({ dhcp: defaultDhcp() })}
                  className="btn-primary text-xs mx-auto"
                >
                  <Plus size={10} /> Enable DHCP Server
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    DHCP Scope
                  </span>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <span className="text-xs text-[var(--text-muted)]">
                      {dhcp.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    <button
                      onClick={() => push({ dhcp: { ...dhcp, enabled: !dhcp.enabled } })}
                      className={`w-8 h-4 rounded-full transition-colors relative ${dhcp.enabled ? 'bg-[var(--green)]' : 'bg-[var(--bg-600)]'}`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white transition-transform ${dhcp.enabled ? 'translate-x-3.5' : ''}`}
                      />
                    </button>
                  </label>
                </div>
                <Field label="Pool Start">
                  <TinyInput
                    value={dhcp.poolStart}
                    onChange={(v) => push({ dhcp: { ...dhcp, poolStart: v } })}
                    placeholder="e.g. 192.168.1.100"
                  />
                </Field>
                <Field label="Pool End">
                  <TinyInput
                    value={dhcp.poolEnd}
                    onChange={(v) => push({ dhcp: { ...dhcp, poolEnd: v } })}
                    placeholder="e.g. 192.168.1.200"
                  />
                </Field>
                <Field label="Subnet Mask">
                  <TinyInput
                    value={dhcp.subnetMask}
                    onChange={(v) => push({ dhcp: { ...dhcp, subnetMask: v } })}
                    placeholder="e.g. 255.255.255.0"
                  />
                </Field>
                <Field label="Gateway">
                  <TinyInput
                    value={dhcp.gateway}
                    onChange={(v) => push({ dhcp: { ...dhcp, gateway: v } })}
                    placeholder="e.g. 192.168.1.1"
                  />
                </Field>
                <Field label="DNS Servers">
                  <TinyInput
                    value={dhcp.dnsServers}
                    onChange={(v) => push({ dhcp: { ...dhcp, dnsServers: v } })}
                    placeholder="e.g. 8.8.8.8, 1.1.1.1"
                  />
                </Field>
                <Field label="Lease (h)">
                  <TinyInput
                    value={String(dhcp.leaseHours)}
                    onChange={(v) => push({ dhcp: { ...dhcp, leaseHours: parseInt(v) || 0 } })}
                    type="number"
                  />
                </Field>
                <button
                  onClick={() => push({ dhcp: undefined })}
                  className="btn-ghost w-full justify-center text-xs text-[var(--red)] mt-2"
                >
                  <Trash2 size={10} /> Remove DHCP Scope
                </button>
              </>
            )}
          </div>
        )}

        {/* ── DNS ── */}
        {tab === 'dns' && (
          <div className="p-2 space-y-2">
            {!dns ? (
              <div className="text-center py-6 space-y-3">
                <p className="text-xs text-[var(--text-muted)]">
                  No DNS zone configured on this device.
                </p>
                <button
                  onClick={() => push({ dns: defaultDns() })}
                  className="btn-primary text-xs mx-auto"
                >
                  <Plus size={10} /> Enable DNS Server
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">DNS Zone</span>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <span className="text-xs text-[var(--text-muted)]">
                      {dns.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    <button
                      onClick={() => push({ dns: { ...dns, enabled: !dns.enabled } })}
                      className={`w-8 h-4 rounded-full transition-colors relative ${dns.enabled ? 'bg-[var(--green)]' : 'bg-[var(--bg-600)]'}`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white transition-transform ${dns.enabled ? 'translate-x-3.5' : ''}`}
                      />
                    </button>
                  </label>
                </div>
                <div className="px-1">
                  <Field label="Forwarders">
                    <TinyInput
                      value={dns.forwarders}
                      onChange={(v) => push({ dns: { ...dns, forwarders: v } })}
                      placeholder="e.g. 8.8.8.8, 1.1.1.1"
                    />
                  </Field>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)]">
                        {['Hostname', 'Type', 'Value', 'TTL', ''].map((h) => (
                          <th
                            key={h}
                            className="px-1 py-1.5 text-left text-[var(--text-muted)] font-semibold uppercase tracking-wider whitespace-nowrap"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {dns.records.map((r, i) => (
                        <DnsRecordRow
                          key={r.id}
                          record={r}
                          onUpdate={(updated) =>
                            push({
                              dns: {
                                ...dns,
                                records: dns.records.map((x, j) => (j === i ? updated : x)),
                              },
                            })
                          }
                          onDelete={() =>
                            push({
                              dns: { ...dns, records: dns.records.filter((_, j) => j !== i) },
                            })
                          }
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
                <button
                  onClick={() =>
                    push({ dns: { ...dns, records: [...dns.records, newDnsRecord()] } })
                  }
                  className="btn-ghost w-full justify-center text-xs"
                >
                  <Plus size={10} /> Add Record
                </button>
                <button
                  onClick={() => push({ dns: undefined })}
                  className="btn-ghost w-full justify-center text-xs text-[var(--red)]"
                >
                  <Trash2 size={10} /> Remove DNS Zone
                </button>
              </>
            )}
          </div>
        )}

        {/* ── VLANs ── */}
        {tab === 'vlans' && (
          <div className="p-2 space-y-2">
            {(config.vlans ?? []).map((vlan) => (
              <div key={vlan.id} className="card p-2">
                <div className="flex items-center gap-2 mb-1">
                  <span className="badge bg-[rgba(230,162,60,0.18)] text-[var(--accent)] text-xs font-mono">
                    VLAN {vlan.id}
                  </span>
                  <span className="text-xs font-medium text-[var(--text-primary)]">
                    {vlan.name}
                  </span>
                </div>
                {vlan.ports.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {vlan.ports.map((p) => (
                      <span
                        key={p}
                        className="text-xs font-mono text-[var(--text-muted)] bg-[var(--bg-700)] px-1 py-0.5 rounded"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {!config.vlans?.length && (
              <p className="text-xs text-[var(--text-muted)] text-center py-4">
                No VLANs configured
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
