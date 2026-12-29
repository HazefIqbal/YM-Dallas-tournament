import { seedOrder } from './generate.ts'
import type { BracketKind, BracketMatch, MatchStatus } from './types.ts'

export const MAX_GROUPS = 16

export interface GroupOptions {
  groups: number
  /** How many group games each team plays, as far as the group size allows. */
  gamesPerTeam: number
}

export const isKnockout = (m: { bracket: BracketKind }) => m.bracket !== 'G' && m.bracket !== 'P'
/** "GB-3" is the third game of group B. */
export const groupOf = (m: { key: string }) => m.key.slice(1, m.key.indexOf('-'))

/** Deal teams out in a snake (A B C, C B A, ...) so the top seeds are spread evenly. */
export function splitGroups(teamIds: string[], groups: number): string[][] {
  const out: string[][] = Array.from({ length: groups }, () => [])
  teamIds.forEach((id, i) => {
    const row = Math.floor(i / groups)
    const col = i % groups
    out[row % 2 === 0 ? col : groups - 1 - col]!.push(id)
  })
  return out
}

/**
 * Pair up one group. Everyone plays `games` games. In an odd group with an odd number of games that is
 * impossible, so one team plays one fewer (or, when `games` is 1, one team plays twice).
 */
function pairings(ids: string[], games: number): [string, string][] {
  const n = ids.length
  const each = Math.min(games, n - 1)
  const pairs: [string, string][] = []
  if (n % 2 === 0) {
    // Round robin by the circle method: every round is a full set of games.
    for (let r = 0; r < each; r++) {
      const at = (i: number) => (i === 0 ? ids[0]! : ids[1 + ((i - 1 + r) % (n - 1))]!)
      for (let i = 0; i < n / 2; i++) pairs.push([at(i), at(n - 1 - i)])
    }
    return pairs
  }
  // Odd group: playing the teams d places away on both sides is two games each.
  const odd = each % 2
  for (let d = 1 + odd; d <= Math.floor(each / 2) + odd; d++) {
    for (let i = 0; i < n; i++) pairs.push([ids[i]!, ids[(i + d) % n]!])
  }
  if (odd) for (let i = 0; i + 1 < n; i += 2) pairs.push([ids[i]!, ids[i + 1]!])
  // With one game each, the odd team out would not play at all, so the last seed's opponent plays twice.
  if (each === 1) pairs.push([ids[n - 2]!, ids[n - 1]!])
  return pairs
}

/** Build the group games, ordered so that teams play evenly and rest between games. */
export function generateGroups(teamIds: string[], { groups, gamesPerTeam }: GroupOptions): BracketMatch[] {
  if (groups < 1 || groups > MAX_GROUPS) throw new Error(`Use 1 to ${MAX_GROUPS} groups.`)
  if (gamesPerTeam < 1) throw new Error('Each team needs at least one group game.')
  if (teamIds.length < groups * 2) throw new Error(`${groups} groups need at least ${groups * 2} teams.`)
  if (new Set(teamIds).size !== teamIds.length) throw new Error('Each team can only be entered once.')

  const waiting = splitGroups(teamIds, groups).flatMap((ids, g) =>
    pairings(ids, gamesPerTeam).map(([a, b]) => ({ label: String.fromCharCode(65 + g), a, b })))
  const played = new Map<string, number>()
  const last = new Map<string, number>()
  const inGroup = new Map<string, number>()
  const out: BracketMatch[] = []
  while (waiting.length) {
    const cost = (m: { a: string; b: string }) => [
      Math.max(played.get(m.a) ?? 0, played.get(m.b) ?? 0),
      Math.max(last.get(m.a) ?? -99, last.get(m.b) ?? -99),
      (played.get(m.a) ?? 0) + (played.get(m.b) ?? 0),
    ]
    let best = 0
    for (let i = 1; i < waiting.length; i++) {
      const x = cost(waiting[i]!)
      const y = cost(waiting[best]!)
      if ((x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!) < 0) best = i
    }
    const [m] = waiting.splice(best, 1)
    const { label, a, b } = m!
    const position = (inGroup.get(label) ?? 0) + 1
    inGroup.set(label, position)
    const round = Math.max(played.get(a) ?? 0, played.get(b) ?? 0) + 1
    for (const id of [a, b]) {
      played.set(id, (played.get(id) ?? 0) + 1)
      last.set(id, out.length)
    }
    out.push({
      key: `G${label}-${position}`, bracket: 'G', round, position, number: out.length + 1, teamA: a, teamB: b,
      nextWinKey: null, nextWinSlot: null, nextLoseKey: null, nextLoseSlot: null,
    })
  }
  return out
}

