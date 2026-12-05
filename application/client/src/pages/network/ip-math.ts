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

// Set the primary interface's IP / mask / cidr (creating eth0 if needed)
export function assignIface(
  config: NetworkNodeConfig,
  ip: string,
  mask: string,
  cidr: string,
  desc?: string,
): NetworkNodeConfig {
  const base: NetworkInterface[] =
    config.interfaces && config.interfaces.length
      ? [...config.interfaces]
      : [{ name: 'eth0', status: 'up', speed: '1 Gbps' }]
  base[0] = {
    ...base[0],
    ipAddress: ip,
    subnetMask: mask,
    cidr,
    ...(desc ? { description: desc } : {}),
  }
  return { ...config, interfaces: base }
}
