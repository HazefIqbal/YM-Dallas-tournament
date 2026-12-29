import { Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { autoSchedule, roundName, slotSource } from '@/engine'
import { Button, Card, Empty, Field, Input, Notice, useAction, useFeedback } from '@/components/ui'
import { saveSchedule } from '@/lib/api'
import { downloadCsv } from '@/lib/export'
import { fromInput, teamsById, toInput } from '@/lib/format'
import { brand } from '@/theme/brand'
import type { TabProps } from './TournamentAdmin'

type Slots = Record<string, { at: string; location: string }>

export function ScheduleTab({ data, reload, setDirty }: TabProps) {
  const { tournament: t, event, matches } = data
  const teams = teamsById(data.teams)
  const [slots, setSlots] = useState<Slots>({})
  const [changed, setChanged] = useState(false)
  const [start, setStart] = useState(() => {
    // Part-way through, the games that are left can't start in the past.
    const soon = new Date(Math.ceil(Date.now() / 300_000) * 300_000).toISOString()
    if (matches.some((m) => m.status === 'completed') && (!t.starts_at || t.starts_at < soon)) return toInput(soon)
    return toInput(t.starts_at) || (event?.event_date ? `${event.event_date}T18:00` : '')
  })
  const [length, setLength] = useState(String(t.match_minutes))
  const [rest, setRest] = useState(String(t.rest_minutes))
  const { busy, error, setError, run } = useAction()
  const { toast } = useFeedback()

  useEffect(() => {
    if (!changed) setSlots(Object.fromEntries(matches.map((m) => [m.id, { at: toInput(m.scheduledAt), location: m.location }])))
  }, [changed, matches])
  if (!matches.length) return <Card><Empty title="Nothing to schedule yet">Build the bracket first, then set times here.</Empty></Card>

  const update = (next: Slots) => { setSlots(next); setChanged(true); setDirty(true) }
  const fill = () => {
    setError(null)
    const at = fromInput(start)
    if (!at) return setError('Choose a start time.')
    try {
      // Finished and running games keep the times they already have.
      const open = matches.filter((m) => m.status === 'scheduled' || m.status === 'skipped')
      const planned = autoSchedule(open, { start: Date.parse(at), matchMinutes: Number(length), restMinutes: Number(rest), courts: t.courts.length ? t.courts : [''] })
      const ids = new Map(matches.map((m) => [m.key, m.id]))
      update({ ...slots, ...Object.fromEntries(planned.map((p) => [ids.get(p.key)!, { at: toInput(new Date(p.at).toISOString()), location: p.location }])) })
    } catch (e) { setError((e as Error).message) }
  }
  const save = () => run(async () => {
    await saveSchedule(t.id, matches.map((m) => ({ id: m.id, scheduled_at: fromInput(slots[m.id]?.at ?? ''), location: slots[m.id]?.location ?? '' })))
    await reload()
    setChanged(false)
    setDirty(false)
    toast('Schedule saved')
  })
  return (
    <>
      <Card className="p-5">
        <h2 className="text-xl">Fill in times automatically</h2>
        <p className="mt-1 text-muted">
          {t.courts.length > 1 ? `Runs up to ${t.courts.length} games at once: ${t.courts.join(', ')}.` : `Runs one game at a time${t.courts[0] ? ` on ${t.courts[0]}` : ''}.`} Change courts under Settings.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Field label="First game">{(id) => <Input id={id} type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
          <Field label="Minutes per game">{(id) => <Input id={id} type="number" min={1} max={240} value={length} onChange={(e) => setLength(e.target.value)} />}</Field>
          <Field label="Minutes of rest">{(id) => <Input id={id} type="number" min={0} max={240} value={rest} onChange={(e) => setRest(e.target.value)} />}</Field>
        </div>
        <Button className="mt-4" onClick={fill}>Fill times</Button>
      </Card>
      <div className="mt-8 mb-3 flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-xl">Games</h2><p className="text-sm text-muted">Times are in {brand.timeZone === 'America/Chicago' ? 'Dallas time' : brand.timeZone}.</p></div>
        <Button onClick={() => downloadCsv(data)}><Download className="size-4" aria-hidden />Export</Button>
      </div>
      <datalist id="courts">{t.courts.map((c) => <option key={c} value={c} />)}</datalist>
      <ul className="space-y-2">
        {matches.map((m) => {
          const slot = slots[m.id] ?? { at: '', location: '' }
          const name = (s: 'a' | 'b') => teams.get((s === 'a' ? m.teamA : m.teamB) ?? '')?.name ?? slotSource(m, s, matches)
          const set = (patch: Partial<typeof slot>) => update({ ...slots, [m.id]: { ...slot, ...patch } })
          return (
            <li key={m.id}><Card className="grid items-center gap-3 p-4 md:grid-cols-[1fr_13.5rem_11rem]">
              <div className="min-w-0"><p className="text-sm text-muted">Match {m.number}, {roundName(m, matches)}{m.key === 'F2' && ' (if needed)'}</p><p className="font-semibold">{name('a')} vs {name('b')}</p></div>
              <Input type="datetime-local" aria-label={`Match ${m.number} time`} value={slot.at} onChange={(e) => set({ at: e.target.value })} />
              <Input list="courts" aria-label={`Match ${m.number} location`} placeholder="Court or field" maxLength={60} value={slot.location} onChange={(e) => set({ location: e.target.value })} />
            </Card></li>
          )
        })}
      </ul>
      {error && <div className="mt-4"><Notice>{error}</Notice></div>}
      {changed && (
        <div className="sticky bottom-0 -mx-4 mt-4 flex gap-2 border-t bg-page px-4 py-3 sm:mx-0 sm:justify-end sm:px-0">
          <Button className="flex-1 sm:flex-none" onClick={() => { setChanged(false); setDirty(false) }}>Discard</Button>
          <Button variant="primary" busy={busy} className="flex-1 sm:flex-none" onClick={save}>Save schedule</Button>
        </div>
      )}
    </>
  )
}
