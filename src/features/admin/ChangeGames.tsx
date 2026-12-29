import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { generateBracket, isKnockout, qualifiers, roundName, standings, totalMinutes, type Slot } from '@/engine'
import { Button, Checkbox, Field, IconButton, Notice, Select, Sheet, useAction, useFeedback } from '@/components/ui'
import { addGroupGame, changeMatchTeam, redrawBracket, removeGroupGame } from '@/lib/api'
import { duration, teamsById } from '@/lib/format'
import type { Match, Tournament, TournamentData } from '@/lib/types'

interface Props { data: TournamentData; reload: () => Promise<void>; onClose: () => void }

const timing = (t: Tournament) => ({ matchMinutes: t.match_minutes, restMinutes: t.rest_minutes, courts: t.courts.length ? t.courts : [''] })
export const estimate = (t: Tournament, matches: Parameters<typeof totalMinutes>[0]) => duration(totalMinutes(matches, timing(t)))

/** Teams that can still win, best first: planned qualifiers from the groups, or everyone left in the bracket. */
function suggested({ tournament: t, teams, matches }: TournamentData): string[] {
  if (!matches.some(isKnockout)) return qualifiers(standings(teams, matches), Math.min(t.playoff_teams, teams.length))
  const left = new Set(matches.filter((m) => isKnockout(m) && m.bracket !== 'T' && m.status === 'scheduled').flatMap((m) => [m.teamA, m.teamB]))
  const losses = (id: string) => matches.filter((m) => m.bracket !== 'G' && m.status === 'completed' && (m.teamA === id || m.teamB === id) && m.winnerId !== id).length
  return teams.filter((x) => left.has(x.id)).sort((x, y) => losses(x.id) - losses(y.id) || x.seed - y.seed).map((x) => x.id)
}

