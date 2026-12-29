import { Pencil, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { generateBracket, isKnockout } from '@/engine'
import { MatchRow } from '@/components/MatchRow'
import { Button, Card, Empty, Notice, useAction, useFeedback } from '@/components/ui'
import { GamesView } from '@/features/bracket/Groups'
import { MatchList } from '@/features/bracket/MatchList'
import { asPreview, buildBracket, clearBracket, minTeams, saveBracket } from '@/lib/api'
import { byUrgency, teamsById } from '@/lib/format'
import type { Tournament } from '@/lib/types'
import { AddGameSheet, EditGameSheet, estimate, RedrawSheet } from './ChangeGames'
import type { TabProps } from './TournamentAdmin'

const describe = (t: Tournament, teams: number) => {
  if (t.format === 'double') return `Double elimination${t.bracket_reset ? ', with a deciding final if needed' : ''}`
  if (t.format === 'single') return `Single elimination${t.third_place && teams >= 4 ? ', with a third-place game' : ''}`
  return `${t.group_count} group${t.group_count === 1 ? '' : 's'} with up to ${t.group_games} game${t.group_games === 1 ? '' : 's'} per team, then playoffs`
}

export function BracketTab({ data, reload }: TabProps) {
  const { tournament: t, teams, matches } = data
  const { busy, error, run } = useAction()
  const { confirm, toast } = useFeedback()
  const [sheet, setSheet] = useState<{ type: 'redraw' } | { type: 'add' } | { type: 'edit'; id: string } | null>(null)
  const min = minTeams(t)
  const enough = teams.length >= min
  const draft = useMemo(() => (matches.length || !enough ? null : buildBracket(data)), [data, matches.length, enough])
  const format = describe(t, teams.length)

  if (!enough && !matches.length) return <Card><Empty title={`Add at least ${min} teams`}>{format} needs {min} or more. There {teams.length === 1 ? 'is 1' : `are ${teams.length}`} so far.</Empty></Card>
  const started = matches.some((m) => m.status === 'in_progress' || m.status === 'completed')
  const clear = async () => {
    const ok = await confirm({
      title: started ? 'Delete the bracket and all results?' : 'Clear the bracket?', danger: true, confirm: started ? 'Delete results' : 'Clear bracket',
      body: started ? 'Every score in this tournament will be deleted. The log keeps a record, but the bracket cannot be restored.' : 'No games have been played. The schedule will be cleared too.',
    })
    if (ok) await run(async () => { await clearBracket(t); await reload(); toast('Bracket cleared') })
  }

  if (draft) {
    // The playoffs are drawn later, but their games count towards how long everything takes.
    const count = Math.min(t.playoff_teams, teams.length)
    const playoffs = t.format === 'groups'
      ? generateBracket(Array.from({ length: count }, (_, i) => `place-${i}`), { format: 'single', thirdPlace: t.third_place, bracketReset: false })
          .map((m) => ({ ...m, teamA: null, teamB: null, number: m.number + draft.length }))
      : []
    const preview = asPreview(draft)
    const label = new Map(draft.filter((m) => m.bracket === 'G').flatMap((m) => [[m.teamA, m.key[1]!], [m.teamB, m.key[1]!]] as const))
    const previewData = { ...data, matches: preview, teams: teams.map((x) => ({ ...x, group_label: label.get(x.id) ?? null })) }
    return (
      <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl">Preview</h2>
            <p className="text-muted">{format}.</p>
            <p className="mt-1 font-semibold">
              {playoffs.length ? `${draft.length} group games and ${playoffs.length} playoff game${playoffs.length === 1 ? '' : 's'} for ${count} teams` : `${draft.length} games${t.format === 'double' && t.bracket_reset ? ' at most' : ''}`}, about {estimate(t, [...draft, ...playoffs])}
            </p>
            <p className="text-sm text-muted">Based on {t.match_minutes}-minute games with {t.rest_minutes} minutes of rest on {t.courts.length || 1} court{t.courts.length > 1 ? 's' : ''}.</p>
          </div>
          <Button variant="primary" busy={busy} onClick={() => run(async () => { await saveBracket(t, draft); await reload(); toast('Bracket saved') })}>{t.format === 'groups' ? 'Use these groups' : 'Use this bracket'}</Button>
        </div>
        <div className="mb-4"><Notice tone="info">This is not saved yet. Change the order under Teams, or the format and number of games under Settings.</Notice></div>
        {error && <div className="mb-4"><Notice>{error}</Notice></div>}
        <GamesView data={previewData} />
        {t.format === 'groups' && <div className="mt-8"><h2 className="mb-3 text-xl">Group games</h2><MatchList data={previewData} /></div>}
      </>
    )
  }

  const groupStage = !matches.some(isKnockout)
  const open = matches.filter((m) => m.status === 'scheduled')
  const editable = open.filter((m) => m.teamA || m.teamB).sort(byUrgency)
  const groupsDone = groupStage && !open.length && !matches.some((m) => m.status === 'in_progress')
  const canRedraw = t.status !== 'completed' && !t.archived && matches.some((m) => m.status === 'completed')
  const names = teamsById(teams)
  const editing = sheet?.type === 'edit' ? matches.find((m) => m.id === sheet.id && m.status === 'scheduled') : undefined
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl">{groupStage ? 'Group stage' : 'Bracket'}</h2>
          <p className="text-muted">{format}. {open.length ? `${open.length} game${open.length === 1 ? '' : 's'} left, about ${estimate(t, open)}.` : 'No games left to play.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRedraw && <Button variant={groupStage ? 'primary' : 'secondary'} onClick={() => setSheet({ type: 'redraw' })}>{groupStage ? 'Set up playoffs' : 'Redraw remaining games'}</Button>}
          <Button variant="danger" busy={busy} onClick={clear}>{started ? 'Delete bracket' : 'Clear bracket'}</Button>
        </div>
      </div>
      {groupStage && canRedraw && <div className="mb-4"><Notice tone="info">{groupsDone ? 'All group games are finished. Set up the playoffs next.' : 'Short on time? You can set up the playoffs now. Group games that have not been played are dropped.'}</Notice></div>}
      {error && <div className="mb-4"><Notice>{error}</Notice></div>}
      <GamesView data={data} />
      {!t.archived && t.status !== 'completed' && (editable.length > 0 || groupStage) && (
        <section className="mt-10 border-t pt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-xl">Change a game</h2><p className="text-muted">Choose a game that has not started to change who plays{groupStage && ', or to remove it'}.</p></div>
            {groupStage && <Button onClick={() => setSheet({ type: 'add' })}><Plus className="size-4" aria-hidden />Add a game</Button>}
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {editable.map((m) => (
              <li key={m.id}><button type="button" aria-label={`Change match ${m.number}`} className="relative block w-full rounded-card transition active:scale-[0.99]" onClick={() => setSheet({ type: 'edit', id: m.id })}>
                <MatchRow match={m} all={matches} teams={names} /><Pencil className="absolute right-4 bottom-4 size-4 text-accent" aria-hidden />
              </button></li>
            ))}
          </ul>
        </section>
      )}
      {sheet?.type === 'redraw' && <RedrawSheet data={data} reload={reload} onClose={() => setSheet(null)} />}
      {sheet?.type === 'add' && <AddGameSheet data={data} reload={reload} onClose={() => setSheet(null)} />}
      {editing && <EditGameSheet key={editing.id} match={editing} data={data} reload={reload} onClose={() => setSheet(null)} />}
    </>
  )
}
