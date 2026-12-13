export type Slot = {
  id: string
  study: string
  pid: string
  visit: string
  activity: string
  start: number
  duration: number
  resources: string[]
  confirmed: boolean
}
type Rows = Record<string, string>[]
export type Catalog = {
  screeningP001?: { id: string; kind: string; value: string; status: string }[]
  people: Rows
  resources: Rows
  availability: Rows
  visits: Rows
  activities: Rows
  rules: Rows
  soa: Rows
  blocks?: Agenda['blocks']
  imaging: { version: string; visits: { id: string; window: [number, number] }[] }
  measures: {
    name: string
    activities: number
    days: number
    presence_min: number
    waiting_min: number
    covered?: number
    cases?: number
  }[]
  capacity: {
    n: number
    nominal: number
    robust: number
    cases: number
    openings: { day: number; start: number; end: number; reserve: boolean }[]
  }[]
}
export type Agenda = {
  slots: Slot[]
  blocks: { resource: string; person: string; day: number; length: number }[]
  windows: Record<string, [number, number]>
  version: string
}
export type EventSpec = {
  kind: 'block' | 'absence' | 'move' | 'amend'
  resource?: string
  day?: number
  slot?: string
  start?: number
  length?: number
  visit?: string
  window?: [number, number]
}
export type Change = { before: Slot; after: Slot; window?: [number, number] }
export type Deficit = {
  scope: string
  resources: string
  period: string
  details: string
  demand: number
  usable: number
  deficit: number
  request: string
}
export class ScheduleError extends Error {
  constructor(
    message: string,
    readonly deficits?: Deficit[],
  ) {
    super(message)
  }
}
export type Proposal = {
  deficits?: Deficit[]
  selected?: number
  id?: string
  revision?: number
  request: EventSpec
  title: string
  issue?: string
  affected: string[]
  seconds: number
  options: {
    agenda: Agenda
    fingerprint?: string
    status: string
    changes: Change[]
    days: Record<string, number>
    shift: number
  }[]
}
export type Snapshot = {
  revision: number
  agenda: Agenda
  pending: Proposal[]
  history: {
    id: string
    at: string
    title: string
    reason: string
    revision: number
    proposal: Proposal
    choice: number | null
  }[]
}
export const date = (day: number) => new Date(Date.UTC(2027, 0, 31 + day)).toISOString().slice(0, 10)
export const indexOfDay = (iso: string) =>
  Math.round((Date.parse(iso) - Date.UTC(2027, 0, 31)) / 86400000)
export const clock = (t: number) =>
  String(Math.floor(t / 60) % 24).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0')
export const stamp = (t: number) =>
  date(Math.floor(t / 1440))
    .slice(5)
    .split('-')
    .reverse()
    .join('/') +
  ' · ' +
  clock(t)
export const who = (s: Slot) => (s.study.startsWith('NEURO') ? 'NEURO' : 'IMAGEN') + ' ' + s.pid
export const task = (s: Slot) =>
  [
    '',
    'Consentiment',
    'Neurologia',
    'Analítica',
    'Neuropsicologia',
    'RM cerebral',
    'PET amiloide',
    'PET tau',
    'Validació',
    'Administració',
    'Tancament',
  ][Number(s.activity.slice(1))]
export async function api<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(
    '/api/' + url,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  )
  if (!res.ok) {
    const { detail, deficits } = await res.json().catch(() => ({}))
    throw new ScheduleError(
      typeof detail === 'string' ? detail : 'Revisa les dades i torna-ho a provar.',
      deficits,
    )
  }
  return res.json()
}
