import { createContext, useContext } from 'react'
import type { PowerReport, PowerState } from './power-model.ts'

/** The power report of the topology, or null in the standard difficulty where power is not simulated. */
export const PowerContext = createContext<PowerReport | null>(null)

export function usePower(): PowerReport | null {
  return useContext(PowerContext)
}

export function formatWatts(w: number): string {
  if (w >= 1_000_000) return `${(w / 1_000_000).toFixed(1)} MW`
  if (w >= 10_000) return `${Math.round(w / 1000)} kW`
  if (w >= 1000) return `${(w / 1000).toFixed(1)} kW`
  return `${Math.round(w)} W`
}

export const POWER_STATE_LABEL: Record<PowerState, string> = {
  on: 'on',
  off: 'switched off',
  standby: 'standby',
  battery: 'on battery',
  tripped: 'tripped',
  overload: 'overload',
  no_feed: 'no power',
  wrong_voltage: 'wrong voltage',
}

export const POWER_STATE_COLOR: Record<PowerState, string> = {
  on: '#5ec27f',
  off: '#6b7280',
  standby: '#9ca3af',
  battery: '#e0b040',
  tripped: '#ef6b5f',
  overload: '#ef6b5f',
  no_feed: '#ef6b5f',
  wrong_voltage: '#ef6b5f',
}

export const VOLTAGE_COLOR = { hv: '#ff7b72', mv: '#f2b84b', lv: '#e8d36a' } as const
