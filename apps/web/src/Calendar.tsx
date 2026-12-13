/*
 * Kairos · calendari de la demo local (mòdul temporal d'investigació, no és codi final).
 * Temps: `start` són minuts absoluts des de 2027-01-31 00:00 (aritmètica UTC); dia 1 = 1 de febrer de 2027.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FlaskConical,
  Lock,
  Minus,
  Pin,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react'
import './calendar.css'
import { DateField } from './DateField'
import { task, type Slot } from './types'

export interface CalendarProps {
  slots: Slot[]
  proposed: Slot[] | null
  day: number
  onDay: (day: number) => void
  onSelect: (slot: Slot) => void
  onMove: (slot: Slot, start: number) => void
  onBlock: (resource: string, day: number) => void
  /** Protocol date range of an appointment, shown while it is dragged. */
  windowOf?: (slot: Slot) => readonly [number, number] | null
  /** Whether each family has confirmed the appointments that were moved for them. */
  family?: Record<string, 'ok' | 'wait' | 'no'>
}

/* ───────────────────────── temps ───────────────────────── */

const DAY = 1440
const MS_DAY = 86_400_000
const BASE = Date.UTC(2027, 0, 31)
const TODAY = 1
const SNAP = 5
const PAD = 3

const MONTHS = [
  'gener',
  'febrer',
  'març',
  'abril',
  'maig',
  'juny',
  'juliol',
  'agost',
  'setembre',
  'octubre',
  'novembre',
  'desembre',
]
const MONTHS_SHORT = [
  'gen.',
  'febr.',
  'març',
  'abr.',
  'maig',
  'juny',
  'jul.',
  'ag.',
  'set.',
  'oct.',
  'nov.',
  'des.',
]
const WD_LONG = ['diumenge', 'dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte']
const WD_SHORT = ['dg.', 'dl.', 'dt.', 'dc.', 'dj.', 'dv.', 'ds.']
const WD_INIT = ['dg', 'dl', 'dt', 'dc', 'dj', 'dv', 'ds']

const dateOf = (day: number): Date => new Date(BASE + day * MS_DAY)
const dayOf = (y: number, m: number, d: number): number =>
  Math.round((Date.UTC(y, m, d) - BASE) / MS_DAY)
