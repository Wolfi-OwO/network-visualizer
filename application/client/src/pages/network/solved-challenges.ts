// Which tickets were closed, remembered in this browser only.
const KEY = 'netviz.challenges.solved'

export function solvedChallenges(): Set<string> {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : [])
  } catch {
    return new Set()
  }
}

export function markSolved(key: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...solvedChallenges().add(key)]))
  } catch {
    /* storage blocked: the tick is only a convenience */
  }
}
