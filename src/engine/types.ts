export type KnockoutFormat = 'single' | 'double'
/** 'groups' is a group stage followed by a single-elimination playoff. */
export type Format = KnockoutFormat | 'groups'
export type Slot = 'a' | 'b'
/**
 * W = main / winners' bracket, L = losers' bracket, T = third place, F = final(s),
 * G = group game, P = finished game kept from a bracket that was redrawn part-way
 */
export type BracketKind = 'W' | 'L' | 'T' | 'F' | 'G' | 'P'
export type MatchStatus = 'scheduled' | 'in_progress' | 'completed' | 'skipped'

export interface BracketOptions {
  format: KnockoutFormat
  thirdPlace: boolean
  /** Double elimination only: play a second final if the losers' bracket team wins the first. */
  bracketReset: boolean
}

/** A generated match. `teamA`/`teamB` hold a team id only when the team starts here. */
export interface BracketMatch {
  key: string
  bracket: BracketKind
  round: number
  position: number
  /** Play order. Every match is numbered after the matches that feed it. */
  number: number
  teamA: string | null
  teamB: string | null
  nextWinKey: string | null
  nextWinSlot: Slot | null
  nextLoseKey: string | null
  nextLoseSlot: Slot | null
}

/** The minimum needed to read the shape of a bracket. Database rows satisfy this too. */
export type BracketNode = Pick<
  BracketMatch,
  'key' | 'bracket' | 'round' | 'position' | 'number' | 'nextWinKey' | 'nextWinSlot' | 'nextLoseKey' | 'nextLoseSlot'
>
