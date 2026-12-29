import { describe, expect, it } from 'vitest'
import {
  autoSchedule, generateBracket, generateGroups, groupOf, layoutBracket, qualifiers, roundName, standings, totalMinutes,
  type BracketMatch, type GroupResult,
} from '../../src/engine/index.ts'
import { teamIds } from '../support/simulate.ts'

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const playedBy = (ms: BracketMatch[]) => {
  const n = new Map<string, number>()
  for (const m of ms) for (const id of [m.teamA!, m.teamB!]) n.set(id, (n.get(id) ?? 0) + 1)
  return n
}

describe.each(range(2, 33))('groups with %i teams', (n) => {
  it('keeps to the limit without repeating a game or leaving a team out', () => {
    for (const groups of range(1, Math.min(16, Math.floor(n / 2)))) {
      for (const games of [1, 2, 3, 4, 15]) {
        const ms = generateGroups(teamIds(n), { groups, gamesPerTeam: games })
        const played = playedBy(ms)
        expect(played.size).toBe(n)
        expect(new Set(ms.map((m) => [m.teamA, m.teamB].sort().join())).size).toBe(ms.length)
        expect(new Set(ms.map((m) => m.key)).size).toBe(ms.length)
        expect(ms.map((m) => m.number)).toEqual(range(1, ms.length))
        const members = new Map<string, Set<string>>()
        for (const m of ms) for (const id of [m.teamA!, m.teamB!]) members.set(groupOf(m), (members.get(groupOf(m)) ?? new Set()).add(id))
        expect(members.size).toBe(groups)
        for (const ids of members.values()) {
          const target = Math.min(games, ids.size - 1)
          const counts = [...ids].map((id) => played.get(id)!)
          // Only an odd group with an odd number of games has one team a game short, or over if it would not play at all.
          expect(counts.filter((c) => c !== target)).toEqual(ids.size % 2 && target % 2 ? [target === 1 ? 2 : target - 1] : [])
        }
      }
    }
  })
  it.each([1, 2, 3])('schedules %i court(s) with rest, no clashes, and playoffs last', (courts) => {
    const groups = generateGroups(teamIds(n), { groups: Math.max(1, Math.floor(n / 5)), gamesPerTeam: 3 })
    const playoffs = generateBracket(['a', 'b', 'c', 'd'], { format: 'single', thirdPlace: true, bracketReset: false })
      .map((m) => ({ ...m, teamA: null, teamB: null, number: m.number + groups.length }))
    const all = [...groups, ...playoffs]
    const slots = autoSchedule(all, { start: 0, matchMinutes: 10, restMinutes: 5, courts: ['A', 'B', 'C'].slice(0, courts) })
    const at = new Map(slots.map((s) => [s.key, s.at / 60_000]))
    expect(slots).toHaveLength(all.length)
    for (const id of teamIds(n)) {
      const times = groups.filter((m) => m.teamA === id || m.teamB === id).map((m) => at.get(m.key)!).sort((a, b) => a - b)
      for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(15)
    }
    for (const court of ['A', 'B', 'C']) {
      const times = slots.filter((s) => s.location === court).map((s) => s.at / 60_000).sort((a, b) => a - b)
      for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(10)
    }
    const end = Math.max(...groups.map((m) => at.get(m.key)!)) + 15
    for (const m of playoffs) expect(at.get(m.key)!).toBeGreaterThanOrEqual(end)
  })
})

describe('group limits', () => {
  it('cuts the night down for ten teams on one court', () => {
    const o = { matchMinutes: 10, restMinutes: 5, courts: ['A'] }
    const double = generateBracket(teamIds(10), { format: 'double', thirdPlace: false, bracketReset: true })
    const groups = generateGroups(teamIds(10), { groups: 2, gamesPerTeam: 2 })
    expect(groups).toHaveLength(10)
    // Ten games back to back, with no idle court time.
    expect(totalMinutes(groups, o)).toBe(100)
    expect(totalMinutes(double, o)).toBeGreaterThan(190)
  })
  it('rejects impossible settings', () => {
    expect(() => generateGroups(teamIds(5), { groups: 3, gamesPerTeam: 2 })).toThrow(/at least 6/)
    expect(() => generateGroups(teamIds(5), { groups: 0, gamesPerTeam: 2 })).toThrow()
    expect(() => generateGroups(teamIds(5), { groups: 1, gamesPerTeam: 0 })).toThrow()
  })
})

const game = (teamA: string, teamB: string, scoreA: number, scoreB: number): GroupResult => ({ bracket: 'G', status: 'completed', teamA, teamB, scoreA, scoreB })
const team = (id: string, seed: number, group_label = 'A') => ({ id, seed, group_label })

describe('standings', () => {
  it('counts wins, draws, difference, then points scored, then seed', () => {
    const teams = [team('a', 1), team('b', 2), team('c', 3), team('d', 4)]
    const [table] = standings(teams, [
      game('a', 'b', 1, 1), game('c', 'd', 3, 0), { ...game('a', 'c', 9, 0), status: 'in_progress' }, { ...game('d', 'a', 9, 0), bracket: 'F' },
    ])
    expect(table!.rows.map((r) => [r.teamId, r.points, r.played])).toEqual([['c', 3, 1], ['a', 1, 1], ['b', 1, 1], ['d', 0, 1]])
  })
  it('ranks by average when teams have not played equally', () => {
    // a: one win from one game. b: a win and a draw from two.
    const [table] = standings([team('a', 2), team('b', 1), team('c', 3)], [game('a', 'c', 1, 0), game('b', 'c', 5, 0), game('b', 'c', 1, 1)])
    expect(table!.rows.map((r) => r.teamId)).toEqual(['a', 'b', 'c'])
  })
  it('keeps group rivals apart in the first playoff round', () => {
    for (const [groups, count] of [[2, 4], [2, 8], [3, 6], [3, 8], [4, 8], [5, 8], [4, 16]] as const) {
      for (let salt = 0; salt < 20; salt++) {
        const teams = Array.from({ length: groups * 4 }, (_, i) => team(`t${i}`, ((i * 7 + salt * 5) % (groups * 4)) + 1, String.fromCharCode(65 + (i % groups))))
        const results = teams.map((x, i) => game(x.id, teams[(i + groups) % teams.length]!.id, (i * 3 + salt) % 5, (i + salt * 2) % 4))
        const tables = standings(teams, results)
        const picked = qualifiers(tables, count)
        expect(new Set(picked).size).toBe(count)
        // Every group winner is in, and seeded above every runner-up.
        expect(picked.slice(0, groups).sort()).toEqual(tables.map((t) => t.rows[0]!.teamId).sort())
        const label = new Map(teams.map((t) => [t.id, t.group_label]))
        const first = generateBracket(picked, { format: 'single', thirdPlace: false, bracketReset: false }).filter((m) => m.teamA && m.teamB)
        for (const m of first) expect(label.get(m.teamA!), `${groups}/${count}/${salt}`).not.toBe(label.get(m.teamB!))
      }
    }
  })
})

describe('mixed matches', () => {
  it('labels group and kept games, and lays out only what it is given', () => {
    const g = generateGroups(teamIds(6), { groups: 2, gamesPerTeam: 2 })
    expect(roundName(g[0]!, g)).toMatch(/^Group [AB]$/)
    expect(roundName({ ...g[0]!, key: 'P1', bracket: 'P' }, g)).toBe('Earlier round')
    expect(layoutBracket([], 'all', { cardWidth: 1, cardHeight: 1, columnGap: 1, rowGap: 1, headerHeight: 1 }).matches).toEqual([])
  })
})
