import { Check, Minus, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { decideWinner, isKnockout, roundName, type Slot } from '@/engine'
import { TeamBadge } from '@/components/TeamBadge'
import { Button, cx, IconButton, Notice, Sheet, useFeedback } from '@/components/ui'
import { ApiError, messageOf, scoreMatch, type ScoreUpdate } from '@/lib/api'
import type { AffectedMatch, Match, Team, TournamentData } from '@/lib/types'

interface Draft { a: number; b: number; tieA: number | null; tieB: number | null; designated: Slot | null }
const draftOf = (m: Match): Draft => ({
  a: m.scoreA ?? 0, b: m.scoreB ?? 0, tieA: m.tiebreakA, tieB: m.tiebreakB,
  designated: m.winnerId && m.scoreA === m.scoreB && m.tiebreakA === null ? (m.winnerId === m.teamA ? 'a' : 'b') : null,
})
const clamp = (n: number) => Math.min(999, Math.max(0, Math.trunc(n) || 0))

/**
 * Score one match. While a game is in progress every tap saves by itself, one request at a
 * time, so nothing is lost if the phone is put away. Finished games need an explicit save.
 */
export function ScoreSheet({ match, data, reload, onClose }: { match: Match; data: TournamentData; reload: () => Promise<void>; onClose: () => void }) {
  const [current, setCurrent] = useState(match)
  const [draft, setDraft] = useState(() => draftOf(match))
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [error, setError] = useState<{ message: string; code: string } | null>(null)
  const [affected, setAffected] = useState<{ list: AffectedMatch[]; retry: () => void } | null>(null)
  const { toast, confirm } = useFeedback()

  const latest = useRef(draft)
  const version = useRef(match.version)
  const status = useRef(match.status)
  const dirty = useRef(false)
  const running = useRef<Promise<boolean> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const accept = (m: Match) => {
    version.current = m.version
    status.current = m.status
    setCurrent(m)
  }
  const fail = (e: unknown) => {
    setState('idle')
    setError({ message: messageOf(e), code: e instanceof ApiError ? e.code : 'UNKNOWN' })
  }

  // Take changes made on another device, unless there are local edits to protect.
  useEffect(() => {
    if (match.version <= version.current || dirty.current || running.current) return
    accept(match)
    latest.current = draftOf(match)
    setDraft(latest.current)
  }, [match])

  const flush = (): Promise<boolean> => {
    clearTimeout(timer.current)
    if (running.current) return running.current
    running.current = (async () => {
      while (dirty.current) {
        dirty.current = false
        setState('saving')
        try {
          const r = await scoreMatch({ matchId: match.id, version: version.current, status: 'in_progress', scoreA: latest.current.a, scoreB: latest.current.b })
          if (r.ok) accept(r.match)
          setError(null)
          setState('saved')
        } catch (e) {
          dirty.current = true
          fail(e)
          return false
        }
      }
      return true
    })().finally(() => { running.current = null })
    return running.current
  }
  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden' && dirty.current && status.current === 'in_progress') void flushRef.current() }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      if (dirty.current && status.current === 'in_progress') void flushRef.current()
    }
  }, [])

  const change = (patch: Partial<Draft>) => {
    const next = { ...latest.current, ...patch }
    if (next.a !== next.b) Object.assign(next, { tieA: null, tieB: null, designated: null })
    latest.current = next
    setDraft(next)
    if (status.current !== 'in_progress') { dirty.current = status.current === 'completed'; return }
    // Tiebreakers are only recorded with the final result.
    if ('a' in patch || 'b' in patch) {
      dirty.current = true
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), 500)
    }
  }

  const submit = async (next: ScoreUpdate['status'], message: string, close: boolean, confirmed = false) => {
    clearTimeout(timer.current)
    if (running.current) await running.current
    const hadEdits = dirty.current
    dirty.current = false
    setState('saving')
    setError(null)
    setAffected(null)
    const d = latest.current
    try {
      const r = await scoreMatch({
        matchId: match.id, version: version.current, status: next, scoreA: d.a, scoreB: d.b,
        tiebreakA: d.tieA, tiebreakB: d.tieB, winnerSlot: d.designated, confirm: confirmed,
      })
      if (!r.ok) {
        dirty.current = hadEdits
        setState('idle')
        setAffected({ list: r.affected, retry: () => void submit(next, message, close, true) })
        return
      }
      accept(r.match)
      if (next !== 'completed') { latest.current = draftOf(r.match); setDraft(latest.current) }
      setState('saved')
      toast(message)
      void reload()
      if (close) onClose()
    } catch (e) {
      dirty.current = hadEdits
      fail(e)
    }
  }
  const loadLatest = async () => {
    dirty.current = false
    version.current = -1 // accept whatever arrives next
    setError(null)
    await reload()
  }
  const close = async () => {
    if (status.current === 'in_progress' && dirty.current) {
      if (!(await flush()) && !(await confirm({ title: 'Close without saving?', body: 'The last score change has not been saved.', confirm: 'Close anyway', danger: true }))) return
      dirty.current = false
    } else if (status.current === 'completed' && dirty.current) {
      if (!(await confirm({ title: 'Discard this correction?', body: 'The original score stays as it was.', confirm: 'Discard', danger: true }))) return
      dirty.current = false
    }
    void reload()
    onClose()
  }

  const team = (id: string | null) => data.teams.find((t) => t.id === id) as Team
  const a = team(current.teamA)
  const b = team(current.teamB)
  if (!a || !b) return null
  const sport = data.tournament.sport
  const steps = sport === 'basketball' ? [1, 2, 3] : [1]
  const live = current.status === 'in_progress'
  const done = current.status === 'completed'
  const tied = draft.a === draft.b
  const winner = decideWinner({ scoreA: draft.a, scoreB: draft.b, tiebreakA: draft.tieA, tiebreakB: draft.tieB, designated: draft.designated })
  // Group games can end level; every other game needs a winner.
  const draw = tied && current.bracket === 'G'
  const playoffsDrawn = current.bracket === 'G' && data.matches.some(isKnockout)
  const busy = state === 'saving'
  const winnerName = winner ? (winner === 'a' ? a.name : b.name) : null

  return (
    <Sheet title={`Match ${current.number}, ${roundName(current, data.matches)}`} onClose={() => void close()}>
      {current.status === 'scheduled' ? (
        <>
          <p className="text-center text-2xl font-bold">{a.name} <span className="font-medium text-muted">vs</span> {b.name}</p>
          {error && <div className="mt-4"><ErrorNotice error={error} onReload={loadLatest} /></div>}
          <Button variant="primary" busy={busy} className="mt-6 min-h-14 w-full text-lg" onClick={() => void submit('in_progress', 'Game started', false)}>Start game</Button>
          <p className="mt-3 text-center text-sm text-muted">Scores save as you tap once the game starts.</p>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <ScoreInput team={a} value={draft.a} steps={steps} won={done && winner === 'a'} onChange={(n) => change({ a: n })} />
            <ScoreInput team={b} value={draft.b} steps={steps} won={done && winner === 'b'} onChange={(n) => change({ b: n })} />
          </div>
          <p role="status" className="mt-3 min-h-5 text-center text-sm text-muted">
            {live && !error && (busy ? 'Saving…' : state === 'saved' ? <span className="inline-flex items-center gap-1"><Check className="size-4" aria-hidden />Saved</span> : 'Each tap saves automatically')}
            {done && `This game is final. Changes here are corrections.${playoffsDrawn ? ' The playoffs are already drawn and will not change.' : ''}`}
          </p>
          {tied && !draw && <Tiebreaker a={a} b={b} draft={draft} change={change} soccer={sport === 'soccer'} />}
          {error && <div className="mt-4"><ErrorNotice error={error} onReload={loadLatest} onRetry={live && dirty.current ? () => void flush() : undefined} /></div>}
          {affected ? (
            <div role="alert" className="mt-5 rounded-card border border-danger/50 p-4">
              <h3 className="font-sans text-base font-bold tracking-normal text-danger">This changes games that were already played</h3>
              <p className="mt-1 text-sm">The wrong team advanced, so these results will be cleared and must be played or entered again:</p>
              <ul className="mt-2 space-y-1 text-sm font-semibold">
                {affected.list.map((m) => <li key={m.number}>Match {m.number}: {m.team_a} {m.score_a}–{m.score_b} {m.team_b}</li>)}
              </ul>
              <div className="mt-4 flex gap-2">
                <Button className="flex-1" onClick={() => setAffected(null)}>Keep as is</Button>
                <Button variant="danger" className="flex-1" onClick={affected.retry}>Clear and correct</Button>
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-2">
              <Button variant="primary" busy={busy && !live} disabled={!winner && !draw} className="min-h-14 w-full text-lg"
                onClick={() => void submit('completed', done ? 'Correction saved' : draw ? 'Final: draw' : `Final: ${winnerName} wins`, true)}>
                {done ? 'Save correction' : draw ? 'Finish: draw' : winnerName ? `Finish: ${winnerName} wins` : 'Finish game'}
              </Button>
              {done
                ? <Button className="w-full" onClick={() => void submit('in_progress', 'Game reopened', false)}>Reopen game</Button>
                : <Button variant="quiet" className="w-full" onClick={() => void submit('scheduled', 'Game reset', true)}>Reset to not started</Button>}
            </div>
          )}
        </>
      )}
    </Sheet>
  )
}