const dayIndex = (min: number): number => Math.floor(min / DAY)
const minOfDay = (min: number): number => ((min % DAY) + DAY) % DAY
const isoWeekday = (day: number): number => {
  const w = dateOf(day).getUTCDay()
  return w === 0 ? 7 : w
}
const isWeekend = (day: number): boolean => isoWeekday(day) >= 6
const weekStart = (day: number): number => day - (isoWeekday(day) - 1)
const monthStart = (day: number): number => {
  const d = dateOf(day)
  return dayOf(d.getUTCFullYear(), d.getUTCMonth(), 1)
}
const addMonths = (day: number, n: number): number => {
  const d = dateOf(day)
  return dayOf(d.getUTCFullYear(), d.getUTCMonth() + n, 1)
}
const pad2 = (n: number): string => String(n).padStart(2, '0')
const hhmm = (min: number): string => {
  const v = minOfDay(min)
  return `${pad2(Math.floor(v / 60))}:${pad2(v % 60)}`
}
const monthName = (i: number): string => MONTHS[i] ?? ''
const deMonth = (m: string): string => (/^[aeiouàèéíòóú]/i.test(m) ? `d'${m}` : `de ${m}`)
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
const dayLong = (day: number): string => {
  const d = dateOf(day)
  return `${WD_LONG[d.getUTCDay()] ?? ''}, ${d.getUTCDate()} ${deMonth(monthName(d.getUTCMonth()))} de ${d.getUTCFullYear()}`
}
const dayShort = (day: number): string => {
  const d = dateOf(day)
  return `${WD_SHORT[d.getUTCDay()] ?? ''} ${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()] ?? ''}`
}
const isoDate = (day: number): string => {
  const d = dateOf(day)
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
}
const dayFromIso = (v: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (!m) return null
  return dayOf(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

function rangeLabel(view: View, from: number, to: number): string {
  const a = dateOf(from)
  const b = dateOf(to - 1)
  const ya = a.getUTCFullYear()
  const yb = b.getUTCFullYear()
  if (view === 'dia') return cap(dayLong(from))
  if (view === 'mes') return `${cap(monthName(a.getUTCMonth()))} de ${ya}`
  if (view === 'sis') {
    const ma = cap(monthName(a.getUTCMonth()))
    const mb = monthName(b.getUTCMonth())
    return ya === yb ? `${ma} – ${mb} de ${yb}` : `${ma} de ${ya} – ${mb} de ${yb}`
  }
  const ma = monthName(a.getUTCMonth())
  const mb = monthName(b.getUTCMonth())
  if (ya === yb && ma === mb) return `${a.getUTCDate()} – ${b.getUTCDate()} ${deMonth(mb)} de ${yb}`
  if (ya === yb) return `${a.getUTCDate()} ${deMonth(ma)} – ${b.getUTCDate()} ${deMonth(mb)} de ${yb}`
  return `${a.getUTCDate()} ${deMonth(ma)} de ${ya} – ${b.getUTCDate()} ${deMonth(mb)} de ${yb}`
}

/* ───────────────────────── model ───────────────────────── */

type View = 'dia' | 'setmana' | 'mes' | 'sis'
type Group = 'persones' | 'recursos' | 'estudis'
type Kind = 'same' | 'moved' | 'new' | 'removed'

const VIEWS: ReadonlyArray<{ id: View; label: string }> = [
  { id: 'dia', label: 'Dia' },
  { id: 'setmana', label: 'Setmana' },
  { id: 'mes', label: 'Mes' },
  { id: 'sis', label: '6 mesos' },
]

const GROUPS: ReadonlyArray<{ id: Group; label: string; Icon: typeof Users }> = [
  { id: 'persones', label: 'Persones', Icon: Users },
  { id: 'recursos', label: 'Recursos', Icon: Boxes },
  { id: 'estudis', label: 'Estudis', Icon: FlaskConical },
]

const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3, 4] as const

/* Oliva, petroli i tons càlids de reserva per a més estudis. El taronja queda per a alertes. */
const TONES = ['#1e5f6a', '#5d6b2f', '#8b6a2e', '#6d4f6f', '#4b5865'] as const
const tone = (i: number): string => TONES[i % TONES.length] ?? '#57534e'
const FALLBACK = '#57534e'

interface Entry {
  slot: Slot
  kind: Kind
  ghost: boolean
}

interface Row {
  key: string
  label: string
  study: string | null
}

interface Col {
  day: number
  x: number
  w: number
  weekend: boolean
}

interface Placed {
  key: string
  match: string
  entry: Entry
  row: number
  lane: number
  x: number
  w: number
  y: number
}

interface Cell {
  row: number
  ci: number
  minutes: number
  count: number
  byStudy: Map<string, number>
  changed: boolean
}

interface Diff {
  kind: Map<string, Kind>
  before: Map<string, Slot>
  removed: Slot[]
  moved: number
  added: number
  people: Set<string>
}

interface DragState {
  slot: Slot
  el: HTMLElement
  pointerId: number
  x0: number
  offset: number
  active: boolean
  start: number
}

const personKey = (s: Slot): string => `${s.study}\u0001${s.pid}`

function rowKeys(s: Slot, group: Group): readonly string[] {
  if (group === 'persones') return [personKey(s)]
  if (group === 'estudis') return [s.study]
  return s.resources.length > 0 ? s.resources : ['—']
}

const sameResources = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && [...a].sort().join('\u0001') === [...b].sort().join('\u0001')

function diffAgendas(slots: Slot[], proposed: Slot[] | null): Diff | null {
  if (!proposed) return null
  const before = new Map(slots.map((s) => [s.id, s] as const))
  const kind = new Map<string, Kind>()
  const people = new Set<string>()
  const seen = new Set<string>()
  let moved = 0
  let added = 0
  for (const s of proposed) {
    seen.add(s.id)
    const o = before.get(s.id)
    if (!o) {
      kind.set(s.id, 'new')
      added += 1
      people.add(personKey(s))
    } else if (
      o.start !== s.start ||
      o.duration !== s.duration ||
      o.pid !== s.pid ||
      o.study !== s.study ||
      !sameResources(o.resources, s.resources)
    ) {
      kind.set(s.id, 'moved')
      moved += 1
      people.add(personKey(s))
    } else {
      kind.set(s.id, 'same')
    }
  }
  const removed = slots.filter((s) => !seen.has(s.id))
  for (const r of removed) {
    kind.set(r.id, 'removed')
    people.add(personKey(r))
  }
  return { kind, before, removed, moved, added, people }
}

function matches(s: Slot, q: string): boolean {
  if (q === '') return true
  return [s.pid, s.study, s.visit, task(s), s.activity, s.id, ...s.resources].some((v) =>
    v.toLowerCase().includes(q),
  )
}

function describe(s: Slot): string {
  const d = dayIndex(s.start)
  const res = s.resources.length > 0 ? ` · ${s.resources.join(', ')}` : ''
  return `${s.pid} (${s.study}) · visita ${s.visit} · ${task(s)} (${s.activity}) · ${dayShort(d)} ${hhmm(s.start)}–${hhmm(s.start + s.duration)}${res}${s.confirmed ? ' · confirmada' : ''}`
}

function shortActivity(s: Slot, width: number) {
  if (width < 53)
    return (
      (
        {
          A01: 'CI',
          A02: 'Neu',
          A03: 'Lab',
          A04: 'NPS',
          A05: 'RM',
          A06: 'PET',
          A07: 'Tau',
          A08: 'Val',
          A09: 'Adm',
          A10: 'Fi',
        } as Record<string, string>
      )[s.activity] ?? s.activity
    )
  return ['', 'Cons.', 'Neuro', 'Analítica', 'NPS', 'RM', 'PET', 'Tau', 'Validació', 'Adm.', 'Final'][
    Number(s.activity.slice(1))
  ]
}

function blockText(s: Slot, group: Group): [string, string] {
  if (group === 'persones') return [`${task(s)} · ${s.visit}`, s.resources.join(' ')]
  return [s.pid, `${task(s)} · ${s.visit}`]
}

function packLanes(items: Placed[]): number {
  items.sort((a, b) => a.x - b.x || b.w - a.w)
  const ends: number[] = []
  for (const it of items) {
    let lane = ends.findIndex((e) => e <= it.x)
    if (lane < 0) {
      lane = ends.length
      ends.push(0)
    }
    ends[lane] = it.x + it.w + 0.3
    it.lane = lane
  }
  return Math.max(1, ends.length)
}

const seqs = new WeakMap<object, number>()
let seqN = 0
function seqOf(o: object | null): number {
  if (!o) return 0
  let v = seqs.get(o)
  if (v === undefined) {
    seqN += 1
    v = seqN
    seqs.set(o, v)
  }
  return v
}

const cx = (...c: Array<string | false | null | undefined>): string => c.filter(Boolean).join(' ')
const styled = (base: CSSProperties, vars: Record<string, string>): CSSProperties =>
  Object.assign({}, base, vars) as CSSProperties

/* ───────────────────────── component ───────────────────────── */

export function Calendar({
  slots,
  proposed,
  day,
  onDay,
  onSelect,
  onMove,
  onBlock,
  windowOf,
  family = {},
}: CalendarProps) {
  const [view, setView] = useState<View>('setmana')
  const [group, setGroup] = useState<Group>('persones')
  const [zoomIx, setZoomIx] = useState(0)
  const [query, setQuery] = useState('')
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const [showGhosts, setShowGhosts] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ id: string; start: number } | null>(null)
  const [announce, setAnnounce] = useState('')
  const [width, setWidth] = useState(960)
  const [blockRes, setBlockRes] = useState('')
  const [blockDay, setBlockDay] = useState<number | null>(null)
  const [animFor, setAnimFor] = useState<Slot[] | null>(proposed)
  const [prevProposed, setPrevProposed] = useState<Slot[] | null>(proposed)

  const scrollRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDetailsElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const suppressClick = useRef(false)

  // Una proposta nova activa l'animació al mateix render (sense parpelleig a la posició final).
  if (proposed !== prevProposed) {
    setPrevProposed(proposed)
    setAnimFor(proposed)
  }
  const animating = animFor !== null && animFor === proposed
  const propSeq = seqOf(proposed)

  useEffect(() => {
    if (!animFor) return undefined
    const t = window.setTimeout(() => setAnimFor(null), 1700)
    return () => window.clearTimeout(t)
  }, [animFor])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return undefined
    const update = () => setWidth(el.clientWidth)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const close = (e: PointerEvent) => {
      const pop = popRef.current
      if (pop?.open && e.target instanceof Node && !pop.contains(e.target)) pop.open = false
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])

  const range = useMemo(() => {
    if (view === 'dia') return { from: day, to: day + 1 }
    if (view === 'setmana') {
      const f = weekStart(day)
      return { from: f, to: f + 7 }
    }
    const f = monthStart(day)
    return { from: f, to: addMonths(f, view === 'mes' ? 1 : 6) }
  }, [view, day])

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollLeft = 0
  }, [view, range.from])

  const studies = useMemo(() => {
    const count = new Map<string, number>()
    const persons = new Map<string, Set<string>>()
    const add = (s: Slot, n: number) => {
      count.set(s.study, (count.get(s.study) ?? 0) + n)
      const set = persons.get(s.study) ?? new Set<string>()
      set.add(s.pid)
      persons.set(s.study, set)
    }
    for (const s of slots) add(s, 1)
    for (const s of proposed ?? []) add(s, 0)
    const order = [...count.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([k]) => k)
    const color = new Map(order.map((k, i) => [k, tone(i)] as const))
    return { order, color, count, persons }
  }, [slots, proposed])

  const resources = useMemo(() => {
    const set = new Set<string>()
    for (const s of slots) for (const r of s.resources) set.add(r)
    for (const s of proposed ?? []) for (const r of s.resources) set.add(r)
    return [...set].sort((a, b) => a.localeCompare(b, 'ca', { numeric: true }))
  }, [slots, proposed])

  const win = useMemo(() => {
    let lo = Infinity
    let hi = -Infinity
    const scan = (list: readonly Slot[]) => {
      for (const s of list) {
        const m = minOfDay(s.start)
        lo = Math.min(lo, m)
        hi = Math.max(hi, Math.min(DAY, m + s.duration))
      }
    }
    scan(slots)
    if (proposed) scan(proposed)
    if (!Number.isFinite(lo)) return { lo: 480, hi: 900 }
    lo = Math.floor(lo / 60) * 60
    hi = Math.ceil(hi / 60) * 60
    if (hi - lo < 360) hi = Math.min(DAY, lo + 360)
    return { lo, hi }
  }, [slots, proposed])
  const span = win.hi - win.lo
  const hours = span / 60

  const diff = useMemo(() => diffAgendas(slots, proposed), [slots, proposed])
  const q = query.trim().toLowerCase()

  const entries = useMemo<Entry[]>(() => {
    const ok = (s: Slot) => !hidden.has(s.study) && matches(s, q)
    const out: Entry[] = []
    if (!proposed || !diff) {
      for (const s of slots) if (ok(s)) out.push({ slot: s, kind: 'same', ghost: false })
      return out
    }
    for (const s of proposed)
      if (ok(s)) out.push({ slot: s, kind: diff.kind.get(s.id) ?? 'same', ghost: false })
    if (showGhosts) {
      for (const s of proposed) {
        if (diff.kind.get(s.id) !== 'moved') continue
        const o = diff.before.get(s.id)
        if (o && ok(o)) out.push({ slot: o, kind: 'moved', ghost: true })
      }
    }
    for (const s of diff.removed) if (ok(s)) out.push({ slot: s, kind: 'removed', ghost: true })
    return out
  }, [slots, proposed, diff, hidden, q, showGhosts])

  const rows = useMemo<Row[]>(() => {
    const map = new Map<string, Row>()
    const visit = (s: Slot) => {
      if (hidden.has(s.study) || !matches(s, q)) return
      for (const k of rowKeys(s, group)) {
        if (map.has(k)) continue
        if (group === 'persones') map.set(k, { key: k, label: s.pid, study: s.study })
        else if (group === 'estudis') map.set(k, { key: k, label: s.study, study: s.study })
        else map.set(k, { key: k, label: k, study: null })
      }
    }
    for (const s of slots) visit(s)
    for (const s of proposed ?? []) visit(s)
    const rank = (st: string | null) => (st === null ? 0 : studies.order.indexOf(st))
    return [...map.values()].sort(
      (a, b) => rank(a.study) - rank(b.study) || a.label.localeCompare(b.label, 'ca', { numeric: true }),
    )
  }, [slots, proposed, group, hidden, q, studies.order])

  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.key, i] as const)), [rows])

  const rowChanges = useMemo(() => {
    const out = new Map<string, number>()
    if (!diff) return out
    for (const e of entries) {
      if (e.kind === 'same' || (e.ghost && e.kind !== 'removed')) continue
      for (const k of rowKeys(e.slot, group)) out.set(k, (out.get(k) ?? 0) + 1)
    }
    return out
  }, [entries, diff, group])

  /* ── geometria ── */
  const zoom = ZOOMS[zoomIx] ?? 1
  const compact = width < 720
  const labelW = compact ? 112 : width < 1000 ? 128 : 156
  const avail = Math.max(240, width - labelW - 1)
  const timeline = view === 'dia' || view === 'setmana'

  const cols = useMemo<Col[]>(() => {
    const out: Col[] = []
    if (view === 'dia') {
      out.push({
        day: range.from,
        x: 0,
        w: Math.max(avail, hours * 72) * zoom,
        weekend: isWeekend(range.from),
      })
      return out
    }
    if (view === 'setmana') {
      const unit = Math.max((avail - 112) / 5, 120) * zoom
      let x = 0
      for (let d = range.from; d < range.to; d += 1) {
        const we = isWeekend(d)
        const w = we ? 56 : unit
        out.push({ day: d, x, w, weekend: we })
        x += w
      }
      return out
    }
    const n = range.to - range.from
    const w = Math.max(avail / n, view === 'mes' ? 30 : 7) * zoom
    for (let i = 0; i < n; i += 1) {
      const d = range.from + i
      out.push({ day: d, x: i * w, w, weekend: isWeekend(d) })
    }
    return out
  }, [view, range, avail, hours, zoom])

  const lastCol = cols[cols.length - 1]
  const timelineW = lastCol ? lastCol.x + lastCol.w : avail
  const colByDay = useMemo(() => new Map(cols.map((c) => [c.day, c] as const)), [cols])
  const xAt = (c: Col, m: number): number => c.x + ((clamp(m, win.lo, win.hi) - win.lo) / span) * c.w

  useEffect(() => {
    const scroller = scrollRef.current
    const c = colByDay.get(day)
    if (!scroller || !c || view === 'dia') return
    if (c.x < scroller.scrollLeft || c.x + c.w > scroller.scrollLeft + avail)
      scroller.scrollLeft = Math.max(0, c.x - (avail - c.w) / 2)
  }, [day, colByDay, avail, view])

  const layout = useMemo(() => {
    if (!timeline) return null
    const perRow: Placed[][] = rows.map(() => [])
    for (const e of entries) {
      const c = colByDay.get(dayIndex(e.slot.start))
      if (!c) continue
      const m0 = minOfDay(e.slot.start)
      const m1 = Math.min(win.hi, m0 + e.slot.duration)
      const x0 = c.x + ((clamp(m0, win.lo, win.hi) - win.lo) / span) * c.w
      const x1 = c.x + ((clamp(m1, win.lo, win.hi) - win.lo) / span) * c.w
      rowKeys(e.slot, group).forEach((k, i) => {
        const r = rowIndex.get(k)
        if (r === undefined) return
        perRow[r]?.push({
          key: `${e.ghost ? 'g' : 'b'}:${e.slot.id}|${i}`,
          match: `${e.slot.id}|${i}`,
          entry: e,
          row: r,
          lane: 0,
          x: x0,
          w: Math.max(4, x1 - x0),
          y: 0,
        })
      })
    }
    const laneH = view === 'dia' ? 42 : 32
    const tops: number[] = []
    const heights: number[] = []
    const counts: number[] = []
    let acc = 0
    for (const items of perRow) {
      const h = packLanes(items) * laneH + PAD * 2
      tops.push(acc)
      heights.push(h)
      counts.push(items.filter((it) => !it.entry.ghost).length)
      acc += h
    }
    const items: Placed[] = []
    const ghosts = new Map<string, Placed>()
    perRow.forEach((list, r) => {
      for (const it of list) {
        it.y = (tops[r] ?? 0) + PAD + it.lane * laneH
        items.push(it)
        if (it.entry.ghost) ghosts.set(it.match, it)
      }
    })
    items.sort((a, b) => Number(b.entry.ghost) - Number(a.entry.ghost))
    return { items, ghosts, tops, heights, counts, height: acc, laneH }
  }, [timeline, rows, rowIndex, entries, colByDay, win, span, group, view])
  const dragged =
    preview && layout
      ? layout.items.find((it) => !it.entry.ghost && it.entry.slot.id === preview.id)
      : undefined
  const allowed = dragged ? (windowOf?.(dragged.entry.slot) ?? null) : null
  const outside =
    !!allowed &&
    !!preview &&
    (dayIndex(preview.start) < allowed[0] || dayIndex(preview.start) > allowed[1])

  const grid = useMemo(() => {
    if (timeline) return null
    const rowH = view === 'mes' ? 30 : 22
    const n = cols.length
    const cells = new Map<number, Cell>()
    const counts = rows.map(() => 0)
    let max = 1
    for (const e of entries) {
      const ci = dayIndex(e.slot.start) - range.from
      if (ci < 0 || ci >= n) continue
      for (const k of rowKeys(e.slot, group)) {
        const r = rowIndex.get(k)
        if (r === undefined) continue
        const id = r * n + ci
        const c = cells.get(id) ?? {
          row: r,
          ci,
          minutes: 0,
          count: 0,
          byStudy: new Map<string, number>(),
          changed: false,
        }
        if (e.ghost) {
          if (e.kind === 'removed') c.changed = true
        } else {
          c.minutes += e.slot.duration
          c.count += 1
          c.byStudy.set(e.slot.study, (c.byStudy.get(e.slot.study) ?? 0) + e.slot.duration)
          if (e.kind !== 'same') c.changed = true
          counts[r] = (counts[r] ?? 0) + 1
          max = Math.max(max, c.minutes)
        }
        cells.set(id, c)
      }
    }
    return { cells: [...cells.values()], rowH, height: rows.length * rowH, max, counts }
  }, [timeline, view, cols.length, rows, rowIndex, entries, range.from, group])

  const bands = useMemo(() => {
    const out: Array<{ x: number; w: number; label: string; day: number }> = []
    if (view !== 'sis') return out
    for (const c of cols) {
      const d = dateOf(c.day)
      const last = out[out.length - 1]
      if (!last || d.getUTCDate() === 1)
        out.push({
          x: c.x,
          w: c.w,
          label: `${monthName(d.getUTCMonth())} ${d.getUTCFullYear()}`,
          day: c.day,
        })
      else last.w += c.w
    }
    return out
  }, [view, cols])

  const rowHeights = layout ? layout.heights : rows.map(() => grid?.rowH ?? 30)
  const rowCounts = layout ? layout.counts : grid ? grid.counts : []
  const bodyH = layout ? layout.height : grid ? grid.height : 0
  const headH = view === 'dia' ? 30 : view === 'setmana' ? 50 : 40
  const inRange = rowCounts.reduce((a, b) => a + b, 0)

  /* ── accions ── */
  const canDrag = (s: Slot): boolean => proposed === null && timeline && !s.confirmed

  const select = (s: Slot) => {
    setSelectedId(s.id)
    onSelect(s)
  }

  const step = (dir: -1 | 1) => {
    if (view === 'dia') onDay(day + dir)
    else if (view === 'setmana') onDay(day + 7 * dir)
    else onDay(addMonths(monthStart(day), dir))
  }

  const drill = (target: View, d: number) => {
    setView(target)
    onDay(d)
  }

  const pointAt = (clientX: number): { day: number; m: number } | null => {
    const el = layerRef.current
    const fallback = cols[cols.length - 1]
    if (!el || !fallback) return null
    const x = clientX - el.getBoundingClientRect().left
    const c = cols.find((col) => x < col.x + col.w) ?? fallback
    return { day: c.day, m: win.lo + clamp((x - c.x) / c.w, 0, 1) * span }
  }

  const endDrag = () => {
    const d = dragRef.current
    dragRef.current = null
    if (d && d.el.hasPointerCapture(d.pointerId)) d.el.releasePointerCapture(d.pointerId)
    setPreview(null)
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>, s: Slot) => {
    suppressClick.current = false
    if (e.button !== 0 || !canDrag(s)) return
    const p = pointAt(e.clientX)
    if (!p) return
    dragRef.current = {
      slot: s,
      el: e.currentTarget,
      pointerId: e.pointerId,
      x0: e.clientX,
      offset: p.m - minOfDay(s.start),
      active: false,
      start: s.start,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    if (!d.active && Math.abs(e.clientX - d.x0) < 4) return
    const p = pointAt(e.clientX)
    if (!p) return
    const m = clamp(
      Math.round((p.m - d.offset) / SNAP) * SNAP,
      win.lo,
      Math.max(win.lo, win.hi - d.slot.duration),
    )
    const start = p.day * DAY + m
    if (!d.active || start !== d.start) {
      d.active = true
      d.start = start
      setPreview({ id: d.slot.id, start })
    }
  }

  const onPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    endDrag()
    if (!d.active) return
    suppressClick.current = true
    if (d.start !== d.slot.start) {
      onMove(d.slot, d.start)
      setAnnounce(
        `${d.slot.pid} ${d.slot.activity}: proposat moure a ${dayShort(dayIndex(d.start))} ${hhmm(d.start)}`,
      )
    }
  }

  const onBlockKey = (e: ReactKeyboardEvent<HTMLButtonElement>, s: Slot) => {
    if (e.key === 'Escape' && dragRef.current) {
      e.preventDefault()
      endDrag()
      suppressClick.current = true
      return
    }
    if (!e.altKey || !canDrag(s)) return
    let delta = 0
    if (e.key === 'ArrowLeft') delta = e.shiftKey ? -DAY : -SNAP
    else if (e.key === 'ArrowRight') delta = e.shiftKey ? DAY : SNAP
    else return
    e.preventDefault()
    const start = s.start + delta
    onMove(s, start)
    setAnnounce(`${s.pid} ${s.activity}: proposat moure a ${dayShort(dayIndex(start))} ${hhmm(start)}`)
  }

  const requestBlock = (resource: string, d: number) => {
    onBlock(resource, d)
    setAnnounce(`Bloqueig sol·licitat: ${resource}, ${dayLong(d)}`)
  }

  const toggleStudy = (st: string) => {
    setHidden((prev) => {
      const next = new Set(prev)
      if (next.has(st)) next.delete(st)
      else next.add(st)
      return next
    })
  }

  const resValue = blockRes !== '' && resources.includes(blockRes) ? blockRes : (resources[0] ?? '')
  const blockDayV = blockDay ?? day
  const colorOf = (st: string): string => studies.color.get(st) ?? FALLBACK

  /* ── render ── */
  let animOrder = 0

  return (
    <div className={cx('kc-root', compact && 'is-compact')}>
      <header className="kc-toolbar">
        <div className="kc-bar">
          <div className="kc-nav">
            <button
              type="button"
              className="kc-icon"
              onClick={() => step(-1)}
              aria-label="Període anterior"
            >
              <ChevronLeft size={16} aria-hidden />
            </button>
            <button
              type="button"
              className={cx('kc-btn', 'kc-today', day === TODAY && 'is-on')}
              onClick={() => onDay(TODAY)}
              title={dayLong(TODAY)}
            >
              Avui
            </button>
            <button
              type="button"
              className="kc-icon"
              onClick={() => step(1)}
              aria-label="Període següent"
            >
              <ChevronRight size={16} aria-hidden />
            </button>
          </div>
          <div className="kc-range">
            <span className="kc-range-label">{rangeLabel(view, range.from, range.to)}</span>
            <span className="kc-range-meta">
              {inRange} {inRange === 1 ? 'cita' : 'cites'}
            </span>
          </div>
          <DateField
            className="kc-date"
            value={isoDate(day)}
            onChange={(e) => {
              const v = dayFromIso(e.target.value)
              if (v !== null) onDay(v)
            }}
            aria-label="Ves a la data"
          />
          <div className="kc-spacer" />
          <div className="kc-seg" role="radiogroup" aria-label="Escala">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={view === v.id}
                className={cx('kc-seg-btn', view === v.id && 'is-on')}
                onClick={() => setView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        <div className="kc-bar">
          <div className="kc-seg" role="radiogroup" aria-label="Files">
            {GROUPS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={group === id}
                className={cx('kc-seg-btn', group === id && 'is-on')}
                onClick={() => setGroup(id)}
                title={label}
              >
                <Icon size={13} aria-hidden />
                <span className="kc-hide-narrow">{label}</span>
              </button>
            ))}
          </div>

          <label className="kc-search">
            <Search size={13} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtra: P001, RM01, A06…"
              aria-label="Filtra cites"
            />
            {query !== '' && (
              <button
                type="button"
                className="kc-clear"
                onClick={() => setQuery('')}
                aria-label="Esborra el filtre"
              >
                <X size={12} aria-hidden />
              </button>
            )}
          </label>

          <div className="kc-studies" role="group" aria-label="Estudis visibles">
            {studies.order.map((st) => (
              <button
                key={st}
                type="button"
                className={cx('kc-chip', hidden.has(st) && 'is-off')}
                aria-pressed={!hidden.has(st)}
                onClick={() => toggleStudy(st)}
                style={styled({}, { '--kc-c': colorOf(st) })}
                title={`${st} · ${studies.count.get(st) ?? 0} cites · ${studies.persons.get(st)?.size ?? 0} persones`}
              >
                <span className="kc-swatch" aria-hidden />
                <span className="kc-chip-name">{st}</span>
                <span className="kc-chip-n">{studies.count.get(st) ?? 0}</span>
              </button>
            ))}
          </div>

          <div className="kc-spacer" />

          <div className="kc-zoom" role="group" aria-label="Zoom">
            <button
              type="button"
              className="kc-icon"
              onClick={() => setZoomIx((z) => Math.max(0, z - 1))}
              disabled={zoomIx === 0}
              aria-label="Allunya"
            >
              <Minus size={14} aria-hidden />
            </button>
            <span className="kc-zoom-v" aria-live="polite">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              className="kc-icon"
              onClick={() => setZoomIx((z) => Math.min(ZOOMS.length - 1, z + 1))}
              disabled={zoomIx === ZOOMS.length - 1}
              aria-label="Apropa"
            >
              <Plus size={14} aria-hidden />
            </button>
          </div>

          <details className="kc-pop" ref={popRef}>
            <summary className="kc-btn">
              <Lock size={13} aria-hidden />
              <span>Bloquejar</span>
            </summary>
            <div className="kc-pop-body" role="group" aria-label="Bloquejar un recurs durant un dia">
              <label className="kc-field">
                <span>Recurs</span>
                <select value={resValue} onChange={(e) => setBlockRes(e.target.value)}>
                  {resources.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
              <label className="kc-field">
                <span>Dia</span>
                <DateField
                  aria-label="Dia"
                  value={isoDate(blockDayV)}
                  onChange={(e) => {
                    const v = dayFromIso(e.target.value)
                    if (v !== null) setBlockDay(v)
                  }}
                />
              </label>
              <button
                type="button"
                className="kc-btn is-alert"
                disabled={resValue === ''}
                onClick={() => {
                  requestBlock(resValue, blockDayV)
                  if (popRef.current) popRef.current.open = false
                }}
              >
                Bloqueja el dia
              </button>
            </div>
          </details>
        </div>

        {diff && (
          <div className="kc-proposal" role="status">
            <span className="kc-pulse" aria-hidden />
            <strong>Proposta</strong>
            {diff.moved + diff.added + diff.removed.length === 0 ? (
              <span className="kc-pmeta">sense canvis respecte a l'agenda actual</span>
            ) : (
              <span className="kc-pmeta">
                {diff.moved} {diff.moved === 1 ? 'canviada' : 'canviades'}
                {diff.added > 0 && ` · ${diff.added} ${diff.added === 1 ? 'nova' : 'noves'}`}
                {diff.removed.length > 0 &&
                  ` · ${diff.removed.length} ${diff.removed.length === 1 ? 'retirada' : 'retirades'}`}
                {` · ${diff.people.size} ${diff.people.size === 1 ? 'persona' : 'persones'}`}
              </span>
            )}
            <span className="kc-legend">
              <i className="kc-lg kc-lg-moved" aria-hidden /> canvi
              <i className="kc-lg kc-lg-ghost" aria-hidden /> original
              <i className="kc-lg kc-lg-removed" aria-hidden /> retirada
            </span>
            <button
              type="button"
              className="kc-btn kc-btn-sm"
              aria-pressed={showGhosts}
              onClick={() => setShowGhosts((v) => !v)}
            >
              {showGhosts ? <Eye size={13} aria-hidden /> : <EyeOff size={13} aria-hidden />}
              Originals
            </button>
            <span className="kc-pnote">Arrossegar està desactivat mentre hi ha una proposta.</span>
          </div>
        )}
      </header>

      <div className="kc-scroll" ref={scrollRef}>
        <div className="kc-canvas" style={{ width: labelW + timelineW }}>
          <div className="kc-head" style={{ height: headH }}>
            <div className="kc-corner" style={{ width: labelW }}>
              {group === 'persones' ? 'Persona' : group === 'recursos' ? 'Recurs' : 'Estudi'}
            </div>
            <div className="kc-axis" style={{ width: timelineW }}>
              {timeline &&
                cols.map((c) => {
                  const hourW = c.w / hours
                  const stepMin = hourW >= 30 ? 60 : hourW >= 22 ? 120 : hourW >= 14 ? 240 : 0
                  const ticks: number[] = []
                  if (stepMin > 0) for (let m = win.lo; m < win.hi; m += stepMin) ticks.push(m)
                  const d = dateOf(c.day)
                  return (
                    <div
                      key={c.day}
                      className={cx(
                        'kc-axcol',
                        c.weekend && 'is-weekend',
                        c.day === TODAY && 'is-today',
                        c.day === day && 'is-focus',
                      )}
                      style={{ left: c.x, width: c.w }}
                    >
                      {view === 'setmana' && (
                        <button
                          type="button"
                          className="kc-axday"
                          onClick={() => drill('dia', c.day)}
                          title={cap(dayLong(c.day))}
                        >
                          <span className="kc-axwd">{WD_SHORT[d.getUTCDay()]}</span>
                          <span className="kc-axn">{d.getUTCDate()}</span>
                          {!c.weekend && c.w > 150 && (
                            <span className="kc-axm">{MONTHS_SHORT[d.getUTCMonth()]}</span>
                          )}
                          {c.day === TODAY && <span className="kc-today-pill">avui</span>}
                        </button>
                      )}
                      {!c.weekend && (
                        <div className="kc-ticks">
                          {ticks.map((m) => (
                            <span
                              key={m}
                              className="kc-tick"
                              style={{ left: ((m - win.lo) / span) * c.w }}
                            >
                              {view === 'dia' ? hhmm(m) : String(Math.floor(m / 60))}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}

              {view === 'mes' &&
                cols.map((c) => {
                  const d = dateOf(c.day)
                  return (
                    <button
                      key={c.day}
                      type="button"
                      className={cx(
                        'kc-mday',
                        c.weekend && 'is-weekend',
                        c.day === TODAY && 'is-today',
                        c.day === day && 'is-focus',
                      )}
                      style={{ left: c.x, width: c.w }}
                      onClick={() => drill('dia', c.day)}
                      title={cap(dayLong(c.day))}
                    >
                      <span className="kc-mwd">{WD_INIT[d.getUTCDay()]}</span>
                      <span className="kc-mn">{d.getUTCDate()}</span>
                    </button>
                  )
                })}

              {view === 'sis' && (
                <>
                  {bands.map((b) => (
                    <button
                      key={b.day}
                      type="button"
                      className="kc-band"
                      style={{ left: b.x, width: b.w }}
                      onClick={() => drill('mes', b.day)}
                      title={`Obre ${b.label}`}
                    >
                      {b.label}
                    </button>
                  ))}
                  {cols.map((c) =>
                    isoWeekday(c.day) === 1 || c.day === TODAY ? (
                      <button
                        key={c.day}
                        type="button"
                        className={cx('kc-wtick', c.day === TODAY && 'is-today')}
                        style={{ left: c.x }}
                        onClick={() => drill('setmana', c.day)}
                        title={`Setmana del ${dayLong(c.day)}`}
                        tabIndex={-1}
                      >
                        {c.w * 7 >= 22 ? dateOf(c.day).getUTCDate() : ''}
                      </button>
                    ) : null,
                  )}
                </>
              )}
            </div>
          </div>

          <div className="kc-body" style={{ height: Math.max(bodyH, 1) }}>
            <div className="kc-labels" style={{ width: labelW }}>
              {rows.map((r, i) => {
                const changes = rowChanges.get(r.key) ?? 0
                const n = rowCounts[i] ?? 0
                const sub =
                  group === 'persones'
                    ? (r.study ?? '')
                    : group === 'estudis'
                      ? `${studies.persons.get(r.key)?.size ?? 0} persones · ${n} aquí`
                      : `${n} ${n === 1 ? 'cita' : 'cites'}`
                return (
                  <div
                    key={r.key}
                    className="kc-label"
                    style={styled(
                      { height: rowHeights[i] ?? 30 },
                      { '--kc-c': r.study ? colorOf(r.study) : 'var(--kc-faint)' },
                    )}
                  >
                    <span className="kc-dot" aria-hidden />
                    <span className="kc-label-text">
                      <span className="kc-label-main">{r.label}</span>
                      {!compact && (rowHeights[i] ?? 0) >= 30 && (
                        <span className="kc-label-sub">{sub}</span>
                      )}
                    </span>
                    {changes > 0 && (
                      <span
                        className="kc-badge"
                        title={`${changes} ${changes === 1 ? 'canvi' : 'canvis'} a la proposta`}
                      >
                        {changes}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>

            <div
              className="kc-layer"
              ref={layerRef}
              style={{ width: timelineW, height: Math.max(bodyH, 1) }}
            >
              {cols.map((c) => {
                const hourW = c.w / hours
                const bg: CSSProperties = timeline
                  ? {
                      left: c.x,
                      width: c.w,
                      backgroundSize:
                        view === 'dia' ? `${hourW}px 100%, ${hourW / 2}px 100%` : `${hourW}px 100%`,
                    }
                  : { left: c.x, width: c.w }
                return (
                  <div
                    key={c.day}
                    className={cx(
                      'kc-colbg',
                      timeline ? (view === 'dia' ? 'is-day' : 'is-week') : 'is-grid',
                      c.weekend && 'is-weekend',
                      c.day === TODAY && 'is-today',
                      !timeline && isoWeekday(c.day) === 1 && 'is-monday',
                    )}
                    style={bg}
                  />
                )
              })}

              {rows.map((r, i) => {
                const top = layout ? (layout.tops[i] ?? 0) : i * (grid?.rowH ?? 30)
                const h = rowHeights[i] ?? 30
                return (
                  <div key={r.key} className="kc-rowbg" style={{ top, height: h }}>
                    {timeline &&
                      group === 'recursos' &&
                      r.key !== '—' &&
                      cols.map((c) => (
                        <button
                          key={c.day}
                          type="button"
                          className="kc-lock"
                          style={{ left: c.x + c.w - 19 }}
                          onClick={() => requestBlock(r.key, c.day)}
                          aria-label={`Bloquejar ${r.key} el ${dayLong(c.day)}`}
                          title={`Bloquejar ${r.key} · ${dayShort(c.day)}`}
                        >
                          <Lock size={10} aria-hidden />
                        </button>
                      ))}
                  </div>
                )
              })}

              {layout && diff && showGhosts && (
                <svg className="kc-links" width={timelineW} height={layout.height} aria-hidden>
                  {layout.items.map((it) => {
                    if (it.entry.ghost || it.entry.kind !== 'moved') return null
                    const g = layout.ghosts.get(it.match)
                    if (!g) return null
                    const half = (layout.laneH - 4) / 2
                    const yA = g.y + half
                    const yB = it.y + half
                    const fwd = it.x >= g.x
                    const xA = fwd ? g.x + g.w : g.x
                    const xB = fwd ? it.x : it.x + it.w
                    const mx = (xA + xB) / 2
                    return (
                      <path
                        key={`${it.key}:${propSeq}`}
                        className={cx(animating && 'is-anim')}
                        d={`M${xA},${yA} C${mx},${yA} ${mx},${yB} ${xB},${yB}`}
                      />
                    )
                  })}
                </svg>
              )}

              {layout &&
                dragged &&
                allowed &&
                (() => {
                  const r = layout.tops.findIndex(
                    (top, i) => dragged.y >= top && dragged.y < top + (layout.heights[i] ?? 0),
                  )
                  const on = cols.filter((c) => c.day >= allowed[0] && c.day <= allowed[1])
                  if (r < 0 || !on.length) return null
                  const last = on[on.length - 1]
                  return (
                    <div
                      className="kc-window"
                      aria-hidden
                      style={{
                        left: on[0].x,
                        top: layout.tops[r],
                        width: last.x + last.w - on[0].x,
                        height: layout.heights[r],
                      }}
                    >
                      <span>
                        Finestra del protocol · {dayShort(allowed[0])} – {dayShort(allowed[1])}
                      </span>
                    </div>
                  )
                })()}

              {layout &&
                layout.items.map((it) => {
                  const s = it.entry.slot
                  const h = layout.laneH - 4
                  const base = { left: it.x, top: it.y, width: it.w, height: h }
                  const cvar = { '--kc-c': colorOf(s.study) }

                  if (it.entry.ghost) {
                    if (it.entry.kind === 'removed') {
                      return (
                        <button
                          key={`${it.key}:${propSeq}`}
                          type="button"
                          className="kc-ghost is-removed"
                          style={styled(base, cvar)}
                          onClick={() => select(s)}
                          aria-label={`Retirada a la proposta: ${describe(s)}`}
                          title={`Retirada · ${describe(s)}`}
                        >
                          {it.w >= 44 && <span className="kc-ghost-t">{blockText(s, group)[0]}</span>}
                        </button>
                      )
                    }
                    return (
                      <div
                        key={`${it.key}:${propSeq}`}
                        className="kc-ghost"
                        style={styled(base, cvar)}
                        title={`Posició original · ${describe(s)}`}
                        aria-hidden
                      />
                    )
                  }

                  const isDragged = preview !== null && preview.id === s.id
                  let x = it.x
                  if (isDragged && preview) {
                    const c = colByDay.get(dayIndex(preview.start))
                    if (c) x = xAt(c, minOfDay(preview.start))
                  }
                  const vars: Record<string, string> = { ...cvar }
                  let anim: string | false = false
                  if (animating && it.entry.kind !== 'same') {
                    const g = layout.ghosts.get(it.match)
                    const delay = `${Math.min(animOrder * 14, 420)}ms`
                    animOrder += 1
                    vars['--kc-delay'] = delay
                    if (g && it.entry.kind === 'moved') {
                      anim = 'kc-anim'
                      vars['--kc-dx'] = `${g.x - it.x}px`
                      vars['--kc-dy'] = `${g.y - it.y}px`
                    } else {
                      anim = 'kc-enter'
                    }
                  }
                  const [t1, t2] = blockText(s, group)
                  const line2 =
                    isDragged && preview
                      ? `→ ${dayShort(dayIndex(preview.start))} ${hhmm(preview.start)}${outside ? ' · fora de finestra' : ''}`
                      : view === 'dia'
                        ? `${hhmm(s.start)}–${hhmm(s.start + s.duration)} · ${t2}`
                        : t2
                  const draggable = canDrag(s)
                  const kindLabel =
                    it.entry.kind === 'moved'
                      ? 'Canviada a la proposta: '
                      : it.entry.kind === 'new'
                        ? 'Nova a la proposta: '
                        : ''
                  const help = draggable ? ' · Arrossega o Alt+←/→ (5 min), Alt+Maj+←/→ (1 dia)' : ''
                  return (
                    <button
                      key={`${it.key}:${propSeq}`}
                      type="button"
                      className={cx(
                        'kc-block',
                        it.w < 26 && 'is-tiny',
                        it.w >= 26 && it.w < 58 && 'is-narrow',
                        s.confirmed && 'is-confirmed',
                        family[s.id] && 'fam-' + family[s.id],
                        it.entry.kind === 'moved' && 'is-moved',
                        it.entry.kind === 'new' && 'is-new',
                        draggable && 'is-draggable',
                        isDragged && 'is-dragging',
                        isDragged && outside && 'is-outside',
                        selectedId === s.id && 'is-selected',
                        anim,
                      )}
                      style={styled({ ...base, left: x }, vars)}
                      onPointerDown={(e) => onPointerDown(e, s)}
                      onPointerMove={onPointerMove}
                      onPointerUp={onPointerUp}
                      onPointerCancel={endDrag}
                      onKeyDown={(e) => onBlockKey(e, s)}
                      onClick={() => {
                        if (suppressClick.current) {
                          suppressClick.current = false
                          return
                        }
                        select(s)
                      }}
                      aria-label={`${kindLabel}${describe(s)}`}
                      title={`${kindLabel}${describe(s)}${help}`}
                    >
                      {it.w >= 26 && (
                        <span className="kc-b1">
                          {s.confirmed && it.w >= 44 && <Pin size={10} aria-hidden className="kc-pin" />}
                          {it.w < 100 ? (group === 'persones' ? shortActivity(s, it.w) : s.pid) : t1}
                        </span>
                      )}
                      {it.w >= 70 && line2 !== '' && (
                        <span className="kc-b2">{it.w < 120 && !isDragged ? hhmm(s.start) : line2}</span>
                      )}
                    </button>
                  )
                })}

              {grid &&
                grid.cells.map((c) => {
                  const col = cols[c.ci]
                  const row = rows[c.row]
                  if (!col || !row) return null
                  let dominant = ''
                  let best = -1
                  for (const [st, m] of c.byStudy) {
                    if (m > best) {
                      best = m
                      dominant = st
                    }
                  }
                  const pct = c.count === 0 ? 0 : Math.round(18 + (72 * c.minutes) / grid.max)
                  const target: View = view === 'mes' ? 'dia' : 'setmana'
                  const label = `${row.label} · ${dayLong(col.day)} · ${c.count} ${c.count === 1 ? 'cita' : 'cites'} · ${c.minutes} min${c.changed ? ' · amb canvis a la proposta' : ''}`
                  return (
                    <button
                      key={`${c.row}:${c.ci}`}
                      type="button"
                      tabIndex={-1}
                      className={cx(
                        'kc-cell',
                        c.count === 0 && 'is-empty',
                        c.changed && 'is-changed',
                        pct > 58 && 'is-dense',
                      )}
                      style={styled(
                        {
                          left: col.x + 1,
                          top: c.row * grid.rowH + 3,
                          width: Math.max(2, col.w - 2),
                          height: grid.rowH - 6,
                        },
                        { '--kc-c': dominant ? colorOf(dominant) : FALLBACK, '--kc-p': `${pct}%` },
                      )}
                      onClick={() => drill(target, col.day)}
                      aria-label={label}
                      title={label}
                    >
                      {view === 'mes' && col.w >= 22 && c.count > 0 && <span>{c.count}</span>}
                    </button>
                  )
                })}
            </div>
          </div>

          {rows.length === 0 && (
            <div className="kc-empty">
              {slots.length === 0
                ? 'No hi ha cites per mostrar.'
                : 'Cap cita coincideix amb els filtres.'}
            </div>
          )}
        </div>
      </div>

      <footer className="kc-foot">
        {timeline && !proposed && (
          <span>
            Arrossega una cita per proposar-ne una hora nova · Alt+←/→ 5 min · Alt+Maj+←/→ 1 dia
          </span>
        )}
        {timeline && group === 'recursos' && (
          <span>Passa per una fila i usa el cadenat per bloquejar el recurs aquell dia</span>
        )}
        {!timeline && <span>Intensitat = minuts ocupats · clica una casella per obrir-la</span>}
        <span className="kc-foot-legend">
          <Pin size={10} aria-hidden /> confirmada
        </span>
        <span className="kc-foot-legend">
          <i className="kc-fam fam-ok" /> família confirma <i className="kc-fam fam-wait" /> sense
          resposta <i className="kc-fam fam-no" /> no pot
        </span>
      </footer>

      <div className="kc-sr" aria-live="polite">
        {announce}
      </div>
    </div>
  )
}
