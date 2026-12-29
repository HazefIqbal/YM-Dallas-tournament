import type { BracketKind, BracketMatch, BracketOptions, Slot } from './types.ts'

export const MIN_TEAMS = { single: 2, double: 3 } as const
export const MAX_TEAMS = 64

type Source =
  | { type: 'team'; id: string }
  | { type: 'winner'; of: string }
  | { type: 'loser'; of: string }
  | { type: 'bye' }

interface Draft {
  key: string
  bracket: BracketKind
  round: number
  position: number
  a: Source
  b: Source
}

/** Standard seeding: 1 meets 2 only in the final, and byes go to the top seeds. */
export function seedOrder(size: number): number[] {
  let order = [1]
  while (order.length < size) {
    const sum = order.length * 2 + 1
    order = order.flatMap((seed) => [seed, sum - seed])
  }
  return order
}

/** Vary where losers drop in so early opponents are kept apart for as long as possible. */
function dropOrder(count: number, drop: number): number[] {
  const natural = Array.from({ length: count }, (_, i) => i + 1)
  const half = count / 2
  switch (drop % 4) {
    case 1:
      return natural.reverse()
    case 2:
      return count < 2 ? natural : [...natural.slice(half), ...natural.slice(0, half)]
    case 3:
      return count < 2
        ? natural
        : [...natural.slice(0, half).reverse(), ...natural.slice(half).reverse()]
    default:
      return natural
  }
}

function draftBracket(teamIds: string[], options: BracketOptions): Draft[] {
  const size = 2 ** Math.ceil(Math.log2(teamIds.length))
  const rounds = Math.log2(size)
  const double = options.format === 'double'
  const drafts: Draft[] = []
  const win = (of: string): Source => ({ type: 'winner', of })
  const lose = (of: string): Source => ({ type: 'loser', of })
  const team = (seed: number): Source => {
    const id = teamIds[seed - 1]
    return id === undefined ? { type: 'bye' } : { type: 'team', id }
  }

  const order = seedOrder(size)
  for (let r = 1; r <= rounds; r++) {
    const isFinal = !double && r === rounds
    for (let p = 1; p <= size / 2 ** r; p++) {
      drafts.push({
        key: isFinal ? 'F1' : `W${r}-${p}`,
        bracket: isFinal ? 'F' : 'W',
        round: r,
        position: p,
        a: r === 1 ? team(order[p * 2 - 2]!) : win(`W${r - 1}-${p * 2 - 1}`),
        b: r === 1 ? team(order[p * 2 - 1]!) : win(`W${r - 1}-${p * 2}`),
      })
    }
  }

  if (!double) {
    if (options.thirdPlace && rounds >= 2) {
      const semi = rounds - 1
      drafts.push({
        key: 'T1', bracket: 'T', round: rounds, position: 1,
        a: lose(`W${semi}-1`), b: lose(`W${semi}-2`),
      })
    }
    return drafts
  }

  // Losers' bracket: odd rounds pair up survivors, even rounds bring in losers from above.
  const losersRounds = 2 * (rounds - 1)
  for (let r = 1; r <= losersRounds; r++) {
    const count = size / 2 ** (Math.floor((r + 1) / 2) + 1)
    const drops = dropOrder(count, r / 2)
    for (let p = 1; p <= count; p++) {
      const survivors = (n: number) => (r === 1 ? lose(`W1-${n}`) : win(`L${r - 1}-${n}`))
      drafts.push({
        key: `L${r}-${p}`, bracket: 'L', round: r, position: p,
        a: r % 2 === 1 ? survivors(p * 2 - 1) : lose(`W${r / 2 + 1}-${drops[p - 1]}`),
        b: r % 2 === 1 ? survivors(p * 2) : win(`L${r - 1}-${p}`),
      })
    }
  }
  drafts.push({
    key: 'F1', bracket: 'F', round: 1, position: 1,
    a: win(`W${rounds}-1`), b: win(`L${losersRounds}-1`),
  })
  return drafts
}

