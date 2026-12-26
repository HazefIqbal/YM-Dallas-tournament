import { useMemo } from 'react'
import { MIN_TEAMS } from '@/engine'
import { Button, Card, Empty, Notice, useAction, useFeedback } from '@/components/ui'
import { BracketExplorer } from '@/features/bracket/Bracket'
import { asPreview, buildBracket, clearBracket, saveBracket } from '@/lib/api'
import type { TabProps } from './TournamentAdmin'

export function BracketTab({ data, reload }: TabProps) {
  const { tournament: t, teams, matches } = data
  const { busy, error, run } = useAction()
  const { confirm, toast } = useFeedback()
  const enough = teams.length >= MIN_TEAMS[t.format]
  const draft = useMemo(() => (matches.length || !enough ? null : buildBracket(data)), [data, matches.length, enough])
  const started = matches.some((m) => m.status === 'in_progress' || m.status === 'completed')
  const format = t.format === 'double'
    ? `Double elimination${t.bracket_reset ? ', with a deciding final if needed' : ''}`
    : `Single elimination${t.third_place && teams.length >= 4 ? ', with a third-place game' : ''}`

  if (!enough) return <Card><Empty title={`Add at least ${MIN_TEAMS[t.format]} teams`}>{format} needs {MIN_TEAMS[t.format]} or more. There {teams.length === 1 ? 'is 1' : `are ${teams.length}`} so far.</Empty></Card>
  const clear = async () => {
    const ok = await confirm({
      title: started ? 'Delete the bracket and all results?' : 'Clear the bracket?', danger: true, confirm: started ? 'Delete results' : 'Clear bracket',
      body: started ? 'Every score in this tournament will be deleted. The log keeps a record, but the bracket cannot be restored.' : 'No games have been played. The schedule will be cleared too.',
    })
    if (ok) await run(async () => { await clearBracket(t); await reload(); toast('Bracket cleared') })
  }
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-xl">{draft ? 'Preview' : 'Bracket'}</h2><p className="text-muted">{format}. {(draft ?? matches).length} games{t.format === 'double' && t.bracket_reset ? ' at most' : ''}.</p></div>
        {draft
          ? <Button variant="primary" busy={busy} onClick={() => run(async () => { await saveBracket(t, draft); await reload(); toast('Bracket saved') })}>Use this bracket</Button>
          : <Button variant="danger" busy={busy} onClick={clear}>{started ? 'Delete bracket' : 'Clear bracket'}</Button>}
      </div>
      {draft && <div className="mb-4"><Notice tone="info">This is not saved yet. Change the order under Teams, or the format under Settings.</Notice></div>}
      {error && <div className="mb-4"><Notice>{error}</Notice></div>}
      <BracketExplorer matches={draft ? asPreview(draft) : matches} teams={teams} />
    </>
  )
}
