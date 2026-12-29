import { Maximize, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { isKnockout, type BracketView } from '@/engine'
import { Champion } from '@/components/Champion'
import { Logo } from '@/components/Logo'
import { TeamLines } from '@/components/MatchRow'
import { useQr } from '@/components/ShareButton'
import { usePageTitle } from '@/components/Shell'
import { MatchStatusLabel } from '@/components/Status'
import { Empty, IconButton, Loading } from '@/components/ui'
import { Updated } from '@/components/Updated'
import { BracketCanvas, useBracketLayout } from '@/features/bracket/Bracket'
import { GroupTables } from '@/features/bracket/Groups'
import { getTournament } from '@/lib/api'
import { byUrgency, teamsById, tournamentUrl } from '@/lib/format'
import { useLive } from '@/lib/live'
import type { TournamentData } from '@/lib/types'

const ROTATE_MS = 15_000

/** Keep a TV or projector awake while this page is open. */
function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined
    let active = true
    const request = async () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return
      try { lock = await navigator.wakeLock.request('screen'); if (!active) void lock.release() } catch { /* not allowed */ }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => { active = false; document.removeEventListener('visibilitychange', request); void lock?.release() }
  }, [])
}

function FittedBracket({ data }: { data: TournamentData }) {
  const matches = useMemo(() => data.matches.filter(isKnockout), [data.matches])
  const double = matches.some((m) => m.bracket === 'L')
  const rotate = double && data.teams.length > 6
  const [index, setIndex] = useState(0)
  const views: BracketView[] = rotate ? ['winners', 'losers', 'finals'] : ['all']
  const view = views[index % views.length]!
  useEffect(() => {
    if (!rotate) return
    const id = setInterval(() => setIndex((i) => i + 1), ROTATE_MS)
    return () => clearInterval(id)
  }, [rotate])
  const layout = useBracketLayout(matches, view)
  const box = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => e && setArea({ width: e.contentRect.width, height: e.contentRect.height }))
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  const scale = Math.min(area.width / layout.width, area.height / layout.height, 2)
  return (
    <div ref={box} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      {scale > 0 && <div className="absolute top-1/2 left-1/2" style={{ width: layout.width, height: layout.height, transform: `translate(-50%, -50%) scale(${scale})` }}><BracketCanvas matches={matches} teams={data.teams} view={view} /></div>}
    </div>
  )
}

export function DisplayPage() {
  const { slug = '' } = useParams()
  const { data, error } = useLive(`t:${slug}`, () => getTournament(slug))
  const qr = useQr(tournamentUrl(slug))
  usePageTitle(data ? `${data.tournament.name} display` : undefined)
  useWakeLock()
  const teams = teamsById(data?.teams ?? [])
  const focus = data?.matches.filter((m) => m.status === 'in_progress' || (m.status === 'scheduled' && m.teamA && m.teamB)).sort(byUrgency).slice(0, 3) ?? []
  return (
    <div data-theme="dark" className="flex h-dvh flex-col overflow-hidden bg-page text-ink">
      <header className="brand-band flex items-center gap-6 px-6 py-3">
        <Logo className="h-14" />
        <h1 className="min-w-0 flex-1 truncate text-4xl">{data?.tournament.name}</h1>
        <Updated at={data?.tournament.updated_at ?? null} error={error} className="hidden lg:flex" />
        <div className="flex">
          <IconButton label="Full screen" className="hover:bg-white/15" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())}><Maximize className="size-5" /></IconButton>
          <Link to={`/t/${slug}`} aria-label="Close display" className="inline-flex size-11 items-center justify-center rounded-control hover:bg-white/15"><X className="size-5" /></Link>
        </div>
      </header>
      {data === undefined ? <Loading label={error ?? 'Loading bracket'} /> : !data?.matches.length ? <Empty title="The bracket has not been drawn yet">This screen updates by itself.</Empty> : (
        <div className="flex min-h-0 flex-1 gap-8 p-6">
          {data.matches.some(isKnockout) ? <FittedBracket data={data} /> : <div className="min-h-0 min-w-0 flex-1 overflow-y-auto"><GroupTables data={data} /></div>}
          <aside className="hidden w-80 shrink-0 flex-col gap-4 overflow-hidden md:flex xl:w-96">
            {data.tournament.champion && <div className="rounded-card border bg-surface px-4 py-6"><Champion team={data.tournament.champion} /></div>}
            {focus.map((m) => (
              <div key={m.id} className={`rounded-card border bg-surface p-5 ${m.status === 'in_progress' ? 'border-live' : ''}`}>
                <div className="mb-3 flex justify-between gap-2"><span className="truncate text-muted">{m.location || `Match ${m.number}`}</span>{m.status === 'in_progress' ? <MatchStatusLabel status={m.status} /> : <span className="font-semibold text-muted">Up next</span>}</div>
                <TeamLines match={m} all={data.matches} teams={teams} large />
              </div>
            ))}
            {qr && <div className="mt-auto flex items-center gap-4"><img src={qr} alt="QR code for this bracket" className="size-28 rounded-xl" /><p className="text-lg font-semibold">Scan to follow on your phone</p></div>}
          </aside>
        </div>
      )}
    </div>
  )
}
