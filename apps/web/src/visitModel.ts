import { useState } from 'react'
import { stamp, type Catalog, type Slot } from './types'

// E12 is a separate, synthetic rehearsal. It must not move or confirm calendar slots.
export const STUDY = 'NEURO-RUTA-02'
export const SERVICES = ['Neurologia', 'Infermeria', 'Neuropsicologia', 'Imatge']
const key = 'kairos:visites:neuro-2.1:1'
export type Selection = { pid: string; visit: string }
export const basal: Selection = { pid: 'P001', visit: 'B' }
export const visitKey = (s: Selection) => [STUDY, s.pid, s.visit].join(':')
export type Procedure = {
  code: string
  title: string
  service: string
  slot?: Slot
  conditional: boolean
}
export function template(catalog: Catalog, slots: Slot[], selected: Selection): Procedure[] {
  const scheduled = slots.filter(
    (s) => s.study === STUDY && s.pid === selected.pid && s.visit === selected.visit,
  )
  return catalog.soa.flatMap((row) => {
    const code = row.activity_id
    const flag = row[selected.visit]
    const slot = scheduled.find((s) => s.activity === code)
    if (flag !== 'X' && !(flag === 'O' && slot)) return []
    const info = catalog.activities.find((item) => item.activity_id === code)
    if (!info) throw Error('Activitat sense catàleg: ' + code)
    return [{ code, title: info.nom, service: info.servei, slot, conditional: flag === 'O' }]
  })
}

type Prior = {
  events: { id: string; value: string; active: boolean }[]
  medication: string
  score: string
}
export type Form = {
  status: Record<string, 'done' | 'missed' | ''>
  reason: Record<string, string>
  result: Record<string, 'pending' | 'received' | ''>
  notes: Record<string, string>
  events: Record<string, 'active' | 'closed' | ''>
  situation: string
  medication: string
  newMedication: string
  vitals: string
  score: string
}
export const emptyForm = (): Form => ({
  status: {},
  reason: {},
  result: {},
  notes: {},
  events: {},
  situation: '',
  medication: '',
  newMedication: '',
  vitals: '',
  score: '',
})
export const hasReport = (code: string) => ['A03', 'A05', 'A06', 'A07'].includes(code)
export function example(items: Procedure[], prior: Prior): Form {
  const f = emptyForm()
  for (const { code } of items) {
    f.status[code] = 'done'
    if (hasReport(code)) f.result[code] = 'pending'
  }
  for (const ae of prior.events) if (ae.active) f.events[ae.id] = 'active'
  f.situation = 'Sense canvis referits'
  f.medication = 'igual'
  f.vitals = 'Constants registrades al full de prova'
  f.score = '24'
  return f
}

export type FollowUp = { code: string; title: string; label: string; action: string }
type Approval = {
  at: string
  items: Procedure[]
  before: Prior
  after: Prior
  note: string
  tasks: FollowUp[]
}
export type Entry = Selection & {
  form: Form
  edit?: { source: string; text: string }
  approval?: Approval
  resolved?: Record<string, string>
}
export type Book = Record<string, Entry>
export const entries = (book: Book) =>
  Object.values(book)
    .filter((entry): entry is Entry & { approval: Approval } => !!entry.approval)
    .sort((a, b) => b.approval.at.localeCompare(a.approval.at))
export function priorFor(catalog: Catalog, book: Book, selected: Selection): Prior {
  const visits = catalog.visits.map((row) => row.visit_id)
  const previous = visits.slice(0, visits.indexOf(selected.visit)).reverse()
  const seed = selected.pid === 'P001' && selected.visit !== 'S' ? (catalog.screeningP001 ?? []) : []
  const screening = {
    events: seed
      .filter((r) => r.kind === 'AE')
      .map((r) => ({ id: r.id, value: r.value, active: r.status === 'ACTIU' })),
    medication: seed.find((r) => r.kind === 'CONMED' && r.status === 'VIGENT')?.value ?? '',
    score: seed.find((r) => r.kind === 'NPS')?.value ?? '',
  }
  for (const visit of previous) {
    const prior = book[visitKey({ ...selected, visit })]?.approval?.after
    if (!prior) continue
    // Screening does not review adverse events or medication. Keep E12's independent
    // starting values even if the user rehearsed a screening visit before the baseline.
    if (visit === 'S' && seed.length) return { ...screening, score: prior.score || screening.score }
    return prior
  }
  return screening
}
function carryOver(f: Form, before: Prior): Prior {
  const reviewed = f.status.A02 === 'done'
  return {
    events: before.events.map((a) => ({
      ...a,
      active: a.active && !(reviewed && f.events[a.id] === 'closed'),
    })),
    medication: reviewed && f.medication === 'canvi' ? f.newMedication.trim() : before.medication,
    score: f.status.A04 === 'done' ? 'Puntuació sintètica ' + f.score.trim() : before.score,
  }
}
export function gaps(f: Form, before: Prior, items: Procedure[], visit: string) {
  const missing: { service: string; message: string }[] = []
  for (const { code, service, title } of items) {
    const need = (message: string) => missing.push({ service, message })
    const status = f.status[code]
    if (!status) need('Indica l’estat de «' + title + '».')
    else if (status === 'missed') {
      if (!f.reason[code]?.trim()) need('Escriu el motiu de «' + title + '».')
    } else {
      if (hasReport(code) && !f.result[code]) need('Indica l’estat del resultat de «' + title + '».')
      if (code === 'A03' && !f.vitals.trim()) need('Registra les constants de prova.')
      if (code === 'A04' && (!f.score.trim() || !Number.isFinite(Number(f.score))))
        need('Indica la puntuació de prova.')
      if (code === 'A02') {
        if (!f.situation) need('Indica la situació clínica.')
        if (f.situation === 'Amb canvis' && !f.notes[service]?.trim())
          need('Descriu els canvis a les observacions.')
        if (visit !== 'S') {
          for (const event of before.events)
            if (event.active && !f.events[event.id]) need('Revisa ' + event.id + '.')
          if (!f.medication || (f.medication === 'canvi' && !f.newMedication.trim()))
            need('Revisa la medicació concomitant.')
        }
      }
    }
  }
  return missing
}
export function followUp(f: Form, items: Procedure[]): FollowUp[] {
  return items.flatMap(({ code, title }) => {
    if (f.status[code] === 'missed')
      return [{ code, title, label: 'No feta · ' + f.reason[code], action: 'Marca com a gestionada' }]
    if (f.status[code] === 'done' && f.result[code] === 'pending')
      return [{ code, title, label: 'Resultat pendent', action: 'Marca el resultat com a rebut' }]
    return []
  })
}

