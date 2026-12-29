import { roundName, slotSource } from '@/engine'
import { dayAndTime, matchStatusName, teamsById } from './format'
import type { TournamentData } from './types'

/** Quote for CSV, and stop spreadsheet apps from running a team name as a formula. */
export function csvCell(value: string | number | null): string {
  if (typeof value === 'number') return String(value)
  const text = /^[=+\-@\t\r]/.test(value ?? '') ? `'${value}` : (value ?? '')
  return `"${text.replaceAll('"', '""')}"`
}

export function matchesCsv({ matches, teams }: TournamentData): string {
  const names = teamsById(teams)
  const rows = matches.filter((m) => m.status !== 'skipped').map((m) => [
    m.number, roundName(m, matches), m.scheduledAt ? dayAndTime(m.scheduledAt) : '', m.location,
    m.teamA ? names.get(m.teamA)!.name : slotSource(m, 'a', matches), m.scoreA,
    m.teamB ? names.get(m.teamB)!.name : slotSource(m, 'b', matches), m.scoreB,
    m.tiebreakA !== null ? `${m.tiebreakA}-${m.tiebreakB}` : '',
    matchStatusName[m.status], m.winnerId ? names.get(m.winnerId)!.name : m.status === 'completed' ? 'Draw' : '',
  ])
  const header = ['Match', 'Round', 'Time', 'Location', 'Team A', 'Score A', 'Team B', 'Score B', 'Tiebreaker', 'Status', 'Winner']
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')
}

export function downloadCsv(data: TournamentData) {
  const url = URL.createObjectURL(new Blob(['\ufeff', matchesCsv(data)], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: `${data.tournament.slug}-matches.csv` })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
