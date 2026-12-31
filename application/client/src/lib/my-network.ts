import type { NetworkEdge, NetworkNode } from '../../../src/types/network.ts'

const HANDOFF = 'netviz.open'

/** One line per system, nothing to install first. The scripts are in public/. */
export const SYSTEMS = [
  { name: 'Windows', open: 'Open the Start menu, type PowerShell and press Enter.', command: 'irm https://netviz.woofi-developments.at/scan.ps1 | iex', script: '/scan.ps1' },
  { name: 'macOS', open: 'Open Terminal from Applications, Utilities.', command: 'curl -fsSL https://netviz.woofi-developments.at/scan.sh | sh', script: '/scan.sh' },
  { name: 'Linux', open: 'Open a terminal.', command: 'curl -fsSL https://netviz.woofi-developments.at/scan.sh | sh', script: '/scan.sh' },
]

export interface Drawing {
  nodes: NetworkNode[]
  edges: NetworkEdge[]
}

export function handOff(network: Drawing): void {
  sessionStorage.setItem(HANDOFF, JSON.stringify(network))
}

export function readHandoff(): Drawing | null {
  try {
    const raw = sessionStorage.getItem(HANDOFF)
    sessionStorage.removeItem(HANDOFF)
    return raw ? (JSON.parse(raw) as Drawing) : null
  } catch {
    return null
  }
}