/** Draw the playoffs, or replace whatever is left of a bracket with a shorter one. */
export function RedrawSheet({ data, reload, onClose }: Props) {
  // Work from what was on screen when this opened; the database refuses the draw if a result came in since.
  const [base] = useState(data)
  const { tournament: t, teams, matches } = base
  const names = teamsById(teams)
  const [picked, setPicked] = useState(() => suggested(base))
  const [third, setThird] = useState(t.third_place)
  const { busy, error, run } = useAction()
  const { toast } = useFeedback()
  const playoffs = !matches.some(isKnockout)
  const live = data.matches.some((m) => m.status === 'in_progress')
  const done = matches.filter((m) => m.status === 'completed').length
  const dropped = matches.filter((m) => m.status === 'scheduled').length
  const draft = useMemo(
    () => (picked.length < 2 ? null : generateBracket(picked, { format: 'single', thirdPlace: third, bracketReset: false })),
    [picked, third],
  )
  const name = (id: string) => names.get(id)?.name ?? ''
  const move = (from: number, to: number) => {
    const next = [...picked]
    next.splice(to, 0, ...next.splice(from, 1))
    setPicked(next)
  }
  const first = draft?.filter((m) => m.teamA && m.teamB) ?? []
  const byes = draft ? picked.filter((id) => !first.some((m) => m.teamA === id || m.teamB === id)) : []
  const save = () => run(async () => {
    await redrawBracket(t, done, draft!)
    await reload()
    toast(playoffs ? 'Playoffs drawn' : 'Bracket redrawn')
    onClose()
  })
  return (
    <Sheet wide title={playoffs ? 'Set up playoffs' : 'Redraw the remaining games'} onClose={onClose}>
      <p className="text-muted">{playoffs ? 'The best teams from the groups are listed in order.' : 'Teams still in the running are listed, fewest losses first.'} One loss and a team is out. Fewer teams finish sooner.</p>
      <h3 className="mt-5 mb-2 font-sans text-base font-bold tracking-normal">Teams in the bracket ({picked.length})</h3>
      <ol className="space-y-1.5">
        {picked.map((id, i) => (
          <li key={id} className="flex items-center gap-1 rounded-control border pl-3">
            <span className="w-6 text-muted tabular-nums">{i + 1}</span><span className="min-w-0 flex-1 truncate font-semibold">{name(id)}</span>
            <IconButton label={`Move ${name(id)} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="size-5" /></IconButton>
            <IconButton label={`Move ${name(id)} down`} disabled={i === picked.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="size-5" /></IconButton>
            <IconButton label={`Leave out ${name(id)}`} onClick={() => setPicked(picked.filter((x) => x !== id))}><X className="size-5" /></IconButton>
          </li>
        ))}
      </ol>
      {picked.length < teams.length && <>
        <h3 className="mt-5 mb-2 font-sans text-base font-bold tracking-normal">Left out</h3>
        <div className="flex flex-wrap gap-2">
          {teams.filter((x) => !picked.includes(x.id)).map((x) => <Button key={x.id} aria-label={`Add ${x.name}`} className="max-w-full" onClick={() => setPicked([...picked, x.id])}><Plus className="size-4 shrink-0" aria-hidden /><span className="truncate">{x.name}</span></Button>)}
        </div>
      </>}
      {picked.length >= 4 && <div className="mt-3"><Checkbox label="Third-place game" checked={third} onChange={(e) => setThird(e.target.checked)} /></div>}
      {draft ? (
        <div className="mt-4 rounded-card bg-raised p-4">
          <p className="font-semibold">{draft.length} game{draft.length === 1 ? '' : 's'}, about {estimate(t, draft)}</p>
          <ul className="mt-2 space-y-1 text-[0.9375rem]">
            {first.map((m) => <li key={m.key}>{name(m.teamA!)} vs {name(m.teamB!)}</li>)}
          </ul>
          {byes.length > 0 && <p className="mt-2 text-sm text-muted">Straight to the next round: {byes.map(name).join(', ')}</p>}
        </div>
      ) : <div className="mt-4"><Notice tone="info">Choose at least two teams.</Notice></div>}
      <p className="mt-4 text-sm">
        {done} finished game{done === 1 ? ' and its score is' : 's and their scores are'} kept.{' '}
        {dropped > 0 && <strong>{dropped} unplayed game{dropped === 1 ? '' : 's'} will be removed, with {dropped === 1 ? 'its time' : 'their times'}. This cannot be undone.</strong>}
      </p>
      {live && <div className="mt-4"><Notice tone="info">A game is being played. Finish or reset it before drawing.</Notice></div>}
      {error && <div className="mt-4"><Notice>{error}{error.startsWith('Another result') && ' Close this and open it again to see the update.'}</Notice></div>}
      <Button variant="primary" busy={busy} disabled={!draft || live} className="mt-4 min-h-14 w-full text-lg" onClick={save}>{playoffs ? 'Draw playoffs' : 'Redraw bracket'}</Button>
    </Sheet>
  )
}

/** Change who plays in one game that has not started. */
export function EditGameSheet({ match: m, data, reload, onClose }: Props & { match: Match }) {
  const names = teamsById(data.teams)
  const [slot, setSlot] = useState<Slot>(m.teamA ? 'a' : 'b')
  const [next, setNext] = useState('')
  const { busy, error, run } = useAction()
  const { toast, confirm } = useFeedback()
  const group = m.bracket === 'G'
  const current = names.get((slot === 'a' ? m.teamA : m.teamB) ?? '')
  const placeOf = (id: string) => data.matches.find((x) => isKnockout(x) && (x.status === 'scheduled' || x.status === 'in_progress') && (x.teamA === id || x.teamB === id))
  const choices = data.teams.filter((x) => {
    if (x.id === m.teamA || x.id === m.teamB) return false
    if (group) return x.group_label === current?.group_label
    const at = placeOf(x.id)
    return !at || (at.status === 'scheduled' && at.bracket === m.bracket)
  })
  const other = !group && next ? placeOf(next) : undefined
  const save = () => run(async () => { await changeMatchTeam(m, slot, next); await reload(); toast('Teams changed'); onClose() })
  const remove = async () => {
    if (!(await confirm({ title: `Remove match ${m.number}?`, body: 'This game will not be played. The standings still work when teams have played a different number of games.', confirm: 'Remove game', danger: true }))) return
    await run(async () => { await removeGroupGame(m); await reload(); toast('Game removed'); onClose() })
  }
  return (
    <Sheet title={`Change match ${m.number}, ${roundName(m, data.matches)}`} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Take out">{(id) => (
          <Select id={id} value={slot} onChange={(e) => { setSlot(e.target.value as Slot); setNext('') }}>
            {m.teamA && <option value="a">{names.get(m.teamA)?.name}</option>}
            {m.teamB && <option value="b">{names.get(m.teamB)?.name}</option>}
          </Select>
        )}</Field>
        <Field label="Put in">{(id) => (
          <Select id={id} value={next} onChange={(e) => setNext(e.target.value)}>
            <option value="">Choose a team</option>
            {choices.map((x) => <option key={x.id} value={x.id}>{x.name}{!group && !placeOf(x.id) ? ' (out)' : ''}</option>)}
          </Select>
        )}</Field>
      </div>
      {next && current && <p className="mt-4">
        {group ? <>Only this game changes.</>
          : other ? <><strong>{current.name}</strong> and <strong>{names.get(next)?.name}</strong> trade places. {current.name} moves to match {other.number}.</>
            : <><strong>{names.get(next)?.name}</strong> comes back in, and <strong>{current.name}</strong> is out of the tournament.</>}
      </p>}
      {error && <div className="mt-4"><Notice>{error}</Notice></div>}
      <Button variant="primary" busy={busy} disabled={!next} className="mt-5 w-full" onClick={save}>Change teams</Button>
      {group && <Button variant="danger" disabled={busy} className="mt-2 w-full" onClick={remove}>Remove this game</Button>}
    </Sheet>
  )
}

export function AddGameSheet({ data, reload, onClose }: Props) {
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const { busy, error, run } = useAction()
  const { toast } = useFeedback()
  const group = data.teams.find((x) => x.id === a)?.group_label
  return (
    <Sheet title="Add a group game" onClose={onClose}>
      <div className="space-y-4">
        <Field label="First team">{(id) => <Select id={id} value={a} onChange={(e) => { setA(e.target.value); setB('') }}><option value="">Choose a team</option>{data.teams.map((x) => <option key={x.id} value={x.id}>{x.name} (Group {x.group_label})</option>)}</Select>}</Field>
        <Field label="Second team" hint="From the same group.">{(id) => <Select id={id} disabled={!a} value={b} onChange={(e) => setB(e.target.value)}><option value="">Choose a team</option>{data.teams.filter((x) => x.id !== a && x.group_label === group).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}</Field>
      </div>
      {error && <div className="mt-4"><Notice>{error}</Notice></div>}
      <Button variant="primary" busy={busy} disabled={!a || !b} className="mt-5 w-full" onClick={() => run(async () => { await addGroupGame(data.tournament, a, b); await reload(); toast('Game added'); onClose() })}>Add game</Button>
    </Sheet>
  )
}
