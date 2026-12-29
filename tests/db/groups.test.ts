import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { generateBracket, generateGroups, qualifiers, standings } from '../../src/engine/index.ts'
import { addUser, callRpc, createDatabase, migrate, migrationFiles, type Caller } from '../support/database.ts'

/* eslint-disable @typescript-eslint/no-explicit-any */
interface World { db: PGlite; owner: Caller; eventId: string }
let w: World
async function world(migrations?: number): Promise<World> {
  const db = await createDatabase({ migrations })
  const owner: Caller = { role: 'authenticated', userId: await addUser(db, 'owner@test.dev', 'owner') }
  return { db, owner, eventId: (await callRpc(db, owner, 'save_event', { p_id: null, p: { name: 'E' } })) as string }
}
const rpc = (name: string, args = {}, x = w) => callRpc(x.db, x.owner, name, args) as Promise<any>
const load = (id: string, x = w) => rpc('get_tournament', { p_ref: id }, x)
const code = async (p: Promise<unknown>) => p.then(() => 'OK', (e) => e.hint ?? e.code)
beforeAll(async () => { w = await world() })

async function setup(n: number, extra: Record<string, unknown> = {}, x = w): Promise<string> {
  const id = await rpc('save_tournament', { p_id: null, p_setup_version: null, p: { event_id: x.eventId, name: 'Cup', sport: 'soccer', format: 'groups', ...extra } }, x)
  await rpc('save_teams', { p_tournament_id: id, p_setup_version: 1, p_teams: Array.from({ length: n }, (_, i) => ({ name: `Team ${i + 1}` })) }, x)
  const { tournament: t, teams } = await load(id, x)
  const ids = teams.map((y: any) => y.id)
  const matches = t.format === 'groups' ? generateGroups(ids, { groups: t.group_count, gamesPerTeam: t.group_games })
    : generateBracket(ids, { format: t.format, thirdPlace: t.third_place, bracketReset: t.bracket_reset })
  await rpc('save_bracket', { p_tournament_id: id, p_setup_version: t.setup_version, p_matches: matches }, x)
  return id
}
const score = (m: any, a: number, b: number, extra = {}, x = w) => rpc('score_match', {
  p_match_id: m.id, p_version: m.version, p_status: 'completed', p_score_a: a, p_score_b: b,
  p_tiebreak_a: null, p_tiebreak_b: null, p_winner_slot: null, p_confirm: false, ...extra,
}, x)
const find = async (id: string, key: string, x = w) => (await load(id, x)).matches.find((m: any) => m.key === key)
const next = (data: any) => data.matches.find((m: any) => m.status === 'scheduled' && m.team_a && m.team_b)
const camel = (ms: any[]) => ms.map((m) => ({ ...m, teamA: m.team_a, teamB: m.team_b, scoreA: m.score_a, scoreB: m.score_b }))
const redraw = async (id: string, teamIds: string[], thirdPlace = false, change: Record<string, unknown> = {}, x = w) => {
  const { tournament: t } = await load(id, x)
  return rpc('redraw_bracket', {
    p_tournament_id: id, p_setup_version: t.setup_version, p_completed: t.completed_count,
    p_matches: generateBracket(teamIds, { format: 'single', thirdPlace, bracketReset: false }), ...change,
  }, x)
}
async function finish(id: string, x = w) {
  for (let i = 0; i < 100; i++) {
    const data = await load(id, x)
    const m = next(data)
    if (!m) return data
    await score(m, 2, 1, {}, x)
  }
}

