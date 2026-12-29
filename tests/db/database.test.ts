import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { generateBracket, type Format } from '../../src/engine/index.ts'
import { addUser, asCaller, callRpc, createDatabase, type Caller } from '../support/database.ts'
import { seededRandom } from '../support/simulate.ts'

/* eslint-disable @typescript-eslint/no-explicit-any */
let db: PGlite
const anon: Caller = { role: 'anon' }
let owner: Caller, keeper: Caller, outsider: Caller
let eventId: string

const rpc = (who: Caller, name: string, args = {}) => callRpc(db, who, name, args) as Promise<any>
const load = (id: string, who = owner) => rpc(who, 'get_tournament', { p_ref: id })
const code = async (p: Promise<unknown>) => p.then(() => 'OK', (e) => e.hint ?? e.code)

beforeAll(async () => {
  db = await createDatabase()
  owner = { role: 'authenticated', userId: await addUser(db, 'owner@test.dev', 'owner') }
  keeper = { role: 'authenticated', userId: await addUser(db, 'keeper@test.dev', 'scorekeeper') }
  outsider = { role: 'authenticated', userId: await addUser(db, 'outsider@test.dev', null) }
  eventId = await rpc(owner, 'save_event', { p_id: null, p: { name: 'Test event' } })
})

async function setup(n: number, format: Format = 'single', extra: Record<string, unknown> = {}) {
  const settings = { event_id: eventId, name: `Cup ${n}`, sport: 'soccer', format, ...extra }
  const id: string = await rpc(owner, 'save_tournament', { p_id: null, p_setup_version: null, p: settings })
  await rpc(owner, 'save_teams', {
    p_tournament_id: id, p_setup_version: 1,
    p_teams: Array.from({ length: n }, (_, i) => ({ name: `Team ${i + 1}` })),
  })
  await build(id)
  return id
}
async function build(id: string) {
  const { tournament: t, teams } = await load(id)
  const matches = generateBracket(teams.map((x: any) => x.id), {
    format: t.format, thirdPlace: t.third_place, bracketReset: t.bracket_reset,
  })
  await rpc(owner, 'save_bracket', { p_tournament_id: id, p_setup_version: t.setup_version, p_matches: matches })
}
const byKey = async (id: string, key: string) => (await load(id)).matches.find((m: any) => m.key === key)
async function score(id: string, key: string, a: number, b: number, extra: Record<string, unknown> = {}, who = keeper) {
  const m = await byKey(id, key)
  return rpc(who, 'score_match', {
    p_match_id: m.id, p_version: m.version, p_status: 'completed', p_score_a: a, p_score_b: b,
    p_tiebreak_a: null, p_tiebreak_b: null, p_winner_slot: null, p_confirm: false, ...extra,
  })
}

