import { describe, expect, it } from 'vitest'
import {
  autoSchedule, decideWinner, generateBracket, layoutBracket, roundName, seedOrder, shuffle, slotSource,
  type BracketMatch,
} from '../../src/engine/index.ts'
import { seededRandom, simulate, teamIds } from '../support/simulate.ts'

const single = (n: number, thirdPlace = false) =>
  generateBracket(teamIds(n), { format: 'single', thirdPlace, bracketReset: false })
const double = (n: number, bracketReset = true) =>
  generateBracket(teamIds(n), { format: 'double', thirdPlace: false, bracketReset })
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

function checkStructure(matches: BracketMatch[], teams: number) {
  const byKey = new Map(matches.map((m) => [m.key, m]))
  expect(byKey.size).toBe(matches.length)
  expect(matches.map((m) => m.number)).toEqual(range(1, matches.length))
  const starts = matches.flatMap((m) => [m.teamA, m.teamB]).filter(Boolean)
  expect(new Set(starts).size).toBe(teams)
  expect(starts.length).toBe(teams)
  const fed = new Set<string>()
  for (const m of matches) {
    for (const [key, slot] of [[m.nextWinKey, m.nextWinSlot], [m.nextLoseKey, m.nextLoseSlot]] as const) {
      if (!key) continue
      const target = byKey.get(key)!
      expect(target.number).toBeGreaterThan(m.number)
      expect(slot === 'a' ? target.teamA : target.teamB).toBeNull()
      expect(fed.has(key + slot)).toBe(false)
      fed.add(key + slot)
    }
  }
  expect(fed.size + starts.length).toBe(matches.filter((m) => m.key !== 'F2').length * 2)
}

describe('seeding', () => {
  it('uses the standard order', () => expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]))
  it('shuffles without losing teams', () => {
    const ids = teamIds(12)
    const mixed = shuffle(ids, seededRandom(4))
    expect(mixed).not.toEqual(ids)
    expect([...mixed].sort()).toEqual([...ids].sort())
  })
})

describe.each(range(2, 64))('single elimination with %i teams', (n) => {
  it('is valid and has n - 1 matches, plus third place from 4 teams', () => {
    checkStructure(single(n), n)
    expect(single(n)).toHaveLength(n - 1)
    checkStructure(single(n, true), n)
    expect(single(n, true)).toHaveLength(n - 1 + (n >= 4 ? 1 : 0))
  })
  it('always produces one champion', () => {
    const random = seededRandom(n)
    for (let i = 0; i < 10; i++) {
      const { champion, losses } = simulate(single(n), () => (random() < 0.5 ? 'a' : 'b'))
      expect(champion).toBeTruthy()
      expect(losses.has(champion!)).toBe(false)
      expect(losses.size).toBe(n - 1)
    }
  })
  it('gives byes to the top seeds', () => {
    const size = 2 ** Math.ceil(Math.log2(n))
    if (n === 2) return
    const firstRound = single(n).filter((m) => m.key.startsWith('W1-')).flatMap((m) => [m.teamA, m.teamB])
    for (let seed = 1; seed <= size - n; seed++) expect(firstRound).not.toContain(`t${seed}`)
  })
  it('puts the top two seeds in the final when favourites win', () => {
    let finalists: string[] = []
    simulate(single(n), (m) => {
      if (m.key === 'F1') finalists = [m.teamA!, m.teamB!]
      return Number(m.teamA!.slice(1)) < Number(m.teamB!.slice(1)) ? 'a' : 'b'
    })
    expect(finalists.sort()).toEqual(['t1', 't2'])
  })
})

