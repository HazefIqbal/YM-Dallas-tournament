import type { Slot } from './types.ts'

export interface ResultInput {
  scoreA: number
  scoreB: number
  tiebreakA?: number | null
  tiebreakB?: number | null
  /** Used only when the score is tied and no tiebreak score separates the teams. */
  designated?: Slot | null
}

/** Who won, or null when the result cannot be finalized yet. The database enforces the same rule. */
export function decideWinner(r: ResultInput): Slot | null {
  if (r.scoreA !== r.scoreB) return r.scoreA > r.scoreB ? 'a' : 'b'
  if (r.tiebreakA != null && r.tiebreakB != null && r.tiebreakA !== r.tiebreakB) {
    return r.tiebreakA > r.tiebreakB ? 'a' : 'b'
  }
  return r.designated ?? null
}
