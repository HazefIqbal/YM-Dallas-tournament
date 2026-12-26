import { roundName } from './describe.ts'
import type { BracketNode } from './types.ts'

export type BracketView = 'all' | 'winners' | 'losers' | 'finals'

export interface LayoutOptions {
  cardWidth: number
  cardHeight: number
  columnGap: number
  rowGap: number
  headerHeight: number
}
export interface PlacedMatch { key: string; x: number; y: number }
export interface Connector { from: string; to: string; path: string }
export interface RoundHeader { label: string; x: number; y: number }
export interface BracketLayout {
  width: number
  height: number
  matches: PlacedMatch[]
  connectors: Connector[]
  headers: RoundHeader[]
}

/**
 * Position a bracket on a canvas. Each match sits midway between the matches that feed
 * it, and leaves are packed in order, so any team count gives a compact tree.
 */
export function layoutBracket(all: BracketNode[], view: BracketView, o: LayoutOptions): BracketLayout {
  const placed = new Map<string, PlacedMatch>()
  const headers: RoundHeader[] = []
  const step = o.cardHeight + o.rowGap
  const columnX = (column: number) => column * (o.cardWidth + o.columnGap)
  const double = all.some((m) => m.bracket === 'L')

  const placeTree = (nodes: BracketNode[], root: BracketNode, top: number): number => {
    const inTree = new Set(nodes.map((n) => n.key))
    let leaf = 0
    const visit = (node: BracketNode): number => {
      const feeders = all
        .filter((m) => m.nextWinKey === node.key && inTree.has(m.key))
        .sort((x, y) => (x.nextWinSlot! < y.nextWinSlot! ? -1 : 1))
      const ys = feeders.map(visit)
      const y = ys.length ? (ys[0]! + ys[ys.length - 1]!) / 2 : top + o.headerHeight + leaf++ * step
      placed.set(node.key, { key: node.key, x: columnX(node.round - 1), y })
      return y
    }
    visit(root)
    for (const round of new Set(nodes.map((n) => n.round))) {
      headers.push({ label: roundName(nodes.find((n) => n.round === round)!, all), x: columnX(round - 1), y: top })
    }
    return top + o.headerHeight + leaf * step
  }

  const last = (nodes: BracketNode[]) => nodes.reduce((x, y) => (y.round > x.round ? y : x))
  const winners = all.filter((m) => m.bracket === 'W')
  const losers = all.filter((m) => m.bracket === 'L')
  const finals = all.filter((m) => m.bracket === 'F')
  let bottom = 0

  if (!double) {
    const main = [...winners, ...finals]
    if (main.length) bottom = placeTree(main, finals[0]!, 0)
    const third = all.find((m) => m.bracket === 'T')
    if (third) {
      const final = placed.get('F1')!
      const y = final.y + step + o.headerHeight
      placed.set(third.key, { key: third.key, x: final.x, y })
      headers.push({ label: roundName(third, all), x: final.x, y: y - o.headerHeight })
      bottom = Math.max(bottom, y + step)
    }
  } else {
    if (view === 'all' || view === 'winners') bottom = placeTree(winners, last(winners), 0)
    if (view === 'all' || view === 'losers') bottom = placeTree(losers, last(losers), view === 'all' ? bottom + 28 : 0)
    if (view === 'all' || view === 'finals') {
      const column = view === 'all' ? Math.max(last(winners).round, last(losers).round) : 0
      const y = view === 'all' ? placed.get(last(winners).key)!.y : o.headerHeight
      for (const f of finals) {
        const x = columnX(column + f.round - 1)
        placed.set(f.key, { key: f.key, x, y })
        headers.push({ label: roundName(f, all), x, y: y - o.headerHeight })
      }
      bottom = Math.max(bottom, y + step)
    }
  }

  const connectors: Connector[] = []
  const connect = (from: string, to: string) => {
    const s = placed.get(from)
    const t = placed.get(to)
    if (!s || !t) return
    const x1 = s.x + o.cardWidth
    const y1 = s.y + o.cardHeight / 2
    const y2 = t.y + o.cardHeight / 2
    const mid = t.x - o.columnGap / 2
    const r = Math.min(10, Math.abs(y2 - y1) / 2, o.columnGap / 2)
    const dir = Math.sign(y2 - y1)
    connectors.push({
      from, to,
      path: r < 1
        ? `M${x1} ${y1}H${t.x}`
        : `M${x1} ${y1}H${mid - r}Q${mid} ${y1} ${mid} ${y1 + dir * r}V${y2 - dir * r}Q${mid} ${y2} ${mid + r} ${y2}H${t.x}`,
    })
  }
  for (const m of all) if (m.nextWinKey) connect(m.key, m.nextWinKey)
  if (all.some((m) => m.key === 'F2')) connect('F1', 'F2')

  const matches = [...placed.values()]
  return {
    width: Math.max(0, ...matches.map((m) => m.x + o.cardWidth)),
    height: Math.max(0, bottom - o.rowGap),
    matches, connectors, headers,
  }
}
