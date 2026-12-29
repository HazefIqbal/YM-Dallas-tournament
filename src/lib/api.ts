import { generateBracket, generateGroups, MIN_TEAMS, type BracketMatch, type MatchStatus, type Slot } from '@/engine'
import { supabase } from './supabase'
import type {
  AffectedMatch, AuditEntry, EventInfo, Listing, Match, Person, Role, Team, Tournament, TournamentData, TournamentSettings,
} from './types'

export class ApiError extends Error {
  code: string
  constructor(message: string, code: string) {
    super(message)
    this.code = code
  }
}
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')

const TIMEOUT_MS = 12_000

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error, status } = await supabase().rpc(name, args).abortSignal(AbortSignal.timeout(TIMEOUT_MS))
  if (!error) return data as T
  if (!status) throw new ApiError('No connection. Check your internet and try again.', 'NETWORK')
  if (status === 401) throw new ApiError('Your session expired. Sign in again.', 'SESSION')
  // P0001 and 42501 are raised by our own functions with messages written for people.
  const friendly = error.code === 'P0001' || error.hint === 'FORBIDDEN'
  throw new ApiError(friendly ? error.message : 'That could not be saved. Check the values and try again.', error.hint || error.code || 'UNKNOWN')
}

type MatchRow = Record<string, unknown>
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
const toMatch = (row: MatchRow) =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v])) as unknown as Match

export const listPublic = () => rpc<Listing>('list_public')
export const listAdmin = () => rpc<Listing>('list_admin')
export const getMyRole = () => rpc<Role | null>('get_my_role')
export const listAudit = (id: string) => rpc<AuditEntry[]>('list_audit', { p_tournament_id: id })
export const listPeople = () => rpc<Person[]>('list_people')

export async function getTournament(ref: string): Promise<TournamentData | null> {
  const data = await rpc<(Omit<TournamentData, 'matches'> & { matches: MatchRow[] }) | null>('get_tournament', { p_ref: ref })
  return data && { ...data, matches: data.matches.map(toMatch) }
}

/** The featured event with full data for each of its published tournaments. */
export async function getFeatured() {
  const listing = await listPublic()
  const event = listing.events.find((e) => e.featured) ?? listing.events[0] ?? null
  const current = listing.tournaments.filter((t) => t.event_id === event?.id && !t.archived)
  const loaded = await Promise.all(current.map((t) => getTournament(t.slug)))
  return { listing, event, tournaments: loaded.filter((t): t is TournamentData => t !== null) }
}

export const saveEvent = (id: string | null, p: Omit<EventInfo, 'id'>) => rpc<string>('save_event', { p_id: id, p })
export const deleteEvent = (id: string) => rpc<void>('delete_event', { p_id: id })
export const saveTournament = (current: Tournament | null, p: TournamentSettings & { is_demo?: boolean }) =>
  rpc<string>('save_tournament', { p_id: current?.id ?? null, p_setup_version: current?.setup_version ?? null, p })
export const setFlags = (id: string, flags: { published?: boolean; archived?: boolean }) =>
  rpc<void>('set_tournament_flags', { p_id: id, p_published: flags.published ?? null, p_archived: flags.archived ?? null })
export const deleteTournament = (id: string) => rpc<void>('delete_tournament', { p_id: id })
export const setAdminRole = (email: string, role: Role | null) => rpc<void>('set_admin_role', { p_email: email, p_role: role })

export type TeamDraft = Omit<Team, 'id' | 'seed' | 'group_label'> & { id: string | null }
export const saveTeams = (t: Tournament, teams: TeamDraft[]) =>
  rpc<void>('save_teams', { p_tournament_id: t.id, p_setup_version: t.setup_version, p_teams: teams })
export const saveBracket = (t: Tournament, matches: BracketMatch[]) =>
  rpc<void>('save_bracket', { p_tournament_id: t.id, p_setup_version: t.setup_version, p_matches: matches })
export const clearBracket = (t: Tournament) =>
  rpc<void>('clear_bracket', { p_tournament_id: t.id, p_setup_version: t.setup_version })