function ErrorNotice({ error, onReload, onRetry }: { error: { message: string; code: string }; onReload: () => void; onRetry?: () => void }) {
  const stale = error.code === 'CONFLICT' || error.code === 'NOT_FOUND'
  return <Notice action={stale ? <Button onClick={onReload}>Load latest</Button> : onRetry && <Button onClick={onRetry}>Save again</Button>}>{error.message}</Notice>
}

function ScoreInput({ team, value, steps, won, onChange }: { team: Team; value: number; steps: number[]; won: boolean; onChange: (n: number) => void }) {
  return (
    <div className={cx('rounded-card border p-3 text-center', won && 'border-accent bg-accent-soft')}>
      <div className="flex min-h-12 items-center justify-center gap-2 font-semibold"><TeamBadge team={team} /><span className="line-clamp-2 min-w-0 break-words">{team.name}</span></div>
      <input aria-label={`${team.name} score`} inputMode="numeric" pattern="[0-9]*" value={value} onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(clamp(Number(e.target.value.replace(/\D/g, ''))))}
        className="score w-full rounded-control bg-transparent text-center text-7xl" />
      <div className="mt-1 flex gap-1.5">
        {steps.map((s) => (
          <button key={s} type="button" aria-label={`Add ${s} for ${team.name}`} onClick={() => onChange(clamp(value + s))}
            className="flex min-h-14 flex-1 items-center justify-center rounded-control bg-accent text-lg font-bold text-on-accent transition active:scale-95">
            {steps.length === 1 ? <Plus className="size-7" aria-hidden /> : `+${s}`}
          </button>
        ))}
      </div>
      <IconButton label={`Take 1 from ${team.name}`} disabled={value === 0} onClick={() => onChange(clamp(value - 1))} className="mt-1.5 w-full bg-raised"><Minus className="size-5" /></IconButton>
    </div>
  )
}

