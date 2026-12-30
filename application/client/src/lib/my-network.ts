import type { OwnNetwork } from './own-network.ts'

const KEY = 'netviz.mynetwork'
const HANDOFF = 'netviz.open'

/**
 * Each command first pings every address of a /24, so devices this computer never talked to show up too, and then
 * prints what the parser reads. A bigger home network is rare enough not to complicate the line for.
 */
export const SYSTEMS = [
  {
    name: 'Windows',
    open: 'Open the Start menu, type PowerShell and press Enter.',
    command:
      "$p=(Get-NetIPConfiguration | ?{$_.IPv4DefaultGateway} | select -First 1).IPv4Address.IPAddress -replace '\\d+$'; 1..254 | %{ (New-Object Net.NetworkInformation.Ping).SendPingAsync(\"$p$_\",500) } | Out-Null; sleep 3; ipconfig; arp -a",
  },
  {
    name: 'macOS',
    open: 'Open Terminal from Applications, Utilities.',
    command:
      "p=$(route -n get default | awk '/gateway/{print $2}' | sed 's/[0-9]*$//'); (for i in $(seq 254); do ping -c1 -t1 $p$i >/dev/null 2>&1 & done; wait); ifconfig; netstat -rn -f inet; arp -a",
  },
  {
    name: 'Linux',
    open: 'Open a terminal.',
    command:
      "p=$(ip route | awk '/^default/{print $3; exit}' | sed 's/[0-9]*$//'); (for i in $(seq 254); do ping -c1 -W1 $p$i >/dev/null 2>&1 & done; wait); ip addr; ip route; ip neigh",
  },
]

export function loadMyNetwork(): OwnNetwork | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as OwnNetwork | null
    return saved?.nodes?.length ? saved : null
  } catch {
    return null
  }
}

export function saveMyNetwork(network: OwnNetwork | null): void {
  try {
    if (network) localStorage.setItem(KEY, JSON.stringify(network))
    else localStorage.removeItem(KEY)
  } catch {
    /* storage blocked: the drawing lasts until the page is closed */
  }
}

/** Keeps the names, types and places you gave devices when you paste a newer output. */
export function keepEdits(next: OwnNetwork, old: OwnNetwork | null): OwnNetwork {
  const address = (n: OwnNetwork['nodes'][number]) => n.config.interfaces?.[0]?.ipAddress
  const before = new Map(old?.nodes.filter(address).map((n) => [address(n), n]))
  return {
    ...next,
    nodes: next.nodes.map((n) => {
      const known = before.get(address(n))
      return known ? { ...n, label: known.label, type: known.type, position: known.position } : n
    }),
  }
}

export function handOff(network: OwnNetwork): void {
  sessionStorage.setItem(HANDOFF, JSON.stringify(network))
}

export function readHandoff(): OwnNetwork | null {
  try {
    const raw = sessionStorage.getItem(HANDOFF)
    sessionStorage.removeItem(HANDOFF)
    return raw ? (JSON.parse(raw) as OwnNetwork) : null
  } catch {
    return null
  }
}
