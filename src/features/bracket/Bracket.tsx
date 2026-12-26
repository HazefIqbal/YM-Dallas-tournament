import { Maximize2, Minus, Plus } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { layoutBracket, slotSource, type BracketView } from '@/engine'
import { cx, IconButton, Tabs } from '@/components/ui'
import { slotOf } from '@/components/MatchRow'
import { MatchStatusLabel } from '@/components/Status'
import { TeamBadge } from '@/components/TeamBadge'
import { teamsById, time } from '@/lib/format'
import type { Match, Team } from '@/lib/types'

const size = { cardWidth: 248, cardHeight: 104, columnGap: 52, rowGap: 20, headerHeight: 40 }
const MIN_ZOOM = 0.35
const MAX_ZOOM = 1.6
const clamp = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

interface CanvasProps {
  matches: Match[]
  teams: Team[]
  view: BracketView
  highlighted?: string | null
  onHighlight?: (teamId: string | null) => void
}

export function useBracketLayout(matches: Match[], view: BracketView) {
  return useMemo(() => layoutBracket(matches, view, size), [matches, view])
}

/** The bracket itself: connected match cards at natural size, with no scrolling or controls. */
export function BracketCanvas({ matches, teams, view, highlighted, onHighlight }: CanvasProps) {
  const layout = useBracketLayout(matches, view)
  const byKey = useMemo(() => new Map(matches.map((m) => [m.key, m])), [matches])
  const names = useMemo(() => teamsById(teams), [teams])
  return (
    <div className="relative" style={{ width: layout.width, height: layout.height }}>
      <svg aria-hidden className="absolute inset-0 overflow-visible" width={layout.width} height={layout.height} fill="none">
        {[...layout.connectors]
          .map((c) => {
            const from = byKey.get(c.from)!
            const optional = c.to === 'F2'
            const followed = highlighted ? from.winnerId === highlighted : false
            return { ...c, optional, followed, decided: from.status === 'completed' && !optional }
          })
          .sort((a, b) => Number(a.followed) - Number(b.followed))
          .map((c) => (
            <path key={c.from + c.to} d={c.path} strokeDasharray={c.optional ? '4 5' : undefined}
              className={cx('transition-[stroke]', c.followed ? 'stroke-accent' : c.decided && !highlighted ? 'stroke-accent/55' : 'stroke-line')}
              strokeWidth={c.followed ? 3 : 2} />
          ))}
      </svg>
      {layout.headers.map((h) => (
        <h3 key={`${h.x}-${h.y}`} className="absolute truncate font-sans text-sm font-semibold tracking-normal text-muted" style={{ left: h.x, top: h.y, width: size.cardWidth }}>{h.label}</h3>
      ))}
      <ul>
        {layout.matches.map((p) => {
          const m = byKey.get(p.key)!
          return (
            <li key={p.key} className="absolute" style={{ left: p.x, top: p.y, width: size.cardWidth, height: size.cardHeight }}>
              <BracketCard match={m} all={matches} names={names} highlighted={highlighted ?? null} onHighlight={onHighlight} />
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function BracketCard({ match: m, all, names, highlighted, onHighlight }: {
  match: Match; all: Match[]; names: Map<string, Team>; highlighted: string | null; onHighlight?: (id: string | null) => void
}) {
  const live = m.status === 'in_progress'
  const done = m.status === 'completed'
  const involved = highlighted !== null && (m.teamA === highlighted || m.teamB === highlighted)
  const isFinal = m.bracket === 'F'
  return (
    <article aria-label={`Match ${m.number}`}
      className={cx('flex h-full flex-col overflow-hidden rounded-2xl border bg-surface transition',
        live ? 'border-live shadow-card ring-1 ring-live' : done ? 'shadow-card' : m.status === 'skipped' ? 'border-dashed opacity-55' : 'border-line',
        isFinal && !live && 'border-accent',
        involved && 'ring-2 ring-accent', highlighted && !involved && 'opacity-40')}>
      <div className={cx('flex h-7 shrink-0 items-center justify-between gap-2 px-3 text-xs', live ? 'bg-live-soft' : 'text-muted')}>
        <span className="truncate">
          {[`Match ${m.number}`, m.scheduledAt && !done && !live && time(m.scheduledAt), m.location].filter(Boolean).join(' · ')}
        </span>
        {(live || done || m.status === 'skipped') && <MatchStatusLabel status={m.status} />}
      </div>
      {(['a', 'b'] as const).map((s) => {
        const { id, score, tiebreak } = slotOf(m, s)
        const team = id ? names.get(id) : null
        const won = m.winnerId !== null && m.winnerId === id
        const inner = (
          <>
            <TeamBadge team={team} className="size-4" />
            <span className={cx('min-w-0 flex-1 truncate text-left', won ? 'font-bold' : team ? 'font-medium' : 'text-sm text-muted', done && !won && 'text-muted')}>
              {team?.name ?? slotSource(m, s, all)}{won && <span className="sr-only"> (winner)</span>}
            </span>
            {score !== null && (
              <span className={cx('score flex items-baseline gap-1 text-lg', won ? 'text-accent' : done && 'text-muted')}>
                {tiebreak !== null && <span className="text-xs">({tiebreak})</span>}
                <span key={score} className={live ? 'score-pop' : undefined}>{score}</span>
              </span>
            )}
          </>
        )
        const cls = cx('flex w-full min-h-0 flex-1 items-center gap-2 border-t px-3 text-[0.9375rem]', won && 'bg-accent-soft')
        return team && onHighlight
          ? <button key={s} type="button" aria-pressed={highlighted === id} title={`Follow ${team.name}`} className={cx(cls, 'focus-visible:-outline-offset-2')} onClick={() => onHighlight(highlighted === id ? null : id)}>{inner}</button>
          : <div key={s} className={cls}>{inner}</div>
      })}
    </article>
  )
}

/** Bracket with zoom, drag-to-pan, sections for double elimination, and tap-to-follow a team. */
export function BracketExplorer({ matches, teams }: { matches: Match[]; teams: Team[] }) {
  const double = matches.some((m) => m.bracket === 'L')
  const [view, setView] = useState<BracketView>(() => (double && window.innerWidth < 640 ? 'winners' : 'all'))
  const [zoom, setZoom] = useState(1)
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const layout = useBracketLayout(matches, view)
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  const following = teams.find((t) => t.id === highlighted)

  const fit = () => {
    const el = viewport.current
    if (el) setZoom(clamp(Math.min(1, (el.clientWidth - 40) / layout.width)))
  }
  // Wide screens start with the whole bracket visible if it stays readable; phones start at full size.
  useLayoutEffect(() => {
    const el = viewport.current
    if (!el) return
    const ratio = (el.clientWidth - 40) / layout.width
    setZoom(ratio < 1 && ratio >= 0.7 ? ratio : 1)
    el.scrollTo({ left: 0, top: 0 })
  }, [view, layout.width])

  // Trackpad pinch and ctrl/cmd + wheel zoom.
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setZoom((z) => clamp(z * Math.exp(-e.deltaY / 300)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return // touch already scrolls natively
    const el = viewport.current!
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false }
  }
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    if (e.buttons === 0) { drag.current = null; return }
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (Math.abs(dx) + Math.abs(dy) > 5) d.moved = true
    if (d.moved) viewport.current!.scrollTo(d.left - dx, d.top - dy)
  }

  return (
    <section aria-label="Tournament bracket">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        {double ? (
          <Tabs label="Bracket section" value={view} onChange={setView}
            items={[{ id: 'all', label: 'Full' }, { id: 'winners', label: "Winners'" }, { id: 'losers', label: "Losers'" }, { id: 'finals', label: 'Finals' }]} />
        ) : <span />}
        <div className="flex items-center">
          <IconButton label="Zoom out" disabled={zoom <= MIN_ZOOM} onClick={() => setZoom((z) => clamp(z - 0.15))}><Minus className="size-5" /></IconButton>
          <span className="w-12 text-center text-sm text-muted tabular-nums">{Math.round(zoom * 100)}%</span>
          <IconButton label="Zoom in" disabled={zoom >= MAX_ZOOM} onClick={() => setZoom((z) => clamp(z + 0.15))}><Plus className="size-5" /></IconButton>
          <IconButton label="Fit to width" onClick={fit}><Maximize2 className="size-5" /></IconButton>
        </div>
      </div>
      <div ref={viewport} tabIndex={0} role="region" aria-label="Scrollable bracket"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={() => setTimeout(() => { drag.current = null })}
        onClickCapture={(e) => { if (drag.current?.moved) { e.preventDefault(); e.stopPropagation() } }}
        className="max-h-[80dvh] overflow-auto rounded-card border bg-page p-5 select-none sm:cursor-grab sm:active:cursor-grabbing">
        <div style={{ width: layout.width * zoom, height: layout.height * zoom }}>
          <div style={{ transform: `scale(${zoom})`, transformOrigin: '0 0', width: layout.width }}>
            <BracketCanvas matches={matches} teams={teams} view={view} highlighted={highlighted} onHighlight={setHighlighted} />
          </div>
        </div>
      </div>
      <p className="mt-3 min-h-6 text-sm text-muted" aria-live="polite">
        {following
          ? <>Following <strong className="text-ink">{following.name}</strong>. <button type="button" className="font-semibold text-accent underline underline-offset-4" onClick={() => setHighlighted(null)}>Show everyone</button></>
          : 'Select a team to follow its path.'}
      </p>
    </section>
  )
}