describe('group stage', () => {
  it.each([[6, 2, 2], [7, 2, 3], [10, 2, 2], [10, 3, 3], [10, 1, 3], [16, 4, 3]])('%i teams in %i groups, %i games each, to a champion', async (n, groups, games) => {
    const id = await setup(n, { group_count: groups, group_games: games })
    let i = 0
    for (;;) {
      const m = next(await load(id))
      if (!m) break
      await score(m, i % 4, 1)
      i++
    }
    let data = await load(id)
    expect(data.tournament).toMatchObject({ status: 'in_progress', champion_id: null })
    expect(data.matches.some((m: any) => m.winner_id === null)).toBe(true)
    const top = qualifiers(standings(data.teams, camel(data.matches)), 4)
    await redraw(id, top, true)
    data = await finish(id)
    expect(data.tournament.status).toBe('completed')
    expect(top).toContain(data.tournament.champion_id)
    expect(data.matches.filter((m: any) => m.bracket === 'G')).toHaveLength(i)
    expect(await code(redraw(id, top))).toBe('INVALID')
  })
  it('allows draws only in group games', async () => {
    const id = await setup(6)
    const m = next(await load(id))
    await score(m, 1, 1, { p_winner_slot: 'a', p_tiebreak_a: 3, p_tiebreak_b: 1 })
    expect(await find(id, m.key)).toMatchObject({ status: 'completed', winner_id: null, tiebreak_a: null })
    await score(await find(id, m.key), 2, 1)
    expect((await find(id, m.key)).winner_id).toBe(m.team_a)
    await score(await find(id, m.key), 0, 0)
    await score(await find(id, m.key), 0, 0, { p_status: 'scheduled' })
    expect((await load(id)).tournament.status).toBe('upcoming')
    await score(await find(id, m.key), 1, 0)
    const { teams } = await load(id)
    await redraw(id, teams.slice(0, 2).map((t: any) => t.id))
    expect(await code(score(await find(id, 'F1'), 1, 1))).toBe('TIED')
  })
  it('refuses tampered groups', async () => {
    const id = await setup(6)
    const { tournament: t, teams } = await load(id)
    const good = generateGroups(teams.map((x: any) => x.id), { groups: 2, gamesPerTeam: 2 })
    const tamper = (f: (m: any[]) => any[]) => code(rpc('save_bracket', { p_tournament_id: id, p_setup_version: t.setup_version, p_matches: f(structuredClone(good)) }))
    const other = (await load(await setup(4))).teams[0].id
    expect(await tamper(() => [])).toBe('INVALID')
    expect(await tamper((m) => { m[0].teamA = other; return m })).toBe('INVALID')
    expect(await tamper((m) => { m[0].key = 'GC-9'; return m })).toBe('INVALID')
    expect(await tamper((m) => { m[0].bracket = 'F'; return m })).toBe('INVALID')
    expect(await tamper((m) => { m[0].nextWinKey = m[1].key; return m })).toBe('INVALID')
    expect(await tamper((m) => m.filter((x) => x.teamA !== teams[0].id && x.teamB !== teams[0].id))).toBe('INVALID')
    expect(await tamper((m) => m)).toBe('OK')
  })
  it('checks and keeps the group settings', async () => {
    const id = await setup(6, { group_count: 3, group_games: 1, playoff_teams: 6 })
    const { tournament: t, matches } = await load(id)
    expect(matches).toHaveLength(3)
    const save = (p: object) => code(rpc('save_tournament', { p_id: id, p_setup_version: t.setup_version, p: { ...t, ...p } }))
    for (const bad of [{ group_count: 0 }, { group_games: 16 }, { playoff_teams: 1 }]) expect(await save(bad)).toBe('INVALID')
    // A page that was open before the update does not send these: nothing is lost.
    expect(await save({ group_count: undefined, group_games: undefined, playoff_teams: undefined, name: 'New name' })).toBe('OK')
    const after = await load(id)
    expect(after.tournament).toMatchObject({ name: 'New name', group_count: 3, group_games: 1, playoff_teams: 6 })
    expect(after.matches).toHaveLength(3)
    // A different playoff size keeps the groups; different groups redraw them, but never over results.
    const change = (p: object, v: number) => code(rpc('save_tournament', { p_id: id, p_setup_version: v, p: { ...after.tournament, ...p } }))
    expect(await change({ playoff_teams: 4 }, after.tournament.setup_version)).toBe('OK')
    expect((await load(id)).matches).toHaveLength(3)
    await score(next(await load(id)), 1, 0)
    expect(await change({ group_games: 2 }, after.tournament.setup_version + 1)).toBe('HAS_RESULTS')
  })
  it('adds, changes and removes games', async () => {
    const id = await setup(6)
    const { matches, teams } = await load(id)
    const group = (label: string) => teams.filter((t: any) => t.group_label === label)
    const [a, b] = group('A')
    const add = (x: string, y: string) => code(rpc('add_group_game', { p_tournament_id: id, p_team_a: x, p_team_b: y }))
    expect(await add(a.id, group('B')[0].id)).toBe('INVALID')
    expect(await add(a.id, a.id)).toBe('INVALID')
    expect(await add(a.id, b.id)).toBe('OK')
    const added = (await load(id)).matches.at(-1)
    expect(added).toMatchObject({ number: matches.length + 1, bracket: 'G' })
    const change = (slot: string, team: string) => code(rpc('change_match_team', { p_match_id: added.id, p_version: added.version, p_slot: slot, p_team_id: team }))
    expect(await change('a', group('B')[0].id)).toBe('INVALID')
    expect(await change('a', b.id)).toBe('INVALID')
    expect(await change('a', group('A')[2].id)).toBe('OK')
    expect(await change('a', a.id)).toBe('CONFLICT')
    const now = (await load(id)).matches.at(-1)
    expect(now.team_a).toBe(group('A')[2].id)
    expect(await code(rpc('remove_group_game', { p_match_id: now.id, p_version: now.version }))).toBe('OK')
    expect((await load(id)).matches).toHaveLength(matches.length)
    await score(matches[0], 1, 0)
    const played = await find(id, matches[0].key)
    expect(await code(rpc('remove_group_game', { p_match_id: played.id, p_version: played.version }))).toBe('INVALID')
    expect((await rpc('list_audit', { p_tournament_id: id })).map((x: any) => x.action)).toEqual(['finalized', 'removed', 'teams_changed'])
  })
})