describe.each(range(3, 64))('double elimination with %i teams', (n) => {
  it('is valid and has 2n - 2 matches plus an optional reset', () => {
    checkStructure(double(n), n)
    expect(double(n)).toHaveLength(2 * n - 1)
    expect(double(n, false)).toHaveLength(2 * n - 2)
  })
  it('eliminates every other team after exactly two losses', () => {
    const random = seededRandom(n)
    for (let i = 0; i < 25; i++) {
      const { champion, losses, played } = simulate(double(n), () => (random() < 0.5 ? 'a' : 'b'))
      expect(losses.get(champion!) ?? 0).toBeLessThanOrEqual(1)
      const others = teamIds(n).filter((t) => t !== champion)
      expect(others.every((t) => losses.get(t) === 2)).toBe(true)
      expect(played.includes('F2')).toBe((losses.get(champion!) ?? 0) === 1)
    }
  })
  it('has consecutive rounds in each bracket', () => {
    for (const kind of ['W', 'L']) {
      const rounds = [...new Set(double(n).filter((m) => m.bracket === kind).map((m) => m.round))].sort((a, b) => a - b)
      expect(rounds).toEqual(range(1, rounds.length))
    }
  })
})

describe('invalid input', () => {
  it('rejects bad team lists', () => {
    expect(() => single(1)).toThrow(/at least 2/)
    expect(() => double(2)).toThrow(/at least 3/)
    expect(() => single(65)).toThrow(/up to 64/)
    expect(() => generateBracket(['x', 'x'], { format: 'single', thirdPlace: false, bracketReset: false })).toThrow(/once/)
  })
})

describe('labels', () => {
  it('names rounds and pending slots', () => {
    const s = single(8, true)
    expect(roundName(s.find((m) => m.key === 'W1-1')!, s)).toBe('Quarterfinals')
    expect(roundName(s.find((m) => m.key === 'F1')!, s)).toBe('Final')
    expect(slotSource(s.find((m) => m.key === 'T1')!, 'a', s)).toMatch(/Loser of match/)
    const d = double(5)
    expect(roundName(d.find((m) => m.key === 'F2')!, d)).toBe('Deciding final')
  })
})

describe('results', () => {
  it('needs a tiebreaker or a designated winner when tied', () => {
    expect(decideWinner({ scoreA: 2, scoreB: 1 })).toBe('a')
    expect(decideWinner({ scoreA: 1, scoreB: 1 })).toBeNull()
    expect(decideWinner({ scoreA: 1, scoreB: 1, tiebreakA: 3, tiebreakB: 3 })).toBeNull()
    expect(decideWinner({ scoreA: 1, scoreB: 1, tiebreakA: 3, tiebreakB: 4 })).toBe('b')
    expect(decideWinner({ scoreA: 0, scoreB: 0, designated: 'b' })).toBe('b')
  })
})

describe.each([3, 5, 6, 7, 8, 9, 12, 16, 24])('layout and schedule with %i teams', (n) => {
  const size = { cardWidth: 240, cardHeight: 90, columnGap: 48, rowGap: 24, headerHeight: 40 }
  it.each([['single', single(n, true)], ['double', double(n)]] as const)('%s: places every match with no overlap', (_, ms) => {
    const { matches, width, height } = layoutBracket(ms, 'all', size)
    expect(matches).toHaveLength(ms.length)
    for (const m of matches) {
      expect(m.x + size.cardWidth).toBeLessThanOrEqual(width)
      expect(m.y + size.cardHeight).toBeLessThanOrEqual(height + 0.01)
      for (const o of matches) {
        if (o.key !== m.key && o.x === m.x) expect(Math.abs(o.y - m.y)).toBeGreaterThanOrEqual(size.cardHeight)
      }
    }
  })
  it.each([1, 2])('never double-books %i court(s) or starts before teams are ready', (courts) => {
    const ms = double(n)
    const slots = autoSchedule(ms, { start: 0, matchMinutes: 20, restMinutes: 5, courts: ['A', 'B'].slice(0, courts) })
    const at = new Map(slots.map((s) => [s.key, s.at]))
    expect(new Set(slots.map((s) => `${s.at}/${s.location}`)).size).toBe(ms.length)
    for (const m of ms) {
      for (const next of [m.nextWinKey, m.nextLoseKey]) {
        if (next) expect(at.get(next)!).toBeGreaterThanOrEqual(at.get(m.key)! + 25 * 60_000)
      }
    }
  })
})
