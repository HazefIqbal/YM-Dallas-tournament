import type { BracketMatch, Slot } from '../../src/engine/index.ts'

/** Play a bracket to the end in memory, checking that every match has two distinct teams. */
export function simulate(bracket: BracketMatch[], pick: (m: BracketMatch) => Slot) {
  const matches = structuredClone(bracket)
  const byKey = new Map(matches.map((m) => [m.key, m]))
  const losses = new Map<string, number>()
  const played: string[] = []
  let champion: string | null = null
  for (const m of matches) {
    if (m.key === 'F2' && champion) continue
    if (!m.teamA || !m.teamB) throw new Error(`${m.key} is missing a team`)
    if (m.teamA === m.teamB) throw new Error(`${m.key} has the same team twice`)
    const slot = pick(m)
    const [winner, loser] = slot === 'a' ? [m.teamA, m.teamB] : [m.teamB, m.teamA]
    played.push(m.key)
    losses.set(loser, (losses.get(loser) ?? 0) + 1)
    const put = (key: string | null, s: Slot | null, team: string) => {
      if (!key) return
      const t = byKey.get(key)!
      const field = s === 'a' ? 'teamA' : 'teamB'
      if (t[field]) throw new Error(`${key}.${s} filled twice`)
      t[field] = team
    }
    put(m.nextWinKey, m.nextWinSlot, winner)
    put(m.nextLoseKey, m.nextLoseSlot, loser)
    if (m.key === 'F1' && slot === 'b' && byKey.has('F2')) {
      Object.assign(byKey.get('F2')!, { teamA: m.teamA, teamB: m.teamB })
    } else if (m.bracket === 'F') champion = winner
  }
  return { champion, losses, played }
}

export const teamIds = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`)

export function seededRandom(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}