describe('changing a tournament part-way', () => {
  it('ends the group stage early and keeps the results', async () => {
    const id = await setup(10, { group_games: 4 })
    for (let i = 0; i < 6; i++) await score(next(await load(id)), 2, 0)
    const before = await load(id)
    const kept = before.matches.filter((m: any) => m.status === 'completed')
    await redraw(id, before.teams.slice(0, 4).map((t: any) => t.id), true)
    const after = await load(id)
    expect(after.matches.filter((m: any) => m.bracket === 'G')).toEqual(kept)
    expect(after.matches).toHaveLength(6 + 4)
    expect(await code(rpc('add_group_game', { p_tournament_id: id, p_team_a: after.teams[0].id, p_team_b: after.teams[3].id }))).toBe('INVALID')
    // Correcting a group score later leaves the playoffs alone.
    await score(next(after), 3, 0)
    await score(kept[0], 0, 5)
    expect((await find(id, 'F1')).team_a ?? (await find(id, 'F1')).team_b).toBeTruthy()
    expect((await finish(id)).tournament.status).toBe('completed')
  })
  it.each([5, 8, 10])('shortens a running double elimination with %i teams, more than once', async (n) => {
    const id = await setup(n, { format: 'double' })
    for (let i = 0; i < 4; i++) await score(next(await load(id)), 2, 0)
    let data = await load(id)
    const finals = data.teams.slice(0, 4).map((t: any) => t.id)
    await redraw(id, finals)
    data = await load(id)
    expect(data.matches.filter((m: any) => m.bracket === 'P')).toHaveLength(4)
    expect(data.matches.filter((m: any) => m.bracket === 'P').every((m: any) => m.score_a === 2 && m.winner_id && !m.next_win_key)).toBe(true)
    await score(next(data), 1, 0)
    await redraw(id, finals.slice(0, 2))
    data = await finish(id)
    expect(data.tournament.status).toBe('completed')
    expect(finals).toContain(data.tournament.champion_id)
    expect(data.matches).toHaveLength(6)
    // An early result can still be corrected without disturbing the champion.
    const old = data.matches.find((m: any) => m.bracket === 'P')
    expect((await score(old, 0, 2)).ok).toBe(true)
    expect((await load(id)).tournament.status).toBe('completed')
    const log = await rpc('list_audit', { p_tournament_id: id })
    expect(log.filter((x: any) => x.action === 'redrawn').map((x: any) => x.after.note)[1]).toMatch(/Kept 4 finished games/)
  })
  it('refuses unsafe redraws and leaves everything as it was', async () => {
    const id = await setup(8, { format: 'double' })
    const { teams, matches } = await load(id)
    const ids = teams.map((t: any) => t.id)
    expect(await code(redraw(id, ids.slice(0, 4)))).toBe('INVALID') // nothing played yet
    await score(matches[0], 1, 0)
    const before = await load(id)
    expect(await code(redraw(id, ids.slice(0, 4), false, { p_completed: 0 }))).toBe('CONFLICT')
    expect(await code(redraw(id, ids.slice(0, 4), false, { p_setup_version: 1 }))).toBe('CONFLICT')
    const good = generateBracket(ids.slice(0, 4), { format: 'single', thirdPlace: false, bracketReset: false })
    const foreign = (await load(await setup(4))).teams[0].id
    const bad = [[], good.slice(1), good.map((m) => ({ ...m, teamA: m.teamA && good[0]!.teamA })), good.map((m, i) => (i ? m : { ...m, teamA: foreign })),
      good.map((m) => ({ ...m, key: m.key.replace('W', 'G'), bracket: m.bracket === 'W' ? 'G' : m.bracket }))]
    for (const p_matches of bad) expect(await code(redraw(id, ids, false, { p_matches }))).not.toBe('OK')
    expect(await load(id)).toEqual(before)
    await score(matches[1], 1, 0, { p_status: 'in_progress' })
    expect(await code(redraw(id, ids.slice(0, 4)))).toBe('INVALID')
  })
  it('trades two teams, and later corrections follow the trade', async () => {
    const id = await setup(8, { format: 'single' })
    const { matches } = await load(id)
    for (const m of matches.slice(0, 4)) await score(m, 1, 0)
    const [x, y] = [await find(id, 'W2-1'), await find(id, 'W2-2')]
    const change = (m: any, slot: string, team: string) => code(rpc('change_match_team', { p_match_id: m.id, p_version: m.version, p_slot: slot, p_team_id: team }))
    expect(await change(x, 'a', y.team_b)).toBe('OK')
    expect(await find(id, 'W2-1')).toMatchObject({ team_a: y.team_b, team_b: x.team_b })
    expect(await find(id, 'W2-2')).toMatchObject({ team_a: y.team_a, team_b: x.team_a })
    // Correct the game that sent the first team through: its opponent must take the traded place.
    const source = (await load(id)).matches.find((m: any) => m.round === 1 && m.winner_id === x.team_a)
    await score(source, 0, 1)
    expect(await find(id, 'W2-1')).toMatchObject({ team_a: y.team_b, team_b: x.team_b })
    expect(await find(id, 'W2-2')).toMatchObject({ team_a: y.team_a, team_b: source.team_b })
    // Bring back a team that was out.
    const m = await find(id, 'W2-1')
    expect(await change(m, 'a', x.team_a)).toBe('OK')
    expect((await find(id, 'W2-1')).team_a).toBe(x.team_a)
    expect((await finish(id)).tournament.status).toBe('completed')
  })
  it('refuses changes that would break the bracket', async () => {
    const id = await setup(8, { format: 'double' })
    const { matches, teams } = await load(id)
    const change = async (key: string, slot: string, team: string) => {
      const m = await find(id, key)
      return code(rpc('change_match_team', { p_match_id: m.id, p_version: m.version, p_slot: slot, p_team_id: team }))
    }
    expect(await change('F1', 'a', teams[0].id)).toBe('NOT_READY')
    await score(matches[0], 1, 0)
    expect(await change(matches[0].key, 'a', matches[1].team_a)).toBe('INVALID')
    expect(await change(matches[1].key, 'a', matches[0].team_b)).toBe('INVALID') // now in the losers' bracket
    await score(matches[1], 0, 0, { p_status: 'in_progress' })
    expect(await change(matches[2].key, 'a', matches[1].team_a)).toBe('INVALID')
    expect(await change(matches[2].key, 'a', matches[3].team_a)).toBe('OK')
    expect(await change(matches[2].key, 'c', matches[3].team_a)).toBe('INVALID')
  })
})

