import type { NetworkEdge, NetworkNode } from '../../../src/types/network.ts'

const HANDOFF = 'netviz.open'

const SITE = 'https://netviz.woofi-developments.at'

/**
 * One line per system, nothing to install first. The scripts are in public/. The code brings the result back to this
 * tab; another address than the public one (a preview, a self-hosted copy) is named in the line too.
 */
export function systems(code: string, origin: string) {
  const own = origin !== SITE
  const unix = `curl -fsSL ${origin}/scan.sh | NETVIZ_TAB=${code}${own ? ` NETVIZ_SITE=${origin}` : ''} sh`
  const windows = `$env:NETVIZ_TAB='${code}'; ${own ? `$env:NETVIZ_SITE='${origin}'; ` : ''}irm ${origin}/scan.ps1 | iex`
  return [
    { name: 'Windows', open: 'Open the Start menu, type PowerShell and press Enter.', command: windows, script: '/scan.ps1' },
    { name: 'macOS', open: 'Open Terminal from Applications, Utilities.', command: unix, script: '/scan.sh' },
    { name: 'Linux', open: 'Open a terminal.', command: unix, script: '/scan.sh' },
  ]
}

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
