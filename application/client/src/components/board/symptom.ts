import { Building2, GlobeLock, Hash, MailQuestion, Unplug, UserRound, type LucideIcon } from 'lucide-react'

// One picture per symptom, not per fault: the icon must not give the answer away.
export const SYMPTOM: Record<string, LucideIcon> = {
  mask: UserRound,
  gateway: Unplug,
  duplicate: MailQuestion,
  firewall: GlobeLock,
  route: Building2,
  ipv6: Hash,
}

export const LEVEL = { Easy: 'var(--green)', Medium: 'var(--yellow)', Hard: 'var(--red)' } as const