describe('updating a live database', () => {
  it('keeps every team, game and score, and old brackets carry on', async () => {
    const old = await world(1)
    const ids: string[] = []
    for (const format of ['single', 'double']) {
      const id = await setup(10, { format, third_place: true }, old)
      for (let i = 0; i < 5; i++) await score(next(await load(id, old)), 3, 1, {}, old)
      await score(next(await load(id, old)), 1, 0, { p_status: 'in_progress' }, old)
      ids.push(id)
    }
    const before = await Promise.all(ids.map((id) => load(id, old)))
    for (const file of migrationFiles().slice(1)) await migrate(old.db, file)
    const after = await Promise.all(ids.map((id) => load(id, old)))
    after.forEach((data, i) => {
      expect(data.matches).toEqual(before[i].matches)
      expect(data.teams).toEqual(before[i].teams.map((t: any) => ({ ...t, group_label: null })))
      expect(data.tournament).toMatchObject(before[i].tournament)
    })
    for (const id of ids) {
      const live = (await load(id, old)).matches.find((m: any) => m.status === 'in_progress')
      await score(live, 2, 0, {}, old)
    }
    expect((await finish(ids[0]!, old)).tournament.status).toBe('completed')
    await redraw(ids[1]!, before[1].teams.slice(0, 4).map((t: any) => t.id), false, {}, old)
    expect((await finish(ids[1]!, old)).tournament.status).toBe('completed')
  })
})