function Tiebreaker({ a, b, draft, change, soccer }: { a: Team; b: Team; draft: Draft; change: (d: Partial<Draft>) => void; soccer: boolean }) {
  const num = (v: string) => (v === '' ? null : clamp(Number(v.replace(/\D/g, ''))))
  const pick = (slot: Slot, team: Team) => (
    <button type="button" aria-pressed={draft.designated === slot} onClick={() => change({ designated: draft.designated === slot ? null : slot, tieA: null, tieB: null })}
      className={cx('min-h-11 flex-1 truncate rounded-control border px-3 font-semibold', draft.designated === slot && 'border-accent bg-accent text-on-accent')}>{team.name}</button>
  )
  return (
    <div className="mt-4 rounded-card bg-raised p-4">
      <p className="font-semibold">Tied. To finish, a winner is needed.</p>
      {soccer && (
        <div className="mt-3 flex items-end gap-3">
          {([['tieA', a], ['tieB', b]] as const).map(([key, team]) => (
            <label key={key} className="min-w-0 flex-1 text-sm"><span className="block truncate text-muted">{team.name} penalties</span>
              <input inputMode="numeric" value={draft[key] ?? ''} onChange={(e) => change({ [key]: num(e.target.value), designated: null })} className="score mt-1 min-h-12 w-full rounded-control border bg-surface text-center text-2xl" />
            </label>
          ))}
        </div>
      )}
      <p className="mt-3 mb-2 text-sm text-muted">{soccer ? 'Or choose the winner without a shootout score:' : 'Add the overtime points above, or choose the winner:'}</p>
      <div className="flex gap-2">{pick('a', a)}{pick('b', b)}</div>
    </div>
  )
}
