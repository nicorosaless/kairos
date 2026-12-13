import { useMemo } from 'react'
import { ArrowRight } from 'lucide-react'
import { clock, date, task, who, type Change, type Proposal, type Slot } from './types'
import './impact.css'

const WD = ['dg', 'dl', 'dt', 'dc', 'dj', 'dv', 'ds']
const MONTH = [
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
const dayOf = (t: number) => Math.floor(t / 1440)
const dm = (d: number) => date(d).slice(5).split('-').reverse().join('/')
const label = (d: number) => WD[((d % 7) + 7) % 7] + ' ' + dm(d)
const when = (t: number) => label(dayOf(t)) + ' · ' + clock(t)
const person = (s: Slot) => s.study + ':' + s.pid
const overlap = (a: Slot, b: Slot) =>
  a.start < b.start + b.duration &&
  b.start < a.start + a.duration &&
  a.resources.some((r) => b.resources.includes(r))
const plural = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many)

type Row = { c: Change; direct: boolean; why: string }
type Group = { key: string; rows: Row[]; days: number; note: string }

/** Only facts the proposal holds: the request, `affected`, and slots that share time or resources. */
function reason(c: Change, p: Proposal, all: Change[]): Omit<Row, 'c'> {
  const a = c.before
  const r = p.request
  if (!r) return { direct: true, why: 'Modificació importada del CSV' }
  if (p.affected.includes(a.id))
    return {
      direct: true,
      why:
        r.kind === 'block'
          ? `Usa ${r.resource} durant el bloqueig`
          : r.kind === 'absence'
            ? 'Coincideix amb l’absència registrada'
            : r.kind === 'move'
              ? 'Canvi sol·licitat a la incidència'
              : `Fora de la nova finestra de la visita ${r.visit}`,
    }
  const others = all.filter((o) => o !== c)
  const taker = others.find((o) => overlap(o.after, a))
  if (taker)
    return {
      direct: false,
      why: `Franja ocupada per ${who(taker.after)}`,
    }
  if (a.visit === 'S' && a.study.startsWith('NEURO')) {
    if (a.activity === 'A10') return { direct: false, why: 'El tancament ha de ser l’última prova' }
    if (a.activity === 'A08') return { direct: false, why: 'Cal esperar els informes previs' }
    if (
      a.activity === 'A04' &&
      others.some((o) => person(o.after) === person(a) && dayOf(o.after.start) === dayOf(c.after.start))
    )
      return { direct: false, why: 'Agrupació de proves el mateix dia' }
  }
  const sibling = others.find((o) => person(o.before) === person(a) && o.before.visit === a.visit)
  if (sibling) return { direct: false, why: `Mateixa visita que ${task(sibling.before)}` }
  const shared = a.resources.find((x) =>
    others.some((o) => [...o.before.resources, ...o.after.resources].includes(x)),
  )
  if (shared) return { direct: false, why: `Comparteix ${shared} amb cites reubicades` }
  return { direct: false, why: 'Ajust de l’alternativa calculada' }
}

