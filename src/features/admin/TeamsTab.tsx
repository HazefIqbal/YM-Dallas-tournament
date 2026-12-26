import { ArrowDown, ArrowUp, ImagePlus, Shuffle, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { MAX_TEAMS, shuffle } from '@/engine'
import { Button, Card, IconButton, Input, Notice, Sheet, Textarea, useAction, useFeedback } from '@/components/ui'
import { saveTeams, type TeamDraft } from '@/lib/api'
import { shrinkImage } from '@/lib/image'
import type { TabProps } from './TournamentAdmin'

type Row = TeamDraft & { rowKey: string }
let counter = 0
const row = (t: TeamDraft): Row => ({ ...t, rowKey: t.id ?? `new-${++counter}` })

export function TeamsTab({ data, reload, setDirty }: TabProps) {
  const { tournament, teams, matches } = data
  const [rows, setRows] = useState<Row[]>(() => teams.map((t) => row({ id: t.id, name: t.name, color: t.color, logo: t.logo })))
  const [changed, setChanged] = useState(false)
  const [bulk, setBulk] = useState(false)
  // The version these edits are based on, so a change by someone else is detected on save.
  const base = useRef(tournament)
  const { busy, error, setError, run } = useAction()
  const { confirm, toast } = useFeedback()
  const locked = matches.some((m) => m.status === 'in_progress' || m.status === 'completed')

  useEffect(() => {
    if (changed) return
    base.current = tournament
    setRows(teams.map((t) => row({ id: t.id, name: t.name, color: t.color, logo: t.logo })))
  }, [changed, tournament, teams])
  const update = (next: Row[]) => { setRows(next); setChanged(true); setDirty(true) }
  const edit = (key: string, patch: Partial<TeamDraft>) => update(rows.map((r) => (r.rowKey === key ? { ...r, ...patch } : r)))
  const move = (from: number, to: number) => {
    const next = [...rows]
    next.splice(to, 0, ...next.splice(from, 1))
    update(next)
  }
  const discard = () => { setChanged(false); setDirty(false); setError(null) }
  const structural = rows.length !== teams.length || rows.some((r, i) => r.id !== teams[i]?.id)
  const save = async () => {
    if (structural && matches.length && !(await confirm({ title: 'Save and redraw the bracket?', body: 'The teams or seeds changed, so the current bracket and its schedule will be removed. No games have been played. You can build a new bracket next.', confirm: 'Save teams' }))) return
    await run(async () => {
      await saveTeams(base.current, rows.map(({ id, name, color, logo }) => ({ id, name: name.trim(), color, logo })))
      await reload()
      discard()
      toast('Teams saved')
    })
  }

  return (
    <>
      {locked && <div className="mb-4"><Notice tone="info">Games have started, so the teams and seeds are locked. You can still change names, colors and logos.</Notice></div>}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">{rows.length} team{rows.length === 1 ? '' : 's'}. Seed 1 is the strongest and gets the first bye.</p>
        {!locked && <div className="flex flex-wrap gap-2">
          <Button disabled={rows.length < 2} onClick={() => update(shuffle(rows))}><Shuffle className="size-4" aria-hidden />Randomize seeds</Button>
          <Button onClick={() => setBulk(true)}>Paste a list</Button>
        </div>}
      </div>
      {rows.length > 0 && <ol className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.rowKey}>
            <Card className="flex flex-wrap items-center gap-x-1 gap-y-2 p-2 sm:flex-nowrap">
              <span className="w-8 shrink-0 text-center font-semibold text-muted tabular-nums">{i + 1}</span>
              <Input aria-label={`Seed ${i + 1} name`} value={r.name} maxLength={40} onChange={(e) => edit(r.rowKey, { name: e.target.value })} className="min-w-40 flex-1" />
              <div className="flex w-full items-center justify-end sm:w-auto">
                <LogoPicker name={r.name} logo={r.logo} onChange={(logo) => edit(r.rowKey, { logo })} onError={setError} />
                <ColorPicker name={r.name} color={r.color} onChange={(color) => edit(r.rowKey, { color })} />
                {!locked && <>
                  <IconButton label={`Move ${r.name || 'team'} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="size-5" /></IconButton>
                  <IconButton label={`Move ${r.name || 'team'} down`} disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="size-5" /></IconButton>
                  <IconButton label={`Remove ${r.name || 'team'}`} onClick={() => update(rows.filter((x) => x.rowKey !== r.rowKey))} className="text-danger"><Trash2 className="size-5" /></IconButton>
                </>}
              </div>
            </Card>
          </li>
        ))}
      </ol>}
      {!locked && <Button className="mt-3 w-full border-dashed" disabled={rows.length >= MAX_TEAMS} onClick={() => update([...rows, row({ id: null, name: '', color: null, logo: null })])}>Add a team</Button>}
      {error && <div className="mt-4"><Notice action={error.includes('Reload') && <Button onClick={() => { discard(); void reload() }}>Reload</Button>}>{error}</Notice></div>}
      {changed && (
        <div className="sticky bottom-0 -mx-4 mt-4 flex gap-2 border-t bg-page px-4 py-3 sm:mx-0 sm:justify-end sm:px-0">
          <Button className="flex-1 sm:flex-none" onClick={discard}>Discard</Button>
          <Button variant="primary" busy={busy} className="flex-1 sm:flex-none" onClick={save}>Save teams</Button>
        </div>
      )}
      {bulk && <BulkSheet existing={rows.map((r) => r.name)} onClose={() => setBulk(false)}
        onAdd={(names) => { update([...rows, ...names.map((name) => row({ id: null, name, color: null, logo: null }))]); setBulk(false) }} />}
    </>
  )
}

function BulkSheet({ existing, onAdd, onClose }: { existing: string[]; onAdd: (names: string[]) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const taken = new Set(existing.map((n) => n.trim().toLowerCase()))
  const names: string[] = []
  let skipped = 0
  for (const line of text.split(/[\n,;\t]+/)) {
    // Allow pasted numbering such as "1. Falcons".
    const name = line.replace(/^\s*\d+[.)]\s+/, '').trim().slice(0, 40)
    if (!name) continue
    if (taken.has(name.toLowerCase())) { skipped++; continue }
    taken.add(name.toLowerCase())
    names.push(name)
  }
  const room = MAX_TEAMS - existing.length
  return (
    <Sheet title="Paste a list of teams" onClose={onClose}>
      <label htmlFor="bulk" className="mb-1.5 block text-muted">One team per line, strongest first if seeds matter.</label>
      <Textarea id="bulk" rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Falcons\nLions\nWolves'} />
      <p className="mt-2 min-h-6 text-sm text-muted">{skipped > 0 && `${skipped} duplicate${skipped === 1 ? '' : 's'} skipped. `}{names.length > room && `Only ${room} more can be added.`}</p>
      <Button variant="primary" className="mt-3 w-full" disabled={!names.length || names.length > room} onClick={() => onAdd(names)}>Add {names.length || ''} team{names.length === 1 ? '' : 's'}</Button>
    </Sheet>
  )
}

function ColorPicker({ name, color, onChange }: { name: string; color: string | null; onChange: (c: string | null) => void }) {
  return (
    <span className="relative inline-flex size-11 items-center justify-center">
      <span aria-hidden className={`size-6 rounded-md border ${color ? '' : 'border-dashed border-muted'}`} style={{ background: color ?? undefined }} />
      <input type="color" aria-label={`${name || 'Team'} color`} title="Team color" value={color ?? '#0c5cbb'} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
    </span>
  )
}
function LogoPicker({ name, logo, onChange, onError }: { name: string; logo: string | null; onChange: (l: string | null) => void; onError: (m: string | null) => void }) {
  if (logo) return <IconButton label={`Remove ${name} logo`} onClick={() => onChange(null)}><img src={logo} alt="" className="size-7 rounded object-contain" /></IconButton>
  return (
    <label title="Add a logo" className="relative inline-flex size-11 items-center justify-center rounded-control hover:bg-raised">
      <ImagePlus className="size-5 text-muted" aria-hidden />
      <input type="file" accept="image/*" aria-label={`${name || 'Team'} logo`} className="absolute inset-0 cursor-pointer opacity-0"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) { onError(null); shrinkImage(file).then(onChange, (err: Error) => onError(err.message)) }
        }} />
    </label>
  )
}
