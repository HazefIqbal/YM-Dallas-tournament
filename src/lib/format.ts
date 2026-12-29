import { brand } from '@/theme/brand'
import type { Match, Sport, Team, TournamentStatus } from './types'

const tz = brand.timeZone
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...o })
const timeFmt = fmt({ hour: 'numeric', minute: '2-digit' })
const dayFmt = fmt({ weekday: 'short', month: 'short', day: 'numeric' })
const longFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

export const time = (iso: string) => timeFmt.format(new Date(iso))
export const day = (iso: string) => dayFmt.format(new Date(iso))
export const dayAndTime = (iso: string) => `${day(iso)}, ${time(iso)}`
/** Format a plain calendar date such as "2026-12-31". */
export const calendarDate = (date: string) => longFmt.format(new Date(`${date}T00:00:00Z`))

function zonedParts(ms: number) {
  const parts = Object.fromEntries(
    fmt({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(ms).map((p) => [p.type, p.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}
/** ISO timestamp to the value of a datetime-local input, in the venue's time zone. */
export const toInput = (iso: string | null) => (iso ? zonedParts(Date.parse(iso)) : '')
/** The reverse of `toInput`. */
export function fromInput(value: string): string | null {
  if (!value) return null
  const wanted = Date.parse(`${value}:00Z`)
  let ms = wanted
  for (let i = 0; i < 2; i++) ms += wanted - Date.parse(`${zonedParts(ms)}:00Z`)
  return new Date(ms).toISOString()
}

export function ago(ms: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 10) return 'just now'
  if (s < 60) return `${s} seconds ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} hour${h === 1 ? '' : 's'} ago` : dayAndTime(new Date(ms).toISOString())
}

export const sportName: Record<Sport, string> = {
  soccer: 'Soccer', basketball: 'Basketball', volleyball: 'Volleyball', football: 'Football', other: 'Other',
}
export const statusName: Record<TournamentStatus, string> = {
  upcoming: 'Upcoming', in_progress: 'In progress', completed: 'Completed',
}
export const matchStatusName = { scheduled: 'Scheduled', in_progress: 'In progress', completed: 'Completed', skipped: 'Not needed' } as const

export const teamsById = (teams: Team[]) => new Map(teams.map((t) => [t.id, t]))

/** Live games first, then upcoming by scheduled time, then play order. */
export const byUrgency = (a: Match, b: Match) =>
  Number(b.status === 'in_progress') - Number(a.status === 'in_progress') ||
  (a.scheduledAt ? Date.parse(a.scheduledAt) : Infinity) - (b.scheduledAt ? Date.parse(b.scheduledAt) : Infinity) || a.number - b.number

export function duration(minutes: number) {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return [h && `${h} hr`, (m || !h) && `${m} min`].filter(Boolean).join(' ')
}

export const tournamentUrl = (slug: string) => `${location.origin}${location.pathname}#/t/${slug}`
