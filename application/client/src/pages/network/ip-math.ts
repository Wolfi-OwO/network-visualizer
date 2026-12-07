import type { NetworkNodeConfig, NetworkInterface } from '../../types/index.ts'

export function ipToInt(ip: string): number {
  return ip.split('.').reduce((a, o) => (a << 8) | (parseInt(o, 10) || 0), 0) >>> 0
}
export function intToIp(n: number): string {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
}
export function maskToCidr(mask: string): number {
  return mask.split('.').reduce((a, o) => {
    let b = parseInt(o, 10) || 0,
      c = 0
    while (b & 0x80) {
      c++
      b = (b << 1) & 0xff
    }
    return a + c
  }, 0)
}
export function setLastOctet(ip: string, last: number): string {
  const p = ip.split('.')
  if (p.length === 4) p[3] = String(last)
  return p.join('.')
}

// Set one interface's IP / mask / cidr (creating eth0 if needed); index 0 is the primary interface
export function assignIfaceAt(
  config: NetworkNodeConfig,
  index: number,
  ip: string,
  mask: string,
  cidr: string,
  desc?: string,
): NetworkNodeConfig {
  const base: NetworkInterface[] =
    config.interfaces && config.interfaces.length
      ? [...config.interfaces]
      : [{ name: 'eth0', status: 'up', speed: '1 Gbps' }]
  // The slot can be gone when a lease lands after the card was deleted; never write a half-filled interface.
  const slot = base[index] as NetworkInterface | undefined
  base[index] = {
    speed: '1 Gbps',
    ...slot,
    name: slot?.name ?? `eth${index}`,
    status: slot?.status ?? 'up',
    ipAddress: ip,
    subnetMask: mask,
    cidr,
    ...(desc ? { description: desc } : {}),
  }
  return { ...config, interfaces: base }
}

export const assignIface = (
  config: NetworkNodeConfig,
  ip: string,
  mask: string,
  cidr: string,
  desc?: string,
): NetworkNodeConfig => assignIfaceAt(config, 0, ip, mask, cidr, desc)