describe('access control', () => {
  it('hides unpublished tournaments and staff data from the public', async () => {
    const id = await setup(4)
    for (const who of [anon, outsider]) {
      expect(await load(id, who)).toBeNull()
      for (const table of ['tournaments', 'teams', 'matches']) {
        expect(await asCaller(db, who, `select * from public.${table}`)).toHaveLength(0)
      }
    }
    expect(await code(asCaller(db, anon, 'select * from public.score_audit'))).toBe('42501')
    expect(await code(asCaller(db, anon, 'select * from public.profiles'))).toBe('42501')
    expect(await asCaller(db, outsider, 'select * from public.score_audit')).toHaveLength(0)
    await rpc(owner, 'set_tournament_flags', { p_id: id, p_published: true, p_archived: null })
    expect((await load(id, anon)).matches).toHaveLength(3)
    expect((await rpc(anon, 'list_public')).tournaments).toHaveLength(1)
    await rpc(owner, 'set_tournament_flags', { p_id: id, p_published: false, p_archived: null })
    expect(await load(id, anon)).toBeNull()
  })

  it('blocks direct writes for everyone, including owners', async () => {
    for (const who of [anon, outsider, keeper, owner]) {
      for (const sql of [
        "update public.matches set score_a = 9", 'delete from public.tournaments',
        "insert into public.events (name) values ('x')", "update public.profiles set role = 'owner'",
        'truncate public.score_audit',
      ]) expect(await code(asCaller(db, who, sql))).toBe('42501')
    }
  })

  it('checks the caller’s role in every write function', async () => {
    const id = await setup(4)
    const m = await byKey(id, 'W1-1')
    const nil = '00000000-0000-0000-0000-000000000000'
    const ownerOnly: [string, object][] = [
      ['save_event', { p_id: null, p: { name: 'x' } }], ['delete_event', { p_id: nil }],
      ['save_tournament', { p_id: null, p_setup_version: 1, p: {} }],
      ['save_teams', { p_tournament_id: id, p_setup_version: 1, p_teams: [] }],
      ['save_bracket', { p_tournament_id: id, p_setup_version: 1, p_matches: [] }],
      ['clear_bracket', { p_tournament_id: id, p_setup_version: 1 }],
      ['set_tournament_flags', { p_id: id, p_published: true, p_archived: null }],
      ['redraw_bracket', { p_tournament_id: id, p_setup_version: 1, p_completed: 0, p_matches: [] }],
      ['change_match_team', { p_match_id: m.id, p_version: 1, p_slot: 'a', p_team_id: nil }],
      ['add_group_game', { p_tournament_id: id, p_team_a: nil, p_team_b: nil }], ['remove_group_game', { p_match_id: m.id, p_version: 1 }],
      ['delete_tournament', { p_id: id }], ['set_admin_role', { p_email: 'outsider@test.dev', p_role: 'owner' }],
    ]
    const staff: [string, object][] = [
      ['list_admin', {}], ['save_schedule', { p_tournament_id: id, p_items: [] }],
      ['score_match', { p_match_id: m.id, p_version: 1, p_status: 'completed', p_score_a: 1, p_score_b: 0, p_tiebreak_a: null, p_tiebreak_b: null, p_winner_slot: null, p_confirm: true }],
    ]
    for (const [name, args] of [...ownerOnly, ...staff]) {
      expect(await code(rpc(anon, name, args)), name).toBe('42501')
      expect(await code(rpc(outsider, name, args)), name).toBe('FORBIDDEN')
    }
    for (const [name, args] of ownerOnly) expect(await code(rpc(keeper, name, args)), name).toBe('FORBIDDEN')
    // No public function may be missing from the lists above.
    const { rows } = await db.query<{ proname: string }>("select proname from pg_proc where pronamespace = 'public'::regnamespace")
    const reads = ['get_my_role', 'list_public', 'get_tournament', 'list_audit', 'list_people']
    expect(rows.map((r) => r.proname).sort()).toEqual([...ownerOnly, ...staff].map(([n]) => n).concat(reads).sort())
    expect(await code(asCaller(db, owner, "select private.make_owner('outsider@test.dev')"))).toBe('42501')
  })

  it('always keeps one owner', async () => {
    expect(await code(rpc(owner, 'set_admin_role', { p_email: 'owner@test.dev', p_role: 'scorekeeper' }))).toBe('INVALID')
    expect(await rpc(owner, 'get_my_role')).toBe('owner')
    expect(await code(rpc(owner, 'set_admin_role', { p_email: 'nobody@test.dev', p_role: 'owner' }))).toBe('NOT_FOUND')
  })
})

describe('playing tournaments to the end', () => {
  const cases = [3, 5, 6, 7, 8, 9, 12, 16].flatMap((n) => [['single', n], ['double', n]] as [Format, number][])
  it.each(cases)('%s elimination, %i teams', async (format, n) => {
    const random = seededRandom(n * 7)
    const id = await setup(n, format, { third_place: true })
    const losses = new Map<string, number>()
    for (;;) {
      const { matches, tournament } = await load(id)
      const next = matches.find((m: any) => m.status === 'scheduled')
      if (!next) {
        expect(tournament.status).toBe('completed')
        expect(tournament.champion_id).toBeTruthy()
        if (format === 'double') {
          expect(losses.get(tournament.champion_id) ?? 0).toBeLessThan(2)
          expect([...losses.values()].filter((l) => l === 2)).toHaveLength(n - 1)
        } else expect(losses.has(tournament.champion_id)).toBe(false)
        break
      }
      expect(next.team_a && next.team_b).toBeTruthy()
      const aWins = random() < 0.5
      await score(id, next.key, aWins ? 3 : 1, aWins ? 1 : 3)
      if (next.bracket !== 'T') {
        const loser = aWins ? next.team_b : next.team_a
        losses.set(loser, (losses.get(loser) ?? 0) + 1)
      }
    }
  })

  it('skips the deciding final unless the losers’ champion wins the first', async () => {
    for (const lowerWins of [false, true]) {
      const id = await setup(3, 'double')
      for (const key of ['W1-2', 'W2-1', 'L2-1']) await score(id, key, 2, 0)
      await score(id, 'F1', lowerWins ? 0 : 2, 1)
      const data = await load(id)
      expect((await byKey(id, 'F2')).status).toBe(lowerWins ? 'scheduled' : 'skipped')
      expect(data.tournament.status).toBe(lowerWins ? 'in_progress' : 'completed')
      expect(Boolean(data.tournament.champion_id)).toBe(!lowerWins)
      // Correcting the first final flips it.
      await score(id, 'F1', lowerWins ? 2 : 0, 1)
      expect((await byKey(id, 'F2')).status).toBe(lowerWins ? 'skipped' : 'scheduled')
      expect(Boolean((await load(id)).tournament.champion_id)).toBe(lowerWins)
    }
  })
})

