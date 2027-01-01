import type { NodeType } from '../../types/index.ts'

// Apart from power-model.ts because the home page needs only this, and importing it from there put the whole power
// simulation into the first download.
export const POWER_TYPES: readonly NodeType[] = [
  'power_grid',
  'generator',
  'solar',
  'transformer',
  'breaker',
  'pdu',
  'ups',
]

export function isPowerType(type: string): boolean {
  return (POWER_TYPES as readonly string[]).includes(type)
}
