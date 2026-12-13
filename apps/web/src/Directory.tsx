import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  Building2,
  CalendarDays,
  Check,
  Circle,
  Clock,
  FileText,
  Layers,
  Lock,
  Search,
  User,
  Users,
  X,
} from 'lucide-react'
import type { Slot, Catalog } from './types'
import './directory.css'

/* ───────────────────────── tipus i constants ───────────────────────── */

type Row = Record<string, string>
type View = 'participants' | 'studies' | 'resources'

export interface DirectoryProps {
  onVisit: (selection: { pid: string; visit: string }) => void
  onAmend: () => void
  view: View
  slots: Slot[]
  catalog: Catalog
  onSelect: (slot: Slot) => void
  onBlock: (resource: string, day: number) => void
  onCalendar: (day: number) => void
}

const NEURO = 'NEURO-RUTA-02'
const IMAGING = 'IMAGEN-PILOTO'
const DAY = 1440
const MS_DAY = 86_400_000
/** Origen de `Slot.start`: 2027-01-31 00:00 local, tractat com UTC. Dia 1 = 1 de febrer de 2027. */
const BASE = Date.UTC(2027, 0, 31)
/** Preparació posterior per recurs (LLEGEIX-ME: 10 min). */
const PREP = 10

const WD_SHORT = ['dg.', 'dl.', 'dt.', 'dc.', 'dj.', 'dv.', 'ds.']
const WD_ISO = ['', 'Dl', 'Dt', 'Dc', 'Dj', 'Dv', 'Ds', 'Dg']
const MONTHS = [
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

/* ───────────────────────── utilitats ───────────────────────── */

/** Llegeix una columna tolerant el BOM del primer camp dels CSV oficials. */
function f(row: Row | undefined | null, key: string): string {
  if (!row) return ''
  const v = row[key] ?? row['﻿' + key]
  return typeof v === 'string' ? v.trim() : ''
}

const pad = (n: number) => String(n).padStart(2, '0')
const dayOf = (minute: number) => Math.floor(minute / DAY)
const dateOf = (day: number) => new Date(BASE + day * MS_DAY)
function isoWd(day: number): number {
  const w = dateOf(day).getUTCDay()
  return w === 0 ? 7 : w
}
function fmtDay(day: number): string {
  const d = dateOf(day)
  return `${WD_SHORT[d.getUTCDay()] ?? ''} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ''}`
}
function fmtDate(day: number): string {
  const d = dateOf(day)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ''}`
}
function fmtTime(minute: number): string {
  const t = ((minute % DAY) + DAY) % DAY
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`
}
function fmtDur(min: number): string {
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${pad(m)} min` : `${h} h`
}
const fmtInt = (n: number) => n.toLocaleString('ca-ES')
function hm(s: string): number | null {
  const r = /^(\d{1,2}):(\d{2})$/.exec(s)
  return r ? Number(r[1]) * 60 + Number(r[2]) : null
}
function isoDay(s: string): number | null {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!r) return null
  return Math.round((Date.UTC(Number(r[1]), Number(r[2]) - 1, Number(r[3])) - BASE) / MS_DAY)
}
function splitList(s: string): string[] {
  return s
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean)
}
function norm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}
function matches(q: string, ...fields: string[]): boolean {
  const n = norm(q.trim())
  if (!n) return true
  return fields.some((x) => norm(x).includes(n))
}
function offset(anchor: string, n: string): string {
  const v = Number(n)
  if (!Number.isFinite(v)) return `${anchor} ${n}`
  return v === 0 ? anchor : `${anchor}${v > 0 ? '+' : '−'}${Math.abs(v)}`
}
const studyShort = (s: string) => (s === NEURO ? 'NEURO' : s === IMAGING ? 'IMAGEN' : s)
const studyTone = (s: string) => (s === NEURO ? 'neuro' : s === IMAGING ? 'imaging' : 'other')

/* ───────────────────────── protocol d'imatge ───────────────────────── */

interface ImagingVisit {
  id: string
  activity: string
  window: [number, number] | null
  afterDays: number | null
}
interface ImagingProto {
  study: string
  version: string
  origin: string
  synthetic: boolean | null
  participants: string[]
  weekdays: number[]
  hours: [string, string] | null
  visits: ImagingVisit[]
  amendment: { version: string; visit: string; extendDays: number | null } | null
  pet: {
    team: string
    room: string
    extendFrom: string
    extendUntil: string
    additionalWeekdays: number[]
    additionalHours: [string, string] | null
  } | null
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
const str = (x: unknown) => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '')
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const nums = (x: unknown) =>
  Array.isArray(x) ? x.filter((v): v is number => typeof v === 'number') : []
const strs = (x: unknown) =>
  Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []
function strPair(x: unknown): [string, string] | null {
  const a = strs(x)
  return a.length >= 2 && a[0] !== undefined && a[1] !== undefined ? [a[0], a[1]] : null
}
function numPair(x: unknown): [number, number] | null {
  const a = nums(x)
  return a.length >= 2 && a[0] !== undefined && a[1] !== undefined ? [a[0], a[1]] : null
}

function parseImaging(raw: unknown): ImagingProto | null {
  if (!isObj(raw)) return null
  const rawVisits = raw['visits']
  const rawAmendment = raw['amendment']
  const rawPet = raw['pet_policy']
  const synthetic = raw['synthetic']
  const visits: ImagingVisit[] = Array.isArray(rawVisits)
    ? rawVisits.filter(isObj).map((v) => ({
        id: str(v['id']),
        activity: str(v['activity']),
        window: numPair(v['window']),
        afterDays: num(v['after_days']),
      }))
    : []
  const am = isObj(rawAmendment) ? rawAmendment : null
  const pet = isObj(rawPet) ? rawPet : null
  return {
    study: str(raw['study']) || IMAGING,
    version: str(raw['version']),
    origin: str(raw['origin']),
    synthetic: typeof synthetic === 'boolean' ? synthetic : null,
    participants: strs(raw['participants']),
    weekdays: nums(raw['weekdays']),
    hours: strPair(raw['hours']),
    visits,
    amendment: am
      ? { version: str(am['version']), visit: str(am['visit']), extendDays: num(am['extend_days']) }
      : null,
    pet: pet
      ? {
          team: str(pet['team']),
          room: str(pet['room']),
          extendFrom: str(pet['extend_from']),
          extendUntil: str(pet['extend_until']),
          additionalWeekdays: nums(pet['additional_weekdays']),
          additionalHours: strPair(pet['additional_hours']),
        }
      : null,
  }
}

/* ───────────────────────── model derivat ───────────────────────── */

interface Avail {
  wd: number
  from: number
  to: number
}
interface DayLoad {
  day: number
  first: number
  last: number
  active: number
  count: number
  pending: number
  nps: boolean
  visits: string[]
}
interface Person {
  key: string
  pid: string
  study: string
  row: Row | null
  avail: Avail[]
  availSource: 'csv' | 'protocol' | 'none'
  slots: Slot[]
  loads: DayLoad[]
  maxActive: number | null
  companion: boolean
  d0: number | null
  outside: Slot[]
  overDays: number
  pending: number
}
interface Model {
  blocks: Catalog['blocks']
  activities: Map<string, Row>
  imaging: ImagingProto | null
  people: Person[]
  resources: Row[]
  byResource: Map<string, Slot[]>
  range: { from: number; to: number }
  studies: string[]
}

function activityName(m: Model, id: string): string {
  return f(m.activities.get(id), 'nom') || id
}
function activityGroups(m: Model, id: string): string[] {
  return splitList(f(m.activities.get(id), 'grups_simultanis'))
}

function dayLoads(slots: Slot[], npsActivities: Set<string>): DayLoad[] {
  const map = new Map<number, DayLoad>()
  for (const s of slots) {
    const d = dayOf(s.start)
    const cur = map.get(d) ?? {
      day: d,
      first: s.start,
      last: s.start + s.duration,
      active: 0,
      count: 0,
      pending: 0,
      nps: false,
      visits: [],
    }
    cur.first = Math.min(cur.first, s.start)
    cur.last = Math.max(cur.last, s.start + s.duration)
    cur.active += s.duration
    cur.count += 1
    if (!s.confirmed) cur.pending += 1
    if (npsActivities.has(s.activity)) cur.nps = true
    if (!cur.visits.includes(s.visit)) cur.visits.push(s.visit)
    map.set(d, cur)
  }
  return [...map.values()].sort((a, b) => a.day - b.day)
}

function buildModel(slots: Slot[], catalog: Catalog): Model {
  const activities = new Map<string, Row>()
  for (const a of catalog.activities) {
    const id = f(a, 'activity_id')
    if (id) activities.set(id, a)
  }
  const npsActivities = new Set<string>()
  for (const [id, a] of activities)
    if (splitList(f(a, 'grups_simultanis')).includes('NPS')) npsActivities.add(id)

  const imaging = parseImaging(catalog.imaging)
  const sorted = [...slots].sort((a, b) => a.start - b.start || a.pid.localeCompare(b.pid))

  const bySubject = new Map<string, Slot[]>()
  const byResource = new Map<string, Slot[]>()
  for (const s of sorted) {
    const k = `${s.study}|${s.pid}`
    const list = bySubject.get(k)
    if (list) list.push(s)
    else bySubject.set(k, [s])
    for (const r of s.resources) {
      const rl = byResource.get(r)
      if (rl) rl.push(s)
      else byResource.set(r, [s])
    }
  }

  const people = new Map<string, Person>()
  const make = (
    pid: string,
    study: string,
    row: Row | null,
    avail: Avail[],
    src: Person['availSource'],
  ) => {
    const key = `${study}|${pid}`
    const own = bySubject.get(key) ?? []
    const maxRaw = Number(f(row, 'max_min_actius_dia'))
    const maxActive = row && Number.isFinite(maxRaw) && maxRaw > 0 ? maxRaw : null
    const loads = dayLoads(own, npsActivities)
    const outside = avail.length
      ? own.filter((s) => {
          const wd = isoWd(dayOf(s.start))
          const a = s.start % DAY
          const b = a + s.duration
          return !avail.some((w) => w.wd === wd && w.from <= a && b <= w.to)
        })
      : []
    const d0Slot = study === NEURO ? own.find((s) => s.visit === 'B' && s.activity === 'A09') : undefined
    people.set(key, {
      key,
      pid,
      study,
      row,
      avail,
      availSource: src,
      slots: own,
      loads,
      maxActive,
      companion: f(row, 'acompanyant_nps') === 'YES',
      d0: d0Slot ? dayOf(d0Slot.start) : null,
      outside,
      overDays: maxActive === null ? 0 : loads.filter((l) => l.active > maxActive).length,
      pending: own.filter((s) => !s.confirmed).length,
    })
  }

  for (const row of catalog.people) {
    const pid = f(row, 'participant_id')
    if (!pid) continue
    const study = f(row, 'study_id') || NEURO
    const avail: Avail[] = []
    for (const a of catalog.availability) {
      if (f(a, 'participant_id') !== pid) continue
      const wd = Number(f(a, 'dia_setmana_iso'))
      const from = hm(f(a, 'inici'))
      const to = hm(f(a, 'fi'))
      if (wd >= 1 && wd <= 7 && from !== null && to !== null) avail.push({ wd, from, to })
    }
    make(pid, study, row, avail, avail.length ? 'csv' : 'none')
  }
  if (imaging) {
    const from = imaging.hours ? hm(imaging.hours[0]) : null
    const to = imaging.hours ? hm(imaging.hours[1]) : null
    const avail: Avail[] =
      from !== null && to !== null ? imaging.weekdays.map((wd) => ({ wd, from, to })) : []
    for (const pid of imaging.participants) {
      if (!people.has(`${imaging.study}|${pid}`))
        make(pid, imaging.study, null, avail, avail.length ? 'protocol' : 'none')
    }
  }
  for (const s of sorted) {
    if (!people.has(`${s.study}|${s.pid}`)) make(s.pid, s.study, null, [], 'none')
  }

  const studyOrder = (s: string) => (s === NEURO ? 0 : s === IMAGING ? 1 : 2)
  const list = [...people.values()].sort(
    (a, b) =>
      studyOrder(a.study) - studyOrder(b.study) ||
      a.study.localeCompare(b.study) ||
      a.pid.localeCompare(b.pid),
  )

  const studies: string[] = []
  if (catalog.people.length || catalog.visits.length) studies.push(NEURO)
  if (imaging) studies.push(imaging.study)
  for (const p of list) if (!studies.includes(p.study)) studies.push(p.study)
  studies.sort((a, b) => studyOrder(a) - studyOrder(b) || a.localeCompare(b))

  let from = Infinity
  let to = -Infinity
  for (const s of sorted) {
    from = Math.min(from, dayOf(s.start))
    to = Math.max(to, dayOf(s.start + Math.max(s.duration - 1, 0)))
  }
  const range = Number.isFinite(from) ? { from, to } : { from: 1, to: 28 }

  return {
    blocks: catalog.blocks,
    activities,
    imaging,
    people: list,
    resources: catalog.resources,
    byResource,
    range,
    studies,
  }
}

/* ───────────────────────── peces comunes ───────────────────────── */

function SearchBox(props: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="kd-search">
      <Search size={14} aria-hidden />
      <input
        type="search"
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
        aria-label={props.placeholder}
      />
      {props.value && (
        <button
          type="button"
          className="kd-search__clear"
          onClick={() => props.onChange('')}
          aria-label="Esborra la cerca"
        >
          <X size={12} />
        </button>
      )}
    </label>
  )
}

interface ChipOption<T extends string> {
  id: T
  label: string
  count?: number
}
function Chips<T extends string>(props: {
  options: ChipOption<T>[]
  value: T
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="kd-chips" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={props.value === o.id}
          className="kd-chip"
          onClick={() => props.onChange(o.id)}
        >
          {o.label}
          {o.count !== undefined && <span className="kd-chip__n">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

function Tag(props: { study: string }) {
  return <span className={`kd-tag kd-tag--${studyTone(props.study)}`}>{studyShort(props.study)}</span>
}

function Section(props: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="kd-section">
      <header className="kd-section__head">
        <h3>{props.title}</h3>
        {props.aside}
      </header>
      {props.children}
    </section>
  )
}

function Fact(props: { label: string; value: ReactNode; tone?: 'alert' | 'ok' | undefined }) {
  return (
    <div className={`kd-fact${props.tone ? ` kd-fact--${props.tone}` : ''}`}>
      <dt>{props.label}</dt>
      <dd>{props.value}</dd>
    </div>
  )
}

function Empty(props: { children: ReactNode }) {
  return <p className="kd-empty">{props.children}</p>
}

function Status(props: { confirmed: boolean }) {
  return props.confirmed ? (
    <span className="kd-status kd-status--ok" title="Confirmada">
      <Check size={12} aria-hidden />
      <span className="kd-sr">Confirmada</span>
    </span>
  ) : (
    <span className="kd-status" title="Pendent de confirmar">
      <Circle size={10} aria-hidden />
      <span className="kd-sr">Pendent</span>
    </span>
  )
}

function SlotRow(props: {
  slot: Slot
  model: Model
  onSelect: (s: Slot) => void
  showPerson?: boolean
  showDay?: boolean
}) {
  const { slot: s, model } = props
  return (
    <li>
      <button type="button" className="kd-slot" onClick={() => props.onSelect(s)}>
        <span className="kd-slot__time">
          {props.showDay && <span className="kd-slot__day">{fmtDay(dayOf(s.start))}</span>}
          {fmtTime(s.start)}–{fmtTime(s.start + s.duration)}
        </span>
        {props.showPerson && (
          <span className="kd-slot__who">
            {s.pid} <Tag study={s.study} />
          </span>
        )}
        <span className="kd-slot__what">
          <span className="kd-slot__act">{activityName(model, s.activity)}</span>
          <span className="kd-slot__sub">
            {s.visit} · {s.activity} · {fmtDur(s.duration)}
          </span>
        </span>
        <span className="kd-slot__res">{s.resources.join(' · ')}</span>
        <Status confirmed={s.confirmed} />
      </button>
    </li>
  )
}

/* ───────────────────────── participants ───────────────────────── */

type StudyFilter = 'all' | string

function ParticipantsView(props: {
  onVisit: DirectoryProps['onVisit']
  model: Model
  selected: string | null
  onPick: (key: string) => void
  query: string
  onQuery: (q: string) => void
  study: StudyFilter
  onStudy: (s: StudyFilter) => void
  alertsOnly: boolean
  onAlertsOnly: (v: boolean) => void
  onSelect: (s: Slot) => void
  onCalendar: (d: number) => void
}) {
  const { model } = props
  const list = model.people.filter(
    (p) =>
      (props.study === 'all' || p.study === props.study) &&
      (!props.alertsOnly || p.overDays > 0 || p.outside.length > 0) &&
      matches(props.query, p.pid, p.study, f(p.row, 'estat'), f(p.row, 'preferencia')),
  )
  const current = list.find((p) => p.key === props.selected) ?? list[0] ?? null
  const options: ChipOption<StudyFilter>[] = [
    { id: 'all', label: 'Tots', count: model.people.length },
    ...model.studies.map((s) => ({
      id: s,
      label: studyShort(s),
      count: model.people.filter((p) => p.study === s).length,
    })),
  ]

  return (
    <div className="kd-split">
      <aside className="kd-pane kd-pane--list" aria-label="Participants">
        <div className="kd-toolbar">
          <SearchBox
            value={props.query}
            onChange={props.onQuery}
            placeholder="Cerca participant, estat…"
          />
          <Chips label="Estudi" options={options} value={props.study} onChange={props.onStudy} />
          <label className="kd-toggle">
            <input
              type="checkbox"
              checked={props.alertsOnly}
              onChange={(e) => props.onAlertsOnly(e.target.checked)}
            />
            Només amb alertes
          </label>
        </div>
        <ul className="kd-list kd-scroll">
          {list.map((p) => {
            const alert = p.overDays > 0 || p.outside.length > 0
            const first = p.loads[0]
            return (
              <li key={p.key}>
                <button
                  type="button"
                  className="kd-row"
                  aria-current={current?.key === p.key ? 'true' : undefined}
                  onClick={() => props.onPick(p.key)}
                >
                  <span className="kd-row__main">
                    <span className="kd-row__id">{p.pid}</span>
                    <Tag study={p.study} />
                    {alert && <span className="kd-dot kd-dot--alert" title="Té alertes" />}
                  </span>
                  <span className="kd-row__meta">
                    {p.loads.length
                      ? `${p.loads.length} dies · ${fmtDur(p.slots.reduce((a, s) => a + s.duration, 0))}`
                      : 'Sense cites'}
                    {first ? ` · des de ${fmtDate(first.day)}` : ''}
                  </span>
                </button>
              </li>
            )
          })}
          {!list.length && <Empty>Cap participant coincideix amb els filtres.</Empty>}
        </ul>
      </aside>
      <section className="kd-pane kd-pane--detail kd-scroll" aria-live="polite">
        {current ? (
          <PersonCard
            key={current.key}
            onVisit={props.onVisit}
            person={current}
            model={model}
            onSelect={props.onSelect}
            onCalendar={props.onCalendar}
          />
        ) : (
          <Empty>Selecciona un participant.</Empty>
        )}
      </section>
    </div>
  )
}

type SlotFilter = 'all' | 'pending' | 'confirmed'

function PersonCard(props: {
  onVisit: DirectoryProps['onVisit']
  person: Person
  model: Model
  onSelect: (s: Slot) => void
  onCalendar: (d: number) => void
}) {
  const { person: p, model } = props
  const [filter, setFilter] = useState<SlotFilter>('all')
  const [visit, setVisit] = useState<string>('all')
  const row = p.row
  const d0Pref = isoDay(f(row, 'd0_preferit'))
  const d0Min = isoDay(f(row, 'd0_min'))
  const d0Max = isoDay(f(row, 'd0_max'))
  const totalActive = p.slots.reduce((a, s) => a + s.duration, 0)
  const totalStay = p.loads.reduce((a, l) => a + (l.last - l.first), 0)
  const peak = p.loads.reduce((a, l) => Math.max(a, l.active), 0)
  const companionDays = p.companion ? p.loads.filter((l) => l.nps).length : 0
  const visitIds = [...new Set(p.slots.map((s) => s.visit))]
  const shown = p.slots.filter(
    (s) =>
      (filter === 'all' || (filter === 'pending' ? !s.confirmed : s.confirmed)) &&
      (visit === 'all' || s.visit === visit),
  )
  const groups: { day: number; slots: Slot[] }[] = []
  for (const s of shown) {
    const d = dayOf(s.start)
    const last = groups[groups.length - 1]
    if (last && last.day === d) last.slots.push(s)
    else groups.push({ day: d, slots: [s] })
  }
  const d0Out = p.d0 !== null && ((d0Min !== null && p.d0 < d0Min) || (d0Max !== null && p.d0 > d0Max))

  return (
    <article className="kd-card">
      <header className="kd-card__head">
        <div className="kd-card__title">
          <User size={16} aria-hidden />
          <h2>{p.pid}</h2>
          <Tag study={p.study} />
          {p.study === NEURO && (
            <button
              className="kv-open"
              onClick={() => props.onVisit({ pid: p.pid, visit: visit === 'all' ? 'B' : visit })}
            >
              <FileText size={14} /> Obre visita
            </button>
          )}
          {f(row, 'estat') && (
            <span className="kd-pill">
              {f(row, 'estat') === 'SCREENING_PENDING' ? 'Selecció pendent' : f(row, 'estat')}
            </span>
          )}
        </div>
        {f(row, 'preferencia') && <p className="kd-card__note">{f(row, 'preferencia')}</p>}
        {!row && p.study !== NEURO && (
          <p className="kd-card__note">Disponibilitat comuna definida al protocol d’IMAGEN-PILOTO.</p>
        )}
      </header>

      {row && (
        <dl className="kd-facts">
          <Fact label="D0 preferit" value={d0Pref !== null ? fmtDay(d0Pref) : '—'} />
          <Fact
            label="Rang D0"
            value={d0Min !== null && d0Max !== null ? `${fmtDate(d0Min)} – ${fmtDate(d0Max)}` : '—'}
          />
          <Fact
            label="D0 a l'agenda"
            value={
              p.d0 !== null ? (
                <>
                  {fmtDay(p.d0)}
                  {d0Pref !== null && p.d0 !== d0Pref && (
                    <span className="kd-muted">
                      {' '}
                      ({p.d0 > d0Pref ? '+' : ''}
                      {p.d0 - d0Pref} d)
                    </span>
                  )}
                </>
              ) : (
                '—'
              )
            }
            tone={d0Out ? 'alert' : undefined}
          />
          <Fact
            label="PET tau"
            value={`accepta ${f(row, 'accepta_tau') === 'YES' ? 'sí' : 'no'} · elegible ${f(row, 'elegible_tau') === 'YES' ? 'sí' : 'no'}`}
          />
          <Fact label="Màx. actiu/dia" value={p.maxActive !== null ? `${p.maxActive} min` : '—'} />
          <Fact label="Acompanyant NPS" value={p.companion ? 'Sí' : 'No'} />
        </dl>
      )}

      <Section title="Càrrega per a la persona i la família">
        <div className="kd-tiles">
          <div className="kd-tile">
            <span className="kd-tile__v">{p.loads.length}</span>
            <span className="kd-tile__l">dies presencials</span>
          </div>
          <div className="kd-tile">
            <span className="kd-tile__v">{fmtDur(totalActive)}</span>
            <span className="kd-tile__l">temps actiu</span>
          </div>
          <div className="kd-tile">
            <span className="kd-tile__v">{fmtDur(totalStay)}</span>
            <span className="kd-tile__l">estada a l'hospital</span>
          </div>
          <div className={`kd-tile${p.overDays ? ' kd-tile--alert' : ''}`}>
            <span className="kd-tile__v">
              {fmtDur(peak)}
              {p.maxActive !== null && <small> / {fmtDur(p.maxActive)}</small>}
            </span>
            <span className="kd-tile__l">
              {p.overDays ? `${p.overDays} dies sobre el màxim` : 'pic diari actiu'}
            </span>
          </div>
          {p.companion && (
            <div className="kd-tile">
              <span className="kd-tile__v">{companionDays}</span>
              <span className="kd-tile__l">dies amb acompanyant</span>
            </div>
          )}
          <div className={`kd-tile${p.pending ? ' kd-tile--muted' : ''}`}>
            <span className="kd-tile__v">
              {p.slots.length - p.pending}
              <small> / {p.slots.length}</small>
            </span>
            <span className="kd-tile__l">cites confirmades</span>
          </div>
        </div>
        {p.outside.length > 0 && (
          <p className="kd-warn">
            {p.outside.length} {p.outside.length === 1 ? 'cita cau' : 'cites cauen'} fora de la
            disponibilitat declarada.
          </p>
        )}
      </Section>

      <Section
        title="Disponibilitat setmanal"
        aside={
          <span className="kd-muted">
            {p.availSource === 'csv'
              ? 'Disponibilitat individual'
              : p.availSource === 'protocol'
                ? 'protocol d’imatge'
                : 'sense dades'}
          </span>
        }
      >
        <AvailabilityGrid avail={p.avail} />
        {p.companion && (
          <p className="kd-muted kd-small">
            L'acompanyant de NPS està disponible en les mateixes franges.
          </p>
        )}
      </Section>

      <Section
        title="Dies d'assistència"
        aside={<span className="kd-muted">{p.loads.length} dies</span>}
      >
        {p.loads.length ? (
          <ul className="kd-days">
            {p.loads.map((l) => {
              const over = p.maxActive !== null && l.active > p.maxActive
              return (
                <li key={l.day}>
                  <button
                    type="button"
                    className={`kd-dayc${over ? ' kd-dayc--alert' : ''}`}
                    onClick={() => props.onCalendar(l.day)}
                    title="Obre aquest dia al calendari"
                  >
                    <span className="kd-dayc__d">{fmtDay(l.day)}</span>
                    <span className="kd-dayc__v">{l.visits.join(' · ')}</span>
                    <span className="kd-dayc__m">
                      {fmtTime(l.first)}–{fmtTime(l.last)} · {l.active} min
                    </span>
                    {l.nps && p.companion && <span className="kd-dayc__c">acompanyant</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <Empty>Encara no té cites a la versió carregada.</Empty>
        )}
      </Section>

      <Section
        title="Properes cites"
        aside={
          <div className="kd-inline">
            {visitIds.length > 1 && (
              <select
                className="kd-select"
                value={visit}
                onChange={(e) => setVisit(e.target.value)}
                aria-label="Visita"
              >
                <option value="all">Totes les visites</option>
                {visitIds.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            )}
            <Chips<SlotFilter>
              label="Estat de la cita"
              value={filter}
              onChange={setFilter}
              options={[
                { id: 'all', label: 'Totes' },
                { id: 'pending', label: 'Pendents', count: p.pending },
                { id: 'confirmed', label: 'Confirmades' },
              ]}
            />
          </div>
        }
      >
        {groups.length ? (
          <div className="kd-agenda">
            {groups.map((g) => (
              <div key={g.day} className="kd-agenda__day">
                <button
                  type="button"
                  className="kd-agenda__head"
                  onClick={() => props.onCalendar(g.day)}
                >
                  <CalendarDays size={13} aria-hidden />
                  {fmtDay(g.day)}
                  <span className="kd-muted">dia {g.day}</span>
                  <ArrowUpRight size={12} aria-hidden className="kd-agenda__go" />
                </button>
                <ul className="kd-slots">
                  {g.slots.map((s) => (
                    <SlotRow key={s.id} slot={s} model={model} onSelect={props.onSelect} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <Empty>No hi ha cites amb aquest filtre.</Empty>
        )}
      </Section>
    </article>
  )
}

const SCALE_FROM = 7 * 60
const SCALE_TO = 17 * 60
function AvailabilityGrid(props: { avail: Avail[] }) {
  const span = SCALE_TO - SCALE_FROM
  const pct = (m: number) =>
    `${((Math.min(Math.max(m, SCALE_FROM), SCALE_TO) - SCALE_FROM) / span) * 100}%`
  return (
    <div className="kd-avail" role="table" aria-label="Disponibilitat per dia de la setmana">
      <div className="kd-avail__row kd-avail__row--axis" role="row" aria-hidden>
        <span />
        <span className="kd-avail__axis">
          {[7, 9, 11, 13, 15, 17].map((h) => (
            <span key={h} style={{ left: pct(h * 60) }}>
              {pad(h)}
            </span>
          ))}
        </span>
      </div>
      {[1, 2, 3, 4, 5, 6, 7].map((wd) => {
        const ws = props.avail.filter((a) => a.wd === wd)
        return (
          <div key={wd} className="kd-avail__row" role="row">
            <span className="kd-avail__wd" role="rowheader">
              {WD_ISO[wd]}
            </span>
            <span className="kd-avail__track" role="cell">
              {ws.map((w, i) => (
                <span
                  key={i}
                  className="kd-avail__bar"
                  style={{ left: pct(w.from), width: `calc(${pct(w.to)} - ${pct(w.from)})` }}
                  title={`${fmtTime(w.from)}–${fmtTime(w.to)}`}
                >
                  {fmtTime(w.from)}–{fmtTime(w.to)}
                </span>
              ))}
              {!ws.length && <span className="kd-avail__none">no disponible</span>}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/* ───────────────────────── estudis ───────────────────────── */

type StudyTab = 'protocol' | 'soa' | 'rules' | 'tracking'

function StudiesView(props: {
  onAmend: () => void
  model: Model
  catalog: Catalog
  selected: string | null
  onPick: (s: string) => void
  tab: StudyTab
  onTab: (t: StudyTab) => void
  query: string
  onQuery: (q: string) => void
  onCalendar: (d: number) => void
}) {
  const { model } = props
  const current = model.studies.find((s) => s === props.selected) ?? model.studies[0] ?? null

  return (
    <div className="kd-split">
      <aside className="kd-pane kd-pane--list" aria-label="Estudis">
        <ul className="kd-list kd-scroll">
          {model.studies.map((s) => {
            const people = model.people.filter((p) => p.study === s)
            const own = people.flatMap((p) => p.slots)
            const confirmed = own.filter((x) => x.confirmed).length
            const version = model.imaging && s === model.imaging.study ? model.imaging.version : ''
            return (
              <li key={s}>
                <button
                  type="button"
                  className="kd-row kd-row--tall"
                  aria-current={current === s ? 'true' : undefined}
                  onClick={() => props.onPick(s)}
                >
                  <span className="kd-row__main">
                    <span className="kd-row__id">{s}</span>
                    {version && <span className="kd-pill">v{version}</span>}
                  </span>
                  <span className="kd-row__meta">
                    {people.length} participants · {fmtInt(own.length)} cites
                  </span>
                  <span className="kd-meter" aria-label={`${confirmed} de ${own.length} confirmades`}>
                    <span style={{ width: own.length ? `${(confirmed / own.length) * 100}%` : '0%' }} />
                  </span>
                </button>
              </li>
            )
          })}
          {!model.studies.length && <Empty>No hi ha estudis carregats.</Empty>}
        </ul>
      </aside>
      <section className="kd-pane kd-pane--detail kd-scroll">
        {current ? (
          <StudyDetail
            onAmend={props.onAmend}
            study={current}
            model={model}
            catalog={props.catalog}
            tab={props.tab}
            onTab={props.onTab}
            query={props.query}
            onQuery={props.onQuery}
            onCalendar={props.onCalendar}
          />
        ) : (
          <Empty>Selecciona un estudi.</Empty>
        )}
      </section>
    </div>
  )
}

interface VisitCol {
  id: string
  label: string
  window: string
}

function studyVisits(study: string, model: Model, catalog: Catalog): VisitCol[] {
  const img = model.imaging
  if (img && study === img.study) {
    return img.visits.map((v) => ({
      id: v.id,
      label: activityName(model, v.activity),
      window: v.window ? `dies ${v.window[0]}–${v.window[1]}` : '',
    }))
  }
  if (study === NEURO) {
    return catalog.visits.map((v) => ({
      id: f(v, 'visit_id'),
      label: f(v, 'nom'),
      window: `${offset(f(v, 'ancora'), f(v, 'dia_min'))} … ${offset(f(v, 'ancora'), f(v, 'dia_max'))}`,
    }))
  }
  const ids = [
    ...new Set(
      model.people.filter((p) => p.study === study).flatMap((p) => p.slots.map((s) => s.visit)),
    ),
  ]
  return ids.map((id) => ({ id, label: id, window: '' }))
}

function StudyDetail(props: {
  onAmend: () => void
  study: string
  model: Model
  catalog: Catalog
  tab: StudyTab
  onTab: (t: StudyTab) => void
  query: string
  onQuery: (q: string) => void
  onCalendar: (d: number) => void
}) {
  const { study, model, catalog, query } = props
  const img = model.imaging && study === model.imaging.study ? model.imaging : null
  const isNeuro = study === NEURO
  const visits = studyVisits(study, model, catalog)
  const people = model.people.filter((p) => p.study === study)
  const own = people.flatMap((p) => p.slots)
  const tabs: ChipOption<StudyTab>[] = [
    { id: 'protocol', label: 'Protocol' },
    { id: 'soa', label: 'Calendari de proves' },
    { id: 'rules', label: isNeuro ? 'Regles' : 'Restriccions' },
    { id: 'tracking', label: 'Seguiment' },
  ]
  const placeholder =
    props.tab === 'rules'
      ? 'Cerca a les regles…'
      : props.tab === 'tracking'
        ? 'Cerca participant…'
        : 'Cerca activitat, visita, servei…'

  return (
    <article className="kd-card">
      <header className="kd-card__head">
        <div className="kd-card__title">
          <FileText size={16} aria-hidden />
          <h2>{study}</h2>
          {img?.version && <span className="kd-pill">v{img.version}</span>}
          {img?.synthetic && <span className="kd-pill">sintètic</span>}
          {img && (
            <button className="btn" onClick={props.onAmend}>
              Edita les finestres
            </button>
          )}
        </div>
        <p className="kd-card__note">
          {people.length} participants · {visits.length} visites · {fmtInt(own.length)} cites a la versió
          carregada
          {isNeuro ? ' · NEURO-RUTA 02 v2.1' : ''}
          {img ? ' · protocol d’imatge' : ''}
        </p>
        <div className="kd-card__tools">
          <Chips<StudyTab>
            label="Secció de l'estudi"
            options={tabs}
            value={props.tab}
            onChange={props.onTab}
          />
          <SearchBox value={query} onChange={props.onQuery} placeholder={placeholder} />
        </div>
      </header>

      {props.tab === 'protocol' &&
        (isNeuro ? (
          <NeuroProtocol catalog={catalog} query={query} />
        ) : img ? (
          <ImagingProtocol proto={img} model={model} query={query} />
        ) : (
          <Empty>Sense protocol al catàleg.</Empty>
        ))}
      {props.tab === 'soa' && (
        <SoaMatrix study={study} model={model} catalog={catalog} visits={visits} query={query} />
      )}
      {props.tab === 'rules' &&
        (isNeuro ? (
          <RulesList catalog={catalog} query={query} />
        ) : img ? (
          <ImagingConstraints proto={img} model={model} query={query} />
        ) : (
          <Empty>Sense regles.</Empty>
        ))}
      {props.tab === 'tracking' && (
        <Tracking people={people} visits={visits} query={query} onCalendar={props.onCalendar} />
      )}
    </article>
  )
}

function NeuroProtocol(props: { catalog: Catalog; query: string }) {
  const { catalog, query } = props
  const visits = catalog.visits.filter((v) => matches(query, f(v, 'visit_id'), f(v, 'nom')))
  const acts = catalog.activities.filter((a) =>
    matches(
      query,
      f(a, 'activity_id'),
      f(a, 'nom'),
      f(a, 'servei'),
      f(a, 'grups_simultanis'),
      f(a, 'nota'),
    ),
  )
  return (
    <>
      <Section
        title="Visites"
        aside={<span className="kd-muted">finestres en dies naturals sobre D0</span>}
      >
        {visits.length ? (
          <ol className="kd-timeline">
            {visits.map((v) => (
              <li key={f(v, 'visit_id')}>
                <span className="kd-timeline__id">{f(v, 'visit_id')}</span>
                <span className="kd-timeline__name">{f(v, 'nom')}</span>
                <span className="kd-timeline__win">
                  {offset(f(v, 'ancora'), f(v, 'dia_min'))} … {offset(f(v, 'ancora'), f(v, 'dia_max'))}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <Empty>Cap visita coincideix.</Empty>
        )}
      </Section>
      <Section
        title="Activitats"
        aside={<span className="kd-muted">grups separats per «;» s'ocupen alhora</span>}
      >
        <ActivityTable rows={acts} />
      </Section>
    </>
  )
}

function ActivityTable(props: { rows: Row[] }) {
  if (!props.rows.length) return <Empty>Cap activitat coincideix.</Empty>
  return (
    <div className="kd-table-wrap">
      <table className="kd-table">
        <thead>
          <tr>
            <th>Id</th>
            <th>Activitat</th>
            <th className="kd-num">Durada</th>
            <th>Recursos</th>
            <th>Servei</th>
            <th>Nota</th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map((a) => (
            <tr key={f(a, 'activity_id')}>
              <td className="kd-mono">{f(a, 'activity_id')}</td>
              <td>{f(a, 'nom')}</td>
              <td className="kd-num">{f(a, 'durada_min')} min</td>
              <td>
                {splitList(f(a, 'grups_simultanis')).map((g) => (
                  <span key={g} className="kd-code">
                    {g}
                  </span>
                ))}
              </td>
              <td>{f(a, 'servei')}</td>
              <td className="kd-muted">{f(a, 'nota')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ImagingProtocol(props: { proto: ImagingProto; model: Model; query: string }) {
  const { proto, model, query } = props
  const origin = isoDay(proto.origin)
  const visits = proto.visits.filter((v) =>
    matches(query, v.id, v.activity, activityName(model, v.activity)),
  )
  const actIds = [...new Set(proto.visits.map((v) => v.activity))]
  const acts = actIds
    .map((id) => model.activities.get(id))
    .filter((a): a is Row => a !== undefined)
    .filter((a) =>
      matches(query, f(a, 'activity_id'), f(a, 'nom'), f(a, 'servei'), f(a, 'grups_simultanis')),
    )
  return (
    <>
      <dl className="kd-facts">
        <Fact label="Versió" value={proto.version || '—'} />
        <Fact label="Origen" value={origin !== null ? fmtDay(origin) : proto.origin || '—'} />
        <Fact label="Dies" value={proto.weekdays.map((d) => WD_ISO[d] ?? d).join(' ') || '—'} />
        <Fact label="Horari" value={proto.hours ? `${proto.hours[0]}–${proto.hours[1]}` : '—'} />
        <Fact label="Participants" value={proto.participants.join(', ') || '—'} />
      </dl>
      <Section
        title="Seqüència de visites"
        aside={<span className="kd-muted">finestra en dies des de l'origen</span>}
      >
        {visits.length ? (
          <ol className="kd-timeline">
            {visits.map((v) => (
              <li key={v.id}>
                <span className="kd-timeline__id">{v.id}</span>
                <span className="kd-timeline__name">
                  {activityName(model, v.activity)}{' '}
                  <span className="kd-muted kd-mono">{v.activity}</span>
                </span>
                <span className="kd-timeline__win">
                  {v.window
                    ? origin !== null
                      ? `${fmtDate(origin + v.window[0])} – ${fmtDate(origin + v.window[1])}`
                      : `dies ${v.window[0]}–${v.window[1]}`
                    : '—'}
                  {v.afterDays !== null && (
                    <span className="kd-muted">
                      {' '}
                      · mínim {v.afterDays} {v.afterDays === 1 ? 'dia' : 'dies'} després
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <Empty>Cap visita coincideix.</Empty>
        )}
      </Section>
      {proto.amendment && (
        <Section title={`Esmena v${proto.amendment.version}`}>
          <p className="kd-text">
            Visita <b>{proto.amendment.visit}</b>: finestra ampliada {proto.amendment.extendDays ?? '—'}{' '}
            dies.
            {(() => {
              const v = proto.visits.find((x) => x.id === proto.amendment?.visit)
              const ext = proto.amendment?.extendDays
              if (!v?.window || origin === null || ext === null || ext === undefined) return null
              return (
                <span className="kd-muted">
                  {' '}
                  ({fmtDate(origin + v.window[0])} – {fmtDate(origin + v.window[1] + ext)})
                </span>
              )
            })()}
          </p>
        </Section>
      )}
      {proto.pet && <PetPolicy pet={proto.pet} />}
      <Section title="Activitats del protocol">
        <ActivityTable rows={acts} />
      </Section>
    </>
  )
}

function PetPolicy(props: { pet: NonNullable<ImagingProto['pet']> }) {
  const { pet } = props
  return (
    <Section title="Política PET">
      <dl className="kd-facts">
        <Fact label="Equip" value={<span className="kd-mono">{pet.team}</span>} />
        <Fact label="Sala" value={<span className="kd-mono">{pet.room}</span>} />
        <Fact label="Ampliació horària" value={`${pet.extendFrom}–${pet.extendUntil}`} />
        <Fact
          label="Dies addicionals"
          value={`${pet.additionalWeekdays.map((d) => WD_ISO[d] ?? d).join(' ')}${pet.additionalHours ? ` · ${pet.additionalHours[0]}–${pet.additionalHours[1]}` : ''}`}
        />
      </dl>
    </Section>
  )
}

function SoaMatrix(props: {
  study: string
  model: Model
  catalog: Catalog
  visits: VisitCol[]
  query: string
}) {
  const { model, catalog, visits, query } = props
  let rows: { id: string; cells: Record<string, string> }[]
  if (props.study === NEURO) {
    rows = catalog.soa.map((r) => {
      const cells: Record<string, string> = {}
      for (const v of visits) cells[v.id] = f(r, v.id) || '-'
      return { id: f(r, 'activity_id'), cells }
    })
  } else if (model.imaging && props.study === model.imaging.study) {
    const ids = [...new Set(model.imaging.visits.map((v) => v.activity))]
    rows = ids.map((id) => {
      const cells: Record<string, string> = {}
      for (const v of model.imaging?.visits ?? []) cells[v.id] = v.activity === id ? 'X' : '-'
      return { id, cells }
    })
  } else rows = []
  rows = rows.filter((r) =>
    matches(query, r.id, activityName(model, r.id), f(model.activities.get(r.id), 'servei')),
  )
  if (!rows.length) return <Empty>Cap activitat coincideix.</Empty>
  return (
    <Section
      title="Activitats per visita"
      aside={
        <span className="kd-legend">
          <span className="kd-soa kd-soa--x" /> obligatori <span className="kd-soa kd-soa--o" />{' '}
          condicional
          <span className="kd-soa kd-soa--n" /> no programat
        </span>
      }
    >
      <div className="kd-table-wrap">
        <table className="kd-table kd-table--matrix">
          <thead>
            <tr>
              <th>Activitat</th>
              {visits.map((v) => (
                <th key={v.id} className="kd-center" title={`${v.label} · ${v.window}`}>
                  {v.id}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <span className="kd-mono kd-muted">{r.id}</span> {activityName(model, r.id)}
                </td>
                {visits.map((v) => {
                  const c = r.cells[v.id] ?? '-'
                  const cls = c === 'X' ? 'x' : c === 'O' ? 'o' : 'n'
                  return (
                    <td key={v.id} className="kd-center">
                      <span className={`kd-soa kd-soa--${cls}`} title={c} />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function RulesList(props: { catalog: Catalog; query: string }) {
  const [type, setType] = useState<'all' | 'HARD' | 'SOFT'>('all')
  const rules = props.catalog.rules.filter(
    (r) =>
      (type === 'all' || f(r, 'type') === type) &&
      matches(props.query, f(r, 'rule_id'), f(r, 'descripcio')),
  )
  const count = (t: string) => props.catalog.rules.filter((r) => f(r, 'type') === t).length
  return (
    <Section
      title="Regles del protocol"
      aside={
        <Chips
          label="Tipus de regla"
          value={type}
          onChange={setType}
          options={[
            { id: 'all', label: 'Totes' },
            { id: 'HARD', label: 'Dures', count: count('HARD') },
            { id: 'SOFT', label: 'Toves', count: count('SOFT') },
          ]}
        />
      }
    >
      {rules.length ? (
        <ul className="kd-rules">
          {rules.map((r) => (
            <li
              key={f(r, 'rule_id')}
              className={`kd-rule kd-rule--${f(r, 'type') === 'SOFT' ? 'soft' : 'hard'}`}
            >
              <span className="kd-rule__id">{f(r, 'rule_id')}</span>
              <span className="kd-rule__type">{f(r, 'type') === 'SOFT' ? 'tova' : 'dura'}</span>
              <p>{f(r, 'descripcio')}</p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Cap regla coincideix.</Empty>
      )}
    </Section>
  )
}

function ImagingConstraints(props: { proto: ImagingProto; model: Model; query: string }) {
  const { proto, model } = props
  const items: { id: string; text: string }[] = []
  if (proto.weekdays.length)
    items.push({
      id: 'Dies',
      text: `Activitats només ${proto.weekdays.map((d) => WD_ISO[d] ?? d).join(', ')}.`,
    })
  if (proto.hours) items.push({ id: 'Horari', text: `Franja ${proto.hours[0]}–${proto.hours[1]}.` })
  for (const v of proto.visits) {
    const parts = [`${v.id} · ${activityName(model, v.activity)}`]
    if (v.window) parts.push(`finestra dies ${v.window[0]}–${v.window[1]} des de ${proto.origin}`)
    if (v.afterDays !== null)
      parts.push(`mínim ${v.afterDays} ${v.afterDays === 1 ? 'dia' : 'dies'} després`)
    items.push({ id: v.id, text: parts.join(' · ') })
  }
  if (proto.amendment)
    items.push({
      id: `v${proto.amendment.version}`,
      text: `Esmena: visita ${proto.amendment.visit} amplia ${proto.amendment.extendDays ?? '—'} dies.`,
    })
  if (proto.pet)
    items.push({
      id: 'PET',
      text: `${proto.pet.team} / ${proto.pet.room}: ampliació ${proto.pet.extendFrom}–${proto.pet.extendUntil}; dies addicionals ${proto.pet.additionalWeekdays.map((d) => WD_ISO[d] ?? d).join(', ')}${proto.pet.additionalHours ? ` ${proto.pet.additionalHours[0]}–${proto.pet.additionalHours[1]}` : ''}.`,
    })
  const shown = items.filter((i) => matches(props.query, i.id, i.text))
  return (
    <Section
      title="Restriccions del protocol"
      aside={<span className="kd-muted">llegides de protocol d’imatge</span>}
    >
      {shown.length ? (
        <ul className="kd-rules">
          {shown.map((i) => (
            <li key={i.id} className="kd-rule kd-rule--hard">
              <span className="kd-rule__id">{i.id}</span>
              <p>{i.text}</p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Cap restricció coincideix.</Empty>
      )}
    </Section>
  )
}

function Tracking(props: {
  people: Person[]
  visits: VisitCol[]
  query: string
  onCalendar: (d: number) => void
}) {
  const people = props.people.filter((p) => matches(props.query, p.pid))
  if (!people.length) return <Empty>Cap participant coincideix.</Empty>
  return (
    <Section
      title="Visites per participant"
      aside={<span className="kd-muted">primer dia de cada visita · clica per obrir el calendari</span>}
    >
      <div className="kd-table-wrap">
        <table className="kd-table kd-table--matrix">
          <thead>
            <tr>
              <th>Participant</th>
              {props.visits.map((v) => (
                <th key={v.id} className="kd-center" title={v.label}>
                  {v.id}
                </th>
              ))}
              <th className="kd-num">Dies</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.key}>
                <td className="kd-mono">{p.pid}</td>
                {props.visits.map((v) => {
                  const vs = p.slots.filter((s) => s.visit === v.id)
                  const first = vs[0]
                  if (!first)
                    return (
                      <td key={v.id} className="kd-center kd-muted">
                        ·
                      </td>
                    )
                  const done = vs.every((s) => s.confirmed)
                  const days = new Set(vs.map((s) => dayOf(s.start))).size
                  return (
                    <td key={v.id} className="kd-center">
                      <button
                        type="button"
                        className={`kd-cellbtn${done ? ' kd-cellbtn--ok' : ''}`}
                        onClick={() => props.onCalendar(dayOf(first.start))}
                        title={`${vs.length} cites · ${days} ${days === 1 ? 'dia' : 'dies'} · ${done ? 'confirmada' : 'pendent'}`}
                      >
                        {fmtDate(dayOf(first.start))}
                        {days > 1 && <sup>+{days - 1}</sup>}
                      </button>
                    </td>
                  )
                })}
                <td className="kd-num">{p.loads.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

/* ───────────────────────── recursos ───────────────────────── */

function ResourcesView(props: {
  model: Model
  selected: string | null
  onPick: (id: string) => void
  query: string
  onQuery: (q: string) => void
  building: string
  onBuilding: (b: string) => void
  day: number | null
  onDay: (d: number | null) => void
  onSelect: (s: Slot) => void
  onBlock: (resource: string, day: number) => void
  onCalendar: (d: number) => void
}) {
  const { model } = props
  const buildings = [...new Set(model.resources.map((r) => f(r, 'edifici')).filter(Boolean))].sort()
  const list = model.resources.filter(
    (r) =>
      (props.building === 'all' || f(r, 'edifici') === props.building) &&
      matches(props.query, f(r, 'resource_id'), f(r, 'nom'), f(r, 'group_id')),
  )
  const groups: { id: string; items: Row[] }[] = []
  for (const r of list) {
    const g = f(r, 'group_id')
    const cur = groups.find((x) => x.id === g)
    if (cur) cur.items.push(r)
    else groups.push({ id: g, items: [r] })
  }
  const current = model.resources.find((r) => f(r, 'resource_id') === props.selected) ?? list[0] ?? null

  return (
    <div className="kd-split">
      <aside className="kd-pane kd-pane--list" aria-label="Recursos">
        <div className="kd-toolbar">
          <SearchBox value={props.query} onChange={props.onQuery} placeholder="Cerca recurs o grup…" />
          <Chips
            label="Edifici"
            value={props.building}
            onChange={props.onBuilding}
            options={[
              { id: 'all', label: 'Tots', count: model.resources.length },
              ...buildings.map((b) => ({
                id: b,
                label: `Edifici ${b}`,
                count: model.resources.filter((r) => f(r, 'edifici') === b).length,
              })),
            ]}
          />
        </div>
        <div className="kd-list kd-scroll">
          {groups.map((g) => (
            <div key={g.id} className="kd-group">
              <div className="kd-group__head">
                <Layers size={12} aria-hidden /> {g.id}
              </div>
              <ul>
                {g.items.map((r) => {
                  const id = f(r, 'resource_id')
                  const own = model.byResource.get(id) ?? []
                  const mins = own.reduce((a, s) => a + s.duration, 0)
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className="kd-row"
                        aria-current={current && f(current, 'resource_id') === id ? 'true' : undefined}
                        onClick={() => props.onPick(id)}
                      >
                        <span className="kd-row__main">
                          <span className="kd-row__id">{f(r, 'nom') || id}</span>
                          <span className="kd-mono kd-muted">{id}</span>
                        </span>
                        <span className="kd-row__meta">
                          Ed. {f(r, 'edifici')} · {own.length} cites · {fmtDur(mins)}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
          {!groups.length && <Empty>Cap recurs coincideix.</Empty>}
        </div>
      </aside>
      <section className="kd-pane kd-pane--detail kd-scroll">
        {current ? (
          <ResourceCard
            key={f(current, 'resource_id')}
            row={current}
            model={model}
            day={props.day}
            onDay={props.onDay}
            onPick={props.onPick}
            onSelect={props.onSelect}
            onBlock={props.onBlock}
            onCalendar={props.onCalendar}
          />
        ) : (
          <Empty>Selecciona un recurs.</Empty>
        )}
      </section>
    </div>
  )
}

function ResourceCard(props: {
  row: Row
  model: Model
  day: number | null
  onDay: (d: number | null) => void
  onPick: (id: string) => void
  onSelect: (s: Slot) => void
  onBlock: (resource: string, day: number) => void
  onCalendar: (d: number) => void
}) {
  const { row, model } = props
  const id = f(row, 'resource_id')
  const group = f(row, 'group_id')
  const weekdays = splitList(f(row, 'dies_setmana_iso'))
    .map(Number)
    .filter((n) => n >= 1 && n <= 7)
  const open = hm(f(row, 'inici_habitual'))
  const close = hm(f(row, 'fi_habitual'))
  const windowMin = open !== null && close !== null ? Math.max(close - open, 0) : 0
  const own = model.byResource.get(id) ?? []
  const alternatives = model.resources.filter(
    (r) => f(r, 'group_id') === group && f(r, 'resource_id') !== id,
  )
  const usedBy = [...model.activities.keys()].filter((a) => activityGroups(model, a).includes(group))
  const petPolicy = model.imaging ? model.imaging.pet : null
  const pet = petPolicy && (petPolicy.team === id || petPolicy.room === id) ? petPolicy : null

  const perDay = new Map<number, Slot[]>()
  for (const s of own) {
    const d = dayOf(s.start)
    const l = perDay.get(d)
    if (l) l.push(s)
    else perDay.set(d, [s])
  }
  const booked = (d: number) => (perDay.get(d) ?? []).reduce((a, s) => a + s.duration + PREP, 0)
  const firstBusy = own[0] ? dayOf(own[0].start) : null
  const selected = props.day ?? firstBusy ?? model.range.from
  const daySlots = perDay.get(selected) ?? []
  const unavailable = (day: number) =>
    model.blocks?.some((b) => b.resource === id && day >= b.day && day < b.day + b.length)
  const works = !unavailable(selected) && weekdays.includes(isoWd(selected))

  const { from, to } = model.range
  const lo = Math.min(from, selected)
  const hi = Math.max(to, selected)
  const start = lo - (isoWd(lo) - 1)
  const end = hi + (7 - isoWd(hi))
  const weeks: number[][] = []
  for (let d = start; d <= end; d += 7) weeks.push([0, 1, 2, 3, 4, 5, 6].map((i) => d + i))

  const totalMin = own.reduce((a, s) => a + s.duration, 0)
  const busyDays = perDay.size

  return (
    <article className="kd-card">
      <header className="kd-card__head">
        <div className="kd-card__title">
          <Building2 size={16} aria-hidden />
          <h2>{f(row, 'nom') || id}</h2>
          <span className="kd-pill kd-mono">{id}</span>
        </div>
      </header>
      <dl className="kd-facts">
        <Fact label="Grup" value={<span className="kd-mono">{group}</span>} />
        <Fact label="Edifici" value={f(row, 'edifici') || '—'} />
        <Fact label="Capacitat" value={f(row, 'capacitat') || '—'} />
        <Fact label="Dies habituals" value={weekdays.map((d) => WD_ISO[d]).join(' ') || '—'} />
        <Fact label="Horari habitual" value={`${f(row, 'inici_habitual')}–${f(row, 'fi_habitual')}`} />
        <Fact
          label="Ús a la versió"
          value={`${own.length} cites · ${busyDays} dies · ${fmtDur(totalMin)}`}
        />
      </dl>

      <div className="kd-twocol">
        <Section title="Alternatives equivalents">
          {alternatives.length ? (
            <ul className="kd-links">
              {alternatives.map((r) => (
                <li key={f(r, 'resource_id')}>
                  <button
                    type="button"
                    className="kd-link"
                    onClick={() => props.onPick(f(r, 'resource_id'))}
                  >
                    {f(r, 'nom')} <span className="kd-mono kd-muted">{f(r, 'resource_id')}</span>
                    <span className="kd-muted">
                      {' '}
                      ·{' '}
                      {splitList(f(r, 'dies_setmana_iso'))
                        .map((d) => WD_ISO[Number(d)] ?? d)
                        .join(' ')}{' '}
                      {f(r, 'inici_habitual')}–{f(r, 'fi_habitual')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Sense alternativa al grup {group}: un bloqueig no té substitut.</Empty>
          )}
        </Section>
        <Section title="Activitats que el fan servir">
          {usedBy.length ? (
            <ul className="kd-links">
              {usedBy.map((a) => (
                <li key={a} className="kd-text">
                  <span className="kd-mono kd-muted">{a}</span> {activityName(model, a)}{' '}
                  <span className="kd-muted">· {f(model.activities.get(a), 'durada_min')} min</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Cap activitat del catàleg usa el grup {group}.</Empty>
          )}
        </Section>
      </div>
      {pet && <PetPolicy pet={pet} />}

      <Section
        title="Agenda"
        aside={
          <span className="kd-legend">
            <span className="kd-sw kd-sw--closed" /> fora d'horari habitual{' '}
            <span className="kd-sw kd-sw--busy" /> ocupació amb {PREP} min de preparació
          </span>
        }
      >
        <div className="kd-cal" role="grid" aria-label={`Agenda de ${id}`}>
          <div className="kd-cal__row kd-cal__row--head" role="row">
            <span role="columnheader" />
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <span key={d} role="columnheader" className="kd-cal__wd">
                {WD_ISO[d]}
              </span>
            ))}
          </div>
          {weeks.map((w) => {
            const monday = w[0] ?? 0
            const md = dateOf(monday)
            return (
              <div key={monday} className="kd-cal__row" role="row">
                <span className="kd-cal__week" role="rowheader">
                  {md.getUTCDate() <= 7 || monday === start ? MONTHS[md.getUTCMonth()] : ''}
                </span>
                {w.map((d) => {
                  const b = booked(d)
                  const ratio = windowMin ? Math.min(b / windowMin, 1) : b ? 1 : 0
                  const habitual = weekdays.includes(isoWd(d))
                  const n = perDay.get(d)?.length ?? 0
                  return (
                    <button
                      key={d}
                      type="button"
                      role="gridcell"
                      aria-selected={d === selected}
                      className={`kd-cal__cell${unavailable(d) ? ' kd-unavailable' : ''}${habitual ? '' : ' kd-cal__cell--closed'}${n ? ' kd-cal__cell--busy' : ''}${ratio >= 0.85 ? ' kd-cal__cell--full' : ''}`}
                      onClick={() => props.onDay(d)}
                      title={`${fmtDay(d)} · ${unavailable(d) ? 'Bloquejat · ' : ''}${n} cites · ${b} min ocupats${windowMin && habitual ? ` de ${windowMin}` : ''}`}
                    >
                      <span className="kd-cal__num">{dateOf(d).getUTCDate()}</span>
                      {n > 0 && <span className="kd-cal__n">{n}</span>}
                      <span className="kd-cal__fill" style={{ width: `${ratio * 100}%` }} />
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>

        <div className="kd-dayp">
          <div className="kd-dayp__head">
            <div>
              <h4>{fmtDay(selected)}</h4>
              <span className="kd-muted">
                dia {selected} ·{' '}
                {unavailable(selected)
                  ? 'bloqueig aprovat'
                  : works
                    ? `habitual ${f(row, 'inici_habitual')}–${f(row, 'fi_habitual')}`
                    : 'fora dels dies habituals'}{' '}
                · {booked(selected)} min ocupats{works && windowMin ? ` de ${windowMin}` : ''}
              </span>
            </div>
            <div className="kd-inline">
              <button
                type="button"
                className="kd-btn kd-btn--ghost"
                onClick={() => props.onCalendar(selected)}
              >
                <CalendarDays size={14} aria-hidden /> Obre al calendari
              </button>
              <button
                type="button"
                className="kd-btn"
                disabled={unavailable(selected)}
                onClick={() => props.onBlock(id, selected)}
              >
                <Lock size={14} aria-hidden />{' '}
                {unavailable(selected) ? 'Dia bloquejat' : 'Bloqueja el dia'}
              </button>
            </div>
          </div>
          {daySlots.length ? (
            <>
              <p className="kd-muted kd-small">
                <Users size={12} aria-hidden /> Afectats si es bloqueja:{' '}
                {[...new Set(daySlots.map((s) => `${s.pid} (${studyShort(s.study)})`))].join(', ')}
              </p>
              <ul className="kd-slots">
                {daySlots.map((s) => (
                  <SlotRow key={s.id} slot={s} model={model} onSelect={props.onSelect} showPerson />
                ))}
              </ul>
            </>
          ) : (
            <Empty>
              <Clock size={12} aria-hidden /> Cap cita aquest dia.
            </Empty>
          )}
        </div>
      </Section>
    </article>
  )
}

/* ───────────────────────── arrel ───────────────────────── */

export function Directory({
  onVisit,
  onAmend,
  view,
  slots,
  catalog,
  onSelect,
  onBlock,
  onCalendar,
}: DirectoryProps) {
  const model = useMemo(() => buildModel(slots, catalog), [slots, catalog])

  const [person, setPerson] = useState<string | null>(null)
  const [personQuery, setPersonQuery] = useState('')
  const [personStudy, setPersonStudy] = useState<StudyFilter>('all')
  const [alertsOnly, setAlertsOnly] = useState(false)

  const [study, setStudy] = useState<string | null>(null)
  const [studyTab, setStudyTab] = useState<StudyTab>('protocol')
  const [studyQuery, setStudyQuery] = useState('')

  const [resource, setResource] = useState<string | null>(null)
  const [resQuery, setResQuery] = useState('')
  const [building, setBuilding] = useState('all')
  const [resDay, setResDay] = useState<number | null>(null)

  return (
    <div className="kd-root" data-view={view}>
      {view === 'participants' && (
        <ParticipantsView
          onVisit={onVisit}
          model={model}
          selected={person}
          onPick={setPerson}
          query={personQuery}
          onQuery={setPersonQuery}
          study={personStudy}
          onStudy={setPersonStudy}
          alertsOnly={alertsOnly}
          onAlertsOnly={setAlertsOnly}
          onSelect={onSelect}
          onCalendar={onCalendar}
        />
      )}
      {view === 'studies' && (
        <StudiesView
          onAmend={onAmend}
          model={model}
          catalog={catalog}
          selected={study}
          onPick={setStudy}
          tab={studyTab}
          onTab={(t) => {
            setStudyTab(t)
            setStudyQuery('')
          }}
          query={studyQuery}
          onQuery={setStudyQuery}
          onCalendar={onCalendar}
        />
      )}
      {view === 'resources' && (
        <ResourcesView
          model={model}
          selected={resource}
          onPick={setResource}
          query={resQuery}
          onQuery={setResQuery}
          building={building}
          onBuilding={setBuilding}
          day={resDay}
          onDay={setResDay}
          onSelect={onSelect}
          onBlock={onBlock}
          onCalendar={onCalendar}
        />
      )}
    </div>
  )
}