/** Keep finished games and replace everything else with this new bracket. */
export const redrawBracket = (t: Tournament, completed: number, matches: BracketMatch[]) =>
  rpc<void>('redraw_bracket', { p_tournament_id: t.id, p_setup_version: t.setup_version, p_completed: completed, p_matches: matches })
export const changeMatchTeam = (m: Match, slot: Slot, teamId: string) =>
  rpc<void>('change_match_team', { p_match_id: m.id, p_version: m.version, p_slot: slot, p_team_id: teamId })
export const addGroupGame = (t: Tournament, a: string, b: string) =>
  rpc<void>('add_group_game', { p_tournament_id: t.id, p_team_a: a, p_team_b: b })
export const removeGroupGame = (m: Match) => rpc<void>('remove_group_game', { p_match_id: m.id, p_version: m.version })
export const saveSchedule = (id: string, items: { id: string; scheduled_at: string | null; location: string }[]) =>
  rpc<void>('save_schedule', { p_tournament_id: id, p_items: items })

export interface ScoreUpdate {
  matchId: string
  version: number
  status: Exclude<MatchStatus, 'skipped'>
  scoreA: number | null
  scoreB: number | null
  tiebreakA?: number | null
  tiebreakB?: number | null
  winnerSlot?: Slot | null
  confirm?: boolean
}
export type ScoreResult = { ok: true; match: Match } | { ok: false; affected: AffectedMatch[] }

export async function scoreMatch(u: ScoreUpdate): Promise<ScoreResult> {
  const r = await rpc<{ ok: true; match: MatchRow } | { ok: false; affected: AffectedMatch[] }>('score_match', {
    p_match_id: u.matchId, p_version: u.version, p_status: u.status, p_score_a: u.scoreA, p_score_b: u.scoreB,
    p_tiebreak_a: u.tiebreakA ?? null, p_tiebreak_b: u.tiebreakB ?? null,
    p_winner_slot: u.winnerSlot ?? null, p_confirm: u.confirm ?? false,
  })
  return r.ok ? { ok: true, match: toMatch(r.match) } : r
}

export const minTeams = (t: Tournament) => (t.format === 'groups' ? t.group_count * 2 : MIN_TEAMS[t.format])
/** Build the bracket or group stage for a tournament's saved teams and settings. */
export function buildBracket({ tournament: t, teams }: Pick<TournamentData, 'tournament' | 'teams'>) {
  const ids = teams.map((x) => x.id)
  return t.format === 'groups'
    ? generateGroups(ids, { groups: t.group_count, gamesPerTeam: t.group_games })
    : generateBracket(ids, { format: t.format, thirdPlace: t.third_place, bracketReset: t.bracket_reset })
}

/** Give an unsaved bracket the same shape as stored matches so it can be previewed. */
export const asPreview = (matches: BracketMatch[]): Match[] =>
  matches.map((m) => ({
    ...m, id: m.key, scoreA: null, scoreB: null, tiebreakA: null, tiebreakB: null, status: 'scheduled',
    winnerId: null, scheduledAt: null, location: '', version: 0,
  }))

/** Delete and recreate the demonstration tournament. It starts unpublished. */
export async function resetDemo(listing: Listing): Promise<string> {
  for (const t of listing.tournaments) if (t.is_demo) await deleteTournament(t.id)
  const eventId = listing.events[0]?.id ?? (await saveEvent(null, { name: 'Demo event', tagline: '', event_date: null, location: '', featured: false }))
  const id = await saveTournament(null, {
    event_id: eventId, slug: 'demo', name: 'Demo tournament', sport: 'basketball', starts_at: null, location: '',
    courts: ['Half court A', 'Half court B'], match_minutes: 20, rest_minutes: 5,
    format: 'double', third_place: false, bracket_reset: true, is_demo: true,
    group_count: 2, group_games: 3, playoff_teams: 4,
  })
  const names = ['Falcons', 'Lions', 'Wolves', 'Comets', 'Knights', 'Hawks', 'Titans']
  const created = await getTournament(id)
  await saveTeams(created!.tournament, names.map((name) => ({ id: null, name, color: null, logo: null })))
  const withTeams = await getTournament(id)
  await saveBracket(withTeams!.tournament, buildBracket(withTeams!))
  return id
}
