// The little IPv6 arithmetic the simulator needs (RFC 4291 text form, EUI-64, solicited-node multicast).

/** Parses an address to 16 bytes; null when it is not one. Embedded IPv4 notation is not supported. */
export function parseIpv6(text: string): number[] | null {
  const s = text.trim().toLowerCase().split('%')[0];
  if (!s.includes(':') || s.split('::').length > 2) return null;
  const [head, tail] = s.split('::');
  const groups = (part: string) => (part ? part.split(':') : []);
  const a = groups(head);
  const b = tail === undefined ? [] : groups(tail);
  const missing = 8 - a.length - b.length;
  if (tail === undefined ? a.length !== 8 : missing < 1) return null;
  const all = [...a, ...Array<string>(tail === undefined ? 0 : missing).fill('0'), ...b];
  if (all.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return all.flatMap((g) => {
    const n = parseInt(g, 16);
    return [n >> 8, n & 0xff];
  });
}

/** Canonical text form (RFC 5952): lower case, the longest run of zero groups collapsed. */
export function formatIpv6(bytes: number[]): string {
  const g = Array.from({ length: 8 }, (_, i) => (bytes[2 * i] << 8) | bytes[2 * i + 1]);
  let best = -1;
  let bestLen = 1;
  for (let i = 0; i < 8; ) {
    let j = i;
    while (j < 8 && g[j] === 0) j++;
    if (j - i > bestLen) {
      best = i;
      bestLen = j - i;
    }
    i = Math.max(j, i + 1);
  }
  const hex = (part: number[]) => part.map((x) => x.toString(16)).join(':');
  return best < 0 ? hex(g) : `${hex(g.slice(0, best))}::${hex(g.slice(best + bestLen))}`;
}

export interface Ipv6Net {
  bytes: number[];
  prefix: number;
}

export function parseIpv6Cidr(text: string | undefined): Ipv6Net | null {
  if (!text) return null;
  const [ip, len] = text.split('/');
  const bytes = parseIpv6(ip);
  const prefix = len === undefined ? 64 : Number(len);
  return bytes && Number.isInteger(prefix) && prefix >= 0 && prefix <= 128 ? { bytes, prefix } : null;
}

export function inPrefix(address: number[], net: Ipv6Net): boolean {
  for (let bit = 0; bit < net.prefix; bit++) {
    const mask = 0x80 >> (bit % 8);
    if ((address[bit >> 3] & mask) !== (net.bytes[bit >> 3] & mask)) return false;
  }
  return true;
}

export const macToBytes6 = (mac: string): number[] => mac.split(/[:-]/).map((h) => parseInt(h, 16) || 0);

/** Modified EUI-64 interface identifier: ff:fe in the middle, the universal/local bit flipped. */
function eui64(mac: string): number[] {
  const m = macToBytes6(mac);
  return [m[0] ^ 0x02, m[1], m[2], 0xff, 0xfe, m[3], m[4], m[5]];
}

export function linkLocal(mac: string): string {
  return formatIpv6([0xfe, 0x80, 0, 0, 0, 0, 0, 0, ...eui64(mac)]);
}

/** The address a host forms from an advertised /64 prefix (SLAAC, RFC 4862). */
export function slaac(net: Ipv6Net, mac: string): string {
  return formatIpv6([...net.bytes.slice(0, 8), ...eui64(mac)]);
}

/** ff02::1:ffXX:XXXX, the group a neighbor solicitation is sent to. */
export function solicitedNode(address: number[]): number[] {
  return [0xff, 0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0xff, ...address.slice(13)];
}

/** IPv6 multicast maps onto Ethernet as 33:33 plus the last four bytes. */
export function multicastMac(address: number[]): string {
  return ['33', '33', ...address.slice(12).map((b) => b.toString(16).padStart(2, '0'))].join(':');
}