export interface GroupTeam { id: string; seed: number; group_label?: string | null }
export interface GroupResult {
  bracket: BracketKind
  status: MatchStatus
  teamA: string | null
  teamB: string | null
  scoreA: number | null
  scoreB: number | null
}
export interface StandingRow {
  teamId: string
  seed: number
  played: number
  won: number
  drawn: number
  lost: number
  scored: number
  conceded: number
  points: number
}
export interface GroupTable { label: string; rows: StandingRow[] }

const perGame = (r: StandingRow, value: number) => (r.played ? value / r.played : 0)
/**
 * Points, then score difference, then points scored, then seed. All are per game, which is the
 * same as totals when everyone has played equally and stays fair when the stage is cut short.
 */
export const compareRows = (x: StandingRow, y: StandingRow) =>
  perGame(y, y.points) - perGame(x, x.points) ||
  perGame(y, y.scored - y.conceded) - perGame(x, x.scored - x.conceded) ||
  perGame(y, y.scored) - perGame(x, x.scored) || x.seed - y.seed

/** Group tables from finished games: 3 points for a win, 1 for a draw. */
export function standings(teams: GroupTeam[], matches: GroupResult[]): GroupTable[] {
  const rows = new Map<string, StandingRow>()
  const tables = new Map<string, StandingRow[]>()
  for (const t of teams) {
    if (!t.group_label) continue
    const row = { teamId: t.id, seed: t.seed, played: 0, won: 0, drawn: 0, lost: 0, scored: 0, conceded: 0, points: 0 }
    rows.set(t.id, row)
    tables.set(t.group_label, [...(tables.get(t.group_label) ?? []), row])
  }
  const add = (id: string | null, own: number, other: number) => {
    const r = rows.get(id ?? '')
    if (!r) return
    r.played++
    r.scored += own
    r.conceded += other
    if (own > other) { r.won++; r.points += 3 } else if (own === other) { r.drawn++; r.points++ } else r.lost++
  }
  for (const m of matches) {
    if (m.bracket !== 'G' || m.status !== 'completed') continue
    add(m.teamA, m.scoreA!, m.scoreB!)
    add(m.teamB, m.scoreB!, m.scoreA!)
  }
  return [...tables].sort(([x], [y]) => (x < y ? -1 : 1)).map(([label, r]) => ({ label, rows: r.sort(compareRows) }))
}

/**
 * The best `count` teams in playoff seed order: group winners first, then runners-up, and so on.
 * Within a place, better records go first, adjusted to keep first-round games between groups.
 */
export function qualifiers(tables: GroupTable[], count: number): string[] {
  const depth = Math.max(0, ...tables.map((t) => t.rows.length))
  const picked = Array.from({ length: depth }, (_, place) =>
    tables.flatMap((t) => (t.rows[place] ? [{ row: t.rows[place]!, group: t.label, place }] : []))
      .sort((x, y) => compareRows(x.row, y.row))).flat().slice(0, count)
  if (picked.length < 2 || tables.length < 2) return picked.map((p) => p.row.teamId)
  const order = seedOrder(2 ** Math.ceil(Math.log2(picked.length)))
  const opponent = (i: number) => { const at = order.indexOf(i + 1); return order[at % 2 ? at - 1 : at + 1]! - 1 }
  const clash = (i: number) => picked[opponent(i)] !== undefined && picked[i]!.group === picked[opponent(i)]!.group
  const swap = (i: number, j: number) => { [picked[i], picked[j]] = [picked[j]!, picked[i]!] }
  for (let i = picked.length - 1; i > 0; i--) {
    if (!clash(i)) continue
    for (let j = picked.length - 1; j >= 0; j--) {
      if (j === i || picked[j]!.place !== picked[i]!.place) continue
      swap(i, j)
      if (!clash(i) && !clash(j)) break
      swap(i, j)
    }
  }
  return picked.map((p) => p.row.teamId)
}
