import { AtSign, Building2, GlobeLock, Hash, Layers, MailQuestion, ShieldHalf, Unplug, UserRound, Waypoints, type LucideIcon } from 'lucide-react'
import type { ChallengeInfo } from '../../lib/api/simulate.ts'

// One picture per symptom, not per fault: the icon must not give the answer away.
export const SYMPTOM: Record<string, LucideIcon> = {
  mask: UserRound,
  gateway: Unplug,
  duplicate: MailQuestion,
  firewall: GlobeLock,
  route: Building2,
  ipv6: Hash,
}

// The larger tickets share one picture per part of the company.
export const AREA: Record<NonNullable<ChallengeInfo['area']>, LucideIcon> = {
  sites: Waypoints,
  edge: ShieldHalf,
  services: AtSign,
  floors: Layers,
}

/** Easiest first; the order the board lists them in. */
export const LEVEL = { Easy: 'var(--green)', Medium: 'var(--yellow)', Hard: 'var(--red)', Expert: 'var(--purple)' } as const
export const LEVELS = Object.keys(LEVEL) as ChallengeInfo['level'][]
