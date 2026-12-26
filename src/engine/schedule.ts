import type { BracketNode } from './types.ts'

export interface ScheduleOptions {
  /** Start time in ms since epoch. */
  start: number
  matchMinutes: number
  /** Minimum rest for a team between its games. */
  restMinutes: number
  /** One entry per game that can run at the same time. */
  courts: string[]
}
export interface ScheduledSlot { key: string; at: number; location: string }

/** Assign matches in play order to the first free court once both teams can be ready. */
export function autoSchedule(matches: BracketNode[], o: ScheduleOptions): ScheduledSlot[] {
  if (!o.courts.length) throw new Error('Add at least one court or field.')
  if (o.matchMinutes <= 0 || o.restMinutes < 0) throw new Error('Game length must be positive.')
  const minute = 60_000
  const free = o.courts.map(() => o.start)
  const ends = new Map<string, number>()
  return [...matches].sort((a, b) => a.number - b.number).map((m) => {
    const feeders = matches.filter(
      (f) => f.nextWinKey === m.key || f.nextLoseKey === m.key || (m.key === 'F2' && f.key === 'F1'),
    )
    const ready = Math.max(o.start, ...feeders.map((f) => ends.get(f.key)! + o.restMinutes * minute))
    let court = 0
    for (let i = 1; i < free.length; i++) {
      if (Math.max(free[i]!, ready) < Math.max(free[court]!, ready)) court = i
    }
    const at = Math.max(free[court]!, ready)
    free[court] = at + o.matchMinutes * minute
    ends.set(m.key, free[court]!)
    return { key: m.key, at, location: o.courts[court]! }
  })
}