export function Impact({
  proposal,
  index,
  onDay,
}: {
  proposal: Proposal
  index: number
  onDay: (day: number) => void
}) {
  // One axis for every alternative, so switching options moves markers instead of redrawing the grid.
  const cols = useMemo(() => {
    const days = new Set<number>()
    for (const o of proposal.options)
      for (const { before, after } of o.changes) days.add(dayOf(before.start)).add(dayOf(after.start))
    return [...days].sort((x, y) => x - y)
  }, [proposal])

  const opt = proposal.options[index]
  const groups = useMemo<Group[]>(() => {
    if (!opt) return []
    const byId = new Map(opt.changes.map((c) => [c.after.id, c]))
    const map = new Map<string, Row[]>()
    for (const c of opt.changes) {
      const k = person(c.before)
      map.set(k, [...(map.get(k) ?? []), { c, ...reason(c, proposal, opt.changes) }])
    }
    return [...map]
      .map(([key, rows]) => {
        rows.sort((x, y) => x.c.before.start - y.c.before.start)
        const mine = opt.agenda.slots.filter((s) => person(s) === key)
        const now = new Set(mine.map((s) => dayOf(s.start)))
        const then = new Set(mine.map((s) => dayOf(byId.get(s.id)?.before.start ?? s.start)))
        const added = [...now].filter((d) => !then.has(d)).sort((x, y) => x - y)
        const freed = [...then].filter((d) => !now.has(d)).sort((x, y) => x - y)
        const days = opt.days[key] ?? now.size - then.size
        const parts = [
          days ? `${then.size} → ${plural(now.size, 'dia', 'dies')} a la unitat` : '',
          added.length ? 'Noves dates · ' + added.map(dm).join(', ') : '',
          freed.length ? 'Dies alliberats · ' + freed.map(dm).join(', ') : '',
        ].filter(Boolean)
        return {
          key,
          rows,
          days,
          note: parts.length ? parts.join(' · ') : 'Mateixos dies de visita',
        }
      })
      .sort(
        (x, y) =>
          Number(y.rows.some((r) => r.direct)) - Number(x.rows.some((r) => r.direct)) ||
          x.rows[0].c.before.start - y.rows[0].c.before.start,
      )
  }, [proposal, opt])

  if (!opt || !opt.changes.length)
    return (
      <section className="kim-root" aria-label="Impacte de la proposta">
        <p className="kim-empty">Aquesta alternativa no mou cap cita.</p>
      </section>
    )

  const n = cols.length
  const pos = (t: number) => ((cols.indexOf(dayOf(t)) + 0.5) / n) * 100
  const r = proposal.request
  const hit = (d: number) =>
    (r?.kind === 'block' || r?.kind === 'absence') &&
    r.day !== undefined &&
    d >= r.day &&
    d < r.day + (r.length ?? 1)
  const grid = { gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }
  const weeks: { w: number; span: number }[] = []
  for (const d of cols) {
    const w = Math.floor((d - 1) / 7)
    if (weeks.at(-1)?.w === w) weeks[weeks.length - 1].span++
    else weeks.push({ w, span: 1 })
  }
  const monday = (w: number) => {
    const [, m, d] = date(w * 7 + 1).split('-')
    return `Setm. ${+d} ${MONTH[+m - 1]}`
  }
  let lane = 0

  return (
    <section className="kim-root" aria-label="Impacte de la proposta">
      <div className="kim-board" style={{ minWidth: `calc(var(--kim-info) + ${n * 30}px)` }}>
        <div className="kim-head">
          <div className="kim-corner">
            <h2>Persones afectades</h2>
            <span className="kim-legend" aria-hidden="true">
              <i className="kim-key-from" />
              Abans
              <i className="kim-key-to is-direct" />
              Directa
              <i className="kim-key-to is-effect" />
              Efecte
              {opt.changes.some((c) => c.window) && (
                <span className="kim-pair">
                  <i className="kim-key-window" />
                  Finestra del protocol
                </span>
              )}
              {cols.some(hit) && (
                <span className="kim-pair">
                  <i className="kim-key-hit" />
                  Incidència
                </span>
              )}
            </span>
          </div>
          <div className="kim-axis" aria-hidden="true">
            <div className="kim-weeks" style={grid}>
              {weeks.map(({ w, span }) => (
                <span key={w} style={{ gridColumn: `span ${span}` }} title={monday(w)}>
                  {monday(w)}
                </span>
              ))}
            </div>
            <div className="kim-days" style={grid}>
              {cols.map((d, i) => (
                <span
                  key={d}
                  className={(hit(d) ? 'is-hit ' : '') + (i && d - cols[i - 1] > 1 ? 'is-gap' : '')}
                  title={
                    i && d - cols[i - 1] > 1
                      ? `${d - cols[i - 1] - 1} dies sense canvis abans`
                      : undefined
                  }
                >
                  <small>{WD[((d % 7) + 7) % 7]}</small>
                  {dm(d)}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="kim-body">
          <div className="kim-grid" style={grid} aria-hidden="true">
            {cols.map((d, i) => (
              <span
                key={d}
                className={
                  (hit(d) ? 'is-hit ' : '') +
                  (i && Math.floor((d - 1) / 7) !== Math.floor((cols[i - 1] - 1) / 7)
                    ? 'is-week '
                    : '') +
                  (i && d - cols[i - 1] > 1 ? 'is-gap' : '')
                }
              />
            ))}
          </div>
          <ul className="kim-groups">
            {groups.map((g) => (
              <li key={g.key} className="kim-group">
                <div className="kim-person">
                  <h3>{who(g.rows[0].c.before)}</h3>
                  <small>
                    {g.rows[0].c.before.study} · {plural(g.rows.length, 'cita', 'cites')}
                  </small>
                  <span className={'kim-chip ' + (g.days > 0 ? 'is-up' : g.days < 0 ? 'is-down' : '')}>
                    {g.days
                      ? `${g.days > 0 ? '+' : '−'}${plural(Math.abs(g.days), 'dia', 'dies')}`
                      : 'Mateix total de dies'}
                  </span>
                  <span className="kim-note" title={g.note}>
                    {g.note}
                  </span>
                </div>
                <ul>
                  {g.rows.map(({ c: { before: a, after: b, window: span }, direct, why }) => {
                    const x0 = pos(a.start)
                    const x1 = pos(b.start)
                    const allowed = span
                      ? cols.flatMap((d, i) => (d >= span[0] && d <= span[1] ? [i] : []))
                      : []
                    const open = () => onDay(dayOf(b.start))
                    const tone = direct ? 'is-direct' : 'is-effect'
                    const gone = a.resources.filter((x) => !b.resources.includes(x))
                    const got = b.resources.filter((x) => !a.resources.includes(x))
                    return (
                      <li key={b.id} className={'kim-lane ' + tone}>
                        <div className="kim-info">
                          <div className="kim-what">
                            <b>{task(b)}</b>
                            <small>Visita {b.visit}</small>
                            {(gone.length > 0 || got.length > 0) && (
                              <small>
                                {gone.join(' / ') || '—'} → {got.join(' / ') || '—'}
                              </small>
                            )}
                          </div>
                          <div className="kim-when">
                            <s>
                              <span className="kim-sr">Abans: </span>
                              {when(a.start)}
                            </s>
                            <ArrowRight aria-hidden="true" />
                            <button
                              type="button"
                              onClick={open}
                              aria-label={`Ara: ${when(b.start)}. Obre el ${dm(dayOf(b.start))} al calendari`}
                            >
                              <span key={b.start}>{when(b.start)}</span>
                            </button>
                          </div>
                          <div className="kim-why">
                            <i>{direct ? 'Directa' : 'Efecte'}</i> {why}
                          </div>
                        </div>
                        <div className="kim-track" aria-hidden="true">
                          {allowed.length > 0 && (
                            <span
                              className="kim-window"
                              style={{
                                left: (allowed[0] / n) * 100 + '%',
                                width: ((allowed[allowed.length - 1] - allowed[0] + 1) / n) * 100 + '%',
                              }}
                            />
                          )}
                          <span
                            className={
                              'kim-arc' + (x1 < x0 ? ' is-back' : '') + (x1 === x0 ? ' is-same' : '')
                            }
                            style={{
                              left: Math.min(x0, x1) + '%',
                              width: Math.abs(x1 - x0) + '%',
                              animationDelay: lane * 45 + 'ms',
                            }}
                          />
                          <span
                            className="kim-from"
                            style={{ left: x0 + '%' }}
                            title={'Abans · ' + when(a.start)}
                          />
                          <button
                            type="button"
                            tabIndex={-1}
                            className={'kim-to' + (x1 === x0 ? ' is-same' : '')}
                            style={{ left: x1 + '%', animationDelay: lane++ * 45 + 180 + 'ms' }}
                            title={'Ara · ' + when(b.start) + ' · Obre al calendari'}
                            onClick={open}
                          >
                            <i key={b.start} />
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