describe('scoring rules', () => {
  it('does not advance anyone until the match is final', async () => {
    const id = await setup(4)
    await score(id, 'W1-1', 5, 0, { p_status: 'in_progress' })
    expect((await byKey(id, 'F1')).team_a).toBeNull()
    expect((await load(id)).tournament.status).toBe('in_progress')
    expect(await code(score(id, 'F1', 1, 0))).toBe('NOT_READY')
  })
  it('refuses ties without a tiebreaker or designated winner', async () => {
    const id = await setup(4)
    expect(await code(score(id, 'W1-1', 1, 1))).toBe('TIED')
    expect(await code(score(id, 'W1-1', 1, 1, { p_tiebreak_a: 4, p_tiebreak_b: 4 }))).toBe('TIED')
    await score(id, 'W1-1', 1, 1, { p_tiebreak_a: 3, p_tiebreak_b: 4 })
    const m = await byKey(id, 'W1-1')
    expect(m.winner_id).toBe(m.team_b)
    await score(id, 'W1-2', 0, 0, { p_winner_slot: 'a' })
    expect((await byKey(id, 'F1')).team_b).toBe((await byKey(id, 'W1-2')).team_a)
  })
  it('rejects bad scores', async () => {
    const id = await setup(4)
    for (const [a, b] of [[-1, 0], [1000, 0], [null, 2]]) expect(await code(score(id, 'W1-1', a as number, b as number))).toBe('INVALID')
  })
  it('rejects duplicate and stale submissions', async () => {
    const id = await setup(4)
    const m = await byKey(id, 'W1-1')
    const args = { p_match_id: m.id, p_version: m.version, p_status: 'completed', p_score_a: 1, p_score_b: 0, p_tiebreak_a: null, p_tiebreak_b: null, p_winner_slot: null, p_confirm: false }
    const results = await Promise.all([code(rpc(owner, 'score_match', args)), code(rpc(keeper, 'score_match', args))])
    expect(results.sort()).toEqual(['CONFLICT', 'OK'])
    expect(await rpc(owner, 'list_audit', { p_tournament_id: id })).toHaveLength(1)
  })
})

describe('corrections', () => {
  it('fixes a score without touching later games when the winner is unchanged', async () => {
    const id = await setup(4)
    await score(id, 'W1-1', 2, 0); await score(id, 'W1-2', 2, 0); await score(id, 'F1', 2, 0)
    expect((await score(id, 'W1-1', 3, 1)).ok).toBe(true)
    expect((await byKey(id, 'F1')).status).toBe('completed')
  })
  it('swaps the team silently when the next game has not started', async () => {
    const id = await setup(4)
    await score(id, 'W1-1', 2, 0)
    expect((await score(id, 'W1-1', 0, 2)).ok).toBe(true)
    expect((await byKey(id, 'F1')).team_a).toBe((await byKey(id, 'W1-1')).team_b)
  })
  it('warns, then clears every dependent game', async () => {
    const id = await setup(8, 'double')
    for (const m of (await load(id)).matches) if (m.key !== 'F2') await score(id, m.key, 2, 0)
    const before = await load(id)
    expect(before.tournament.status).toBe('completed')
    const warned = await score(id, 'W1-1', 0, 2)
    expect(warned.ok).toBe(false)
    expect(warned.affected.length).toBeGreaterThan(3)
    expect((await load(id)).matches).toEqual(before.matches)

    expect((await score(id, 'W1-1', 0, 2, { p_confirm: true })).ok).toBe(true)
    const after = await load(id)
    expect(after.tournament.champion_id).toBeNull()
    const cleared = after.matches.filter((m: any) => m.status === 'scheduled' && m.key !== 'F2')
    expect(cleared).toHaveLength(warned.affected.length)
    for (const m of cleared) expect([m.score_a, m.score_b, m.winner_id]).toEqual([null, null, null])
    // Unrelated results stay, and the bracket can be finished again.
    expect((await byKey(id, 'W1-2')).status).toBe('completed')
    for (const m of after.matches) if (cleared.some((c: any) => c.key === m.key)) await score(id, m.key, 1, 0)
    expect((await load(id)).tournament.status).toBe('completed')
    const audit = await rpc(owner, 'list_audit', { p_tournament_id: id })
    expect(audit.filter((a: any) => a.action === 'cleared')).toHaveLength(cleared.length)
    expect(audit.find((a: any) => a.action === 'corrected')).toMatchObject({ actor_email: 'keeper@test.dev', before: { score_a: 2 }, after: { score_a: 0 } })
  })
  it('reopening a match withdraws the winner', async () => {
    const id = await setup(4)
    await score(id, 'W1-1', 2, 0)
    await score(id, 'W1-1', 2, 0, { p_status: 'in_progress' })
    expect((await byKey(id, 'F1')).team_a).toBeNull()
  })
})