// Compose only recorded facts. The user must review any changes before validating.
export function draft(selected: Selection, items: Procedure[], before: Prior, f: Form) {
  const lines = [STUDY + ' · ' + selected.pid + ' · ' + selected.visit + ' · Dades sintètiques']
  for (const service of SERVICES) {
    const group = items.filter((p) => p.service === service)
    if (!group.length) continue
    lines.push('', service)
    for (const { code, title, slot } of group) {
      const prefix = (slot ? stamp(slot.start) + ' · ' : '') + title
      if (f.status[code] !== 'done') {
        lines.push(
          prefix +
            (f.status[code] === 'missed' ? ' — No feta. ' + (f.reason[code] || '') : ' — Per registrar'),
        )
        continue
      }
      lines.push(prefix + ' — Feta')
      if (code === 'A02') {
        if (f.situation) lines.push(f.situation + '.')
        if (selected.visit !== 'S') {
          for (const a of before.events.filter((a) => a.active)) {
            const state = f.events[a.id]
            lines.push(
              a.id +
                ' · ' +
                a.value +
                ' — ' +
                (state === 'closed' ? 'Tancat' : state === 'active' ? 'Continua actiu' : 'Per revisar'),
            )
          }
          if (f.medication === 'igual')
            lines.push(
              'Medicació sense canvis' + (before.medication ? ' · ' + before.medication : '') + '.',
            )
          else if (f.medication === 'canvi' && f.newMedication.trim())
            lines.push('Medicació actualitzada · ' + f.newMedication.trim())
        }
      }
      if (code === 'A03' && f.vitals.trim()) lines.push('Constants · ' + f.vitals.trim())
      if (code === 'A04' && f.score) lines.push('Puntuació · ' + f.score)
      if (hasReport(code) && f.result[code])
        lines.push(f.result[code] === 'pending' ? 'Resultat pendent.' : 'Resultat rebut.')
    }
    if (f.notes[service]?.trim()) lines.push(f.notes[service].trim())
  }
  return lines.join('\n')
}

type Store = { book: Book; selection: Selection }
function load(): Store {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (
      data?.book &&
      !Array.isArray(data.book) &&
      typeof data.book === 'object' &&
      typeof data.selection?.pid === 'string' &&
      typeof data.selection.visit === 'string' &&
      Object.entries(data.book as Book).every(
        ([id, e]) =>
          visitKey(e) === id &&
          e.form?.status &&
          e.form?.events &&
          e.form?.notes &&
          (!e.approval || Array.isArray(e.approval.tasks)),
      )
    )
      return data
  } catch {
    /* Private browsing can disable storage. */
  }
  return { book: {}, selection: basal }
}
export function useVisits() {
  const [store, set] = useState(load)
  const [volatile, setVolatile] = useState(false)
  const { book, selection } = store
  const unfinished = entries(book).reduce(
    (n, e) => n + e.approval.tasks.filter((t) => !e.resolved?.[t.code]).length,
    0,
  )
  function save(next: Store) {
    set(next)
    try {
      sessionStorage.setItem(key, JSON.stringify(next))
      setVolatile(false)
    } catch {
      setVolatile(true)
      try {
        sessionStorage.removeItem(key)
      } catch {
        /* memory only */
      }
    }
  }
  function update(entry: Entry) {
    save({ ...store, book: { ...book, [visitKey(entry)]: entry } })
  }
  return {
    book,
    selection,
    unfinished,
    volatile,
    select: (s: Selection) => save({ ...store, selection: { pid: s.pid, visit: s.visit } }),
    reset: () => save({ book: {}, selection: basal }),
    write: (entry: Entry) => {
      if (!book[visitKey(entry)]?.approval) update(entry)
    },
    approve: (entry: Entry, items: Procedure[], before: Prior, note: string) => {
      if (
        !items.length ||
        book[visitKey(entry)]?.approval ||
        !note.trim() ||
        gaps(entry.form, before, items, entry.visit).length
      )
        return
      if (entry.edit && entry.edit.source !== draft(entry, items, before, entry.form)) return
      const approval: Approval = {
        at: new Date().toISOString(),
        items,
        before,
        after: carryOver(entry.form, before),
        note: note.trim(),
        tasks: followUp(entry.form, items),
      }
      update({ ...entry, approval })
    },
    finish: (entry: Entry, code: string) => {
      if (!entry.approval?.tasks.some((t) => t.code === code) || entry.resolved?.[code]) return
      update({ ...entry, resolved: { ...entry.resolved, [code]: new Date().toISOString() } })
    },
  }
}
export type VisitSession = ReturnType<typeof useVisits>
