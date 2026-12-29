import { groupOf } from './groups.ts'
import type { BracketNode, Slot } from './types.ts'

const isDouble = (matches: BracketNode[]) => matches.some((m) => m.bracket === 'L')

export function roundName(match: BracketNode, all: BracketNode[]): string {
  const double = isDouble(all)
  if (match.bracket === 'G') return `Group ${groupOf(match)}`
  if (match.bracket === 'P') return 'Earlier round'
  if (match.bracket === 'T') return 'Third place'
  if (match.bracket === 'F') {
    if (!double) return 'Final'
    return match.key === 'F2' ? 'Deciding final' : 'Grand final'
  }
  const last = Math.max(...all.filter((m) => m.bracket === match.bracket).map((m) => m.round))
  if (match.bracket === 'L') return match.round === last ? "Losers' final" : `Losers' round ${match.round}`
  if (double) {
    if (match.round === last) return "Winners' final"
    return match.round === last - 1 ? "Winners' semifinals" : `Winners' round ${match.round}`
  }
  if (match.round === last) return 'Semifinals'
  return match.round === last - 1 ? 'Quarterfinals' : `Round ${match.round}`
}

/** What an empty slot is waiting for, e.g. "Winner of match 3". */
export function slotSource(match: BracketNode, slot: Slot, all: BracketNode[]): string {
  if (match.key === 'F2') return slot === 'a' ? "Winners' champion" : "Losers' champion"
  for (const m of all) {
    if (m.nextWinKey === match.key && m.nextWinSlot === slot) return `Winner of match ${m.number}`
    if (m.nextLoseKey === match.key && m.nextLoseSlot === slot) return `Loser of match ${m.number}`
  }
  return 'To be decided'
}