describe('setup protection', () => {
  it('never discards results when format or teams change', async () => {
    const id = await setup(5)
    const { tournament: t, teams, matches } = await load(id)
    await score(id, matches[0].key, 1, 0)
    expect(await code(rpc(owner, 'save_tournament', { p_id: id, p_setup_version: t.setup_version, p: { ...t, format: 'double' } }))).toBe('HAS_RESULTS')
    expect(await code(rpc(owner, 'save_teams', { p_tournament_id: id, p_setup_version: t.setup_version, p_teams: teams.slice(1) }))).toBe('HAS_RESULTS')
    expect(await code(build(id))).toBe('HAS_RESULTS')
    // Renaming is always safe, including swapping two names.
    const renamed = teams.map((x: any, i: number) => (i < 2 ? { ...x, name: teams[1 - i].name } : x))
    await rpc(owner, 'save_teams', { p_tournament_id: id, p_setup_version: t.setup_version, p_teams: renamed })
    expect((await load(id)).tournament.completed_count).toBe(1)
    expect(await code(rpc(owner, 'save_teams', { p_tournament_id: id, p_setup_version: t.setup_version, p_teams: renamed }))).toBe('CONFLICT')
    await rpc(owner, 'clear_bracket', { p_tournament_id: id, p_setup_version: t.setup_version + 1 })
    expect((await load(id)).matches).toHaveLength(0)
    expect(await rpc(owner, 'list_audit', { p_tournament_id: id })).toHaveLength(2)
  })
  it('reseeds and discards an unplayed bracket', async () => {
    const id = await setup(4)
    const { tournament: t, teams } = await load(id)
    await rpc(owner, 'save_teams', { p_tournament_id: id, p_setup_version: t.setup_version, p_teams: [...teams].reverse() })
    const next = await load(id)
    expect(next.teams[0].id).toBe(teams[3].id)
    expect(next.matches).toHaveLength(0)
  })
  it('rejects invalid teams and tampered brackets', async () => {
    const id = await setup(4)
    const { tournament: t, teams } = await load(id)
    const save = (p_teams: unknown[]) => code(rpc(owner, 'save_teams', { p_tournament_id: id, p_setup_version: t.setup_version, p_teams }))
    expect(await save([{ name: 'A' }, { name: ' a ' }])).toBe('INVALID')
    expect(await save([{ name: ' ' }])).toBe('INVALID')
    expect(await save([{ name: 'A', logo: 'https://evil.test/x.png' }])).not.toBe('OK')
    const good = generateBracket(teams.map((x: any) => x.id), { format: 'single', thirdPlace: false, bracketReset: true })
    const tamper = (f: (m: any[]) => any[]) => code(rpc(owner, 'save_bracket', { p_tournament_id: id, p_setup_version: t.setup_version, p_matches: f(structuredClone(good)) }))
    expect(await tamper((m) => m.slice(1))).toBe('INVALID')
    expect(await tamper((m) => { m[0].teamA = m[1].teamA; return m })).toBe('INVALID')
    expect(await tamper((m) => { m[0].nextWinSlot = 'b'; return m })).toBe('INVALID')
    expect(await tamper((m) => { m[0].nextWinKey = 'nope'; return m })).toBe('INVALID')
    expect((await load(id)).matches).toHaveLength(3)
  })
  it('gives duplicate names unique links', async () => {
    const ids = [await setup(2, 'single', { name: 'Same Name!' }), await setup(2, 'single', { name: 'Same Name!' })]
    const slugs = await Promise.all(ids.map(async (id) => (await load(id)).tournament.slug))
    expect(slugs).toEqual(['same-name', 'same-name-2'])
  })
  it('schedules matches and deletes tournaments', async () => {
    const id = await setup(4)
    const m = await byKey(id, 'W1-1')
    await rpc(keeper, 'save_schedule', { p_tournament_id: id, p_items: [{ id: m.id, scheduled_at: '2027-01-01T01:00:00Z', location: 'Court A' }] })
    expect(await byKey(id, 'W1-1')).toMatchObject({ location: 'Court A', version: m.version })
    await score(id, 'W1-1', 1, 0)
    await rpc(owner, 'delete_tournament', { p_id: id })
    expect(await load(id)).toBeNull()
  })
  it('loads the NYE Bash seed data', async () => {
    const fresh = await createDatabase({ seed: true })
    const data = (await callRpc(fresh, anon, 'list_public')) as any
    expect(data.events[0].name).toBe('NYE Bash')
    expect(data.tournaments).toHaveLength(0)
  })
})