/**
 * Remove every match that contains a bye. The lone team moves straight to the next
 * match, so byes are never stored, displayed or scored.
 */
function collapseByes(drafts: Draft[]): Draft[] {
  const passThrough = new Map<string, Source>()
  const resolve = (s: Source): Source => {
    if (s.type === 'winner') return passThrough.get(s.of) ?? s
    if (s.type === 'loser') return passThrough.has(s.of) ? { type: 'bye' } : s
    return s
  }
  const real: Draft[] = []
  for (const d of drafts) {
    const a = resolve(d.a)
    const b = resolve(d.b)
    if (a.type === 'bye') passThrough.set(d.key, b)
    else if (b.type === 'bye') passThrough.set(d.key, a)
    else real.push({ ...d, a, b })
  }
  return real
}

/** Close gaps left by rounds that consisted entirely of byes. */
function compactRounds(drafts: Draft[]): void {
  for (const kind of ['W', 'L'] as const) {
    const rounds = [...new Set(drafts.filter((d) => d.bracket === kind).map((d) => d.round))].sort((x, y) => x - y)
    for (const d of drafts) if (d.bracket === kind) d.round = rounds.indexOf(d.round) + 1
  }
}

function playOrder(drafts: Draft[]): Map<string, number> {
  const byKey = new Map(drafts.map((d) => [d.key, d]))
  const levels = new Map<string, number>()
  const level = (key: string): number => {
    const known = levels.get(key)
    if (known !== undefined) return known
    const d = byKey.get(key)!
    const value = 1 + Math.max(0, ...[d.a, d.b].map((s) => ('of' in s ? level(s.of) : 0)))
    levels.set(key, value)
    return value
  }
  const rank: Record<BracketKind, number> = { G: 0, P: 0, W: 0, L: 1, T: 2, F: 3 }
  const sorted = [...drafts].sort(
    (x, y) =>
      level(x.key) - level(y.key) || rank[x.bracket] - rank[y.bracket] ||
      x.round - y.round || x.position - y.position,
  )
  return new Map(sorted.map((d, i) => [d.key, i + 1]))
}

/** Build a bracket from team ids listed in seed order (first = top seed). */
export function generateBracket(teamIds: string[], options: BracketOptions): BracketMatch[] {
  const min = MIN_TEAMS[options.format]
  if (teamIds.length < min) throw new Error(`A ${options.format}-elimination bracket needs at least ${min} teams.`)
  if (teamIds.length > MAX_TEAMS) throw new Error(`Brackets support up to ${MAX_TEAMS} teams.`)
  if (new Set(teamIds).size !== teamIds.length) throw new Error('Each team can only be entered once.')

  const drafts = collapseByes(draftBracket(teamIds, options))
  compactRounds(drafts)
  const numbers = playOrder(drafts)

  const matches = new Map<string, BracketMatch>(
    drafts.map((d) => [
      d.key,
      {
        key: d.key, bracket: d.bracket, round: d.round, position: d.position,
        number: numbers.get(d.key)!,
        teamA: d.a.type === 'team' ? d.a.id : null,
        teamB: d.b.type === 'team' ? d.b.id : null,
        nextWinKey: null, nextWinSlot: null, nextLoseKey: null, nextLoseSlot: null,
      },
    ]),
  )
  for (const d of drafts) {
    for (const slot of ['a', 'b'] as Slot[]) {
      const source = d[slot]
      if (source.type === 'winner') Object.assign(matches.get(source.of)!, { nextWinKey: d.key, nextWinSlot: slot })
      if (source.type === 'loser') Object.assign(matches.get(source.of)!, { nextLoseKey: d.key, nextLoseSlot: slot })
    }
  }
  if (options.format === 'double' && options.bracketReset) {
    matches.set('F2', {
      key: 'F2', bracket: 'F', round: 2, position: 1, number: matches.size + 1,
      teamA: null, teamB: null,
      nextWinKey: null, nextWinSlot: null, nextLoseKey: null, nextLoseSlot: null,
    })
  }
  return [...matches.values()].sort((x, y) => x.number - y.number)
}

export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}
