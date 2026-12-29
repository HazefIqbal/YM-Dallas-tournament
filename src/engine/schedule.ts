import type { BracketMatch, BracketNode } from './types.ts'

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
type Schedulable = BracketNode & Partial<Pick<BracketMatch, 'teamA' | 'teamB'>>

/**
 * Give each match the first free court once its teams can be ready. Group games fill gaps with
 * whichever game can start soonest; bracket games follow in play order after the group stage.
 */
export function autoSchedule(matches: Schedulable[], o: ScheduleOptions): ScheduledSlot[] {
  if (!o.courts.length) throw new Error('Add at least one court or field.')
  if (o.matchMinutes <= 0 || o.restMinutes < 0) throw new Error('Game length must be positive.')
  const minute = 60_000
  const free = o.courts.map(() => o.start)
  const ends = new Map<string, number>()
  const rested = new Map<string, number>()
  let groupsDone = o.start

  const plan = (m: Schedulable) => {
    const feeders = matches.filter(
      (f) => f.nextWinKey === m.key || f.nextLoseKey === m.key || (m.key === 'F2' && f.key === 'F1'),
    )
    const ready = Math.max(
      o.start, m.bracket === 'G' ? 0 : groupsDone,
      ...feeders.map((f) => ends.get(f.key)! + o.restMinutes * minute),
      ...[m.teamA, m.teamB].map((id) => rested.get(id ?? '') ?? 0),
    )
    let court = 0
    for (let i = 1; i < free.length; i++) {
      if (Math.max(free[i]!, ready) < Math.max(free[court]!, ready)) court = i
    }
    return { m, court, at: Math.max(free[court]!, ready) }
  }
  const place = ({ m, court, at }: ReturnType<typeof plan>): ScheduledSlot => {
    const end = at + o.matchMinutes * minute
    free[court] = end
    ends.set(m.key, end)
    for (const id of [m.teamA, m.teamB]) if (id) rested.set(id, end + o.restMinutes * minute)
    if (m.bracket === 'G') groupsDone = Math.max(groupsDone, end + o.restMinutes * minute)
    return { key: m.key, at, location: o.courts[court]! }
  }

  const ordered = [...matches].sort((a, b) => a.number - b.number)
  const waiting = ordered.filter((m) => m.bracket === 'G')
  const out: ScheduledSlot[] = []
  while (waiting.length) {
    const next = waiting.map(plan).reduce((best, p) => (p.at < best.at ? p : best))
    waiting.splice(waiting.indexOf(next.m), 1)
    out.push(place(next))
  }
  for (const m of ordered) if (m.bracket !== 'G') out.push(place(plan(m)))
  return out
}

/** Minutes from the first game to the last whistle, if everything runs on time. */
export function totalMinutes(matches: Schedulable[], o: Omit<ScheduleOptions, 'start'>): number {
  const slots = autoSchedule(matches, { ...o, start: 0 })
  return slots.length ? Math.max(...slots.map((s) => s.at)) / 60_000 + o.matchMinutes : 0
}
