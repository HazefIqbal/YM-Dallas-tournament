import type { BracketKind, Format, MatchStatus, Slot } from '@/engine'

export type Sport = 'soccer' | 'basketball' | 'volleyball' | 'football' | 'other'
export type TournamentStatus = 'upcoming' | 'in_progress' | 'completed'
export type Role = 'owner' | 'scorekeeper'

export interface EventInfo {
  id: string
  name: string
  tagline: string
  event_date: string | null
  location: string
  featured: boolean
}
export interface TournamentSettings {
  event_id: string
  slug: string
  name: string
  sport: Sport
  starts_at: string | null
  location: string
  courts: string[]
  match_minutes: number
  rest_minutes: number
  format: Format
  third_place: boolean
  bracket_reset: boolean
  group_count: number
  /** The most group games each team plays. */
  group_games: number
  /** How many teams are planned to reach the playoffs. */
  playoff_teams: number
}
export interface Tournament extends TournamentSettings {
  id: string
  published: boolean
  archived: boolean
  is_demo: boolean
  status: TournamentStatus
  champion_id: string | null
  setup_version: number
  updated_at: string
  event_name: string
  champion: Pick<Team, 'name' | 'color' | 'logo'> | null
  team_count: number
  match_count: number
  completed_count: number
  live_count: number
}
export interface Team {
  id: string
  name: string
  seed: number
  color: string | null
  logo: string | null
  group_label?: string | null
}
export interface Match {
  id: string
  key: string
  bracket: BracketKind
  round: number
  position: number
  number: number
  teamA: string | null
  teamB: string | null
  scoreA: number | null
  scoreB: number | null
  tiebreakA: number | null
  tiebreakB: number | null
  status: MatchStatus
  winnerId: string | null
  nextWinKey: string | null
  nextWinSlot: Slot | null
  nextLoseKey: string | null
  nextLoseSlot: Slot | null
  scheduledAt: string | null
  location: string
  version: number
}
export interface TournamentData {
  tournament: Tournament
  event: EventInfo | null
  teams: Team[]
  matches: Match[]
}
export interface Listing {
  events: EventInfo[]
  tournaments: Tournament[]
}
export interface MatchSnapshot {
  status: MatchStatus
  score_a: number | null
  score_b: number | null
  tiebreak_a: number | null
  tiebreak_b: number | null
  team_a: string | null
  team_b: string | null
  winner: string | null
}
export interface AuditEntry {
  id: number
  match_number: number | null
  action: string
  before: MatchSnapshot | null
  after: MatchSnapshot | { note: string } | null
  actor_email: string
  created_at: string
}
export type AffectedMatch = MatchSnapshot & { number: number }
export interface Person { id: string; email: string; role: Role }
