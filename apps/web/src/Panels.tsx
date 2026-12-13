import { DateField } from './DateField'
import { Calls } from './Calls'
import { nameOf } from './names'
import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  Layers3,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react'
import {
  clock,
  date,
  indexOfDay,
  stamp,
  task,
  who,
  type Deficit,
  type Catalog,
  type EventSpec,
  type Proposal,
  type Slot,
  type Snapshot,
} from './types'

export function Changes({
  proposal,
  index,
  focus,
  summaryOnly = false,
}: {
  proposal: Proposal
  index: number
  summaryOnly?: boolean
  focus?: (day: number) => void
}) {
  const opt = proposal.options[index]
  const people = new Set(opt.changes.map((x) => who(x.before)))
  return (
    <>
      <div className="metrics">
        <b>
          {people.size}
          <small>Persones</small>
        </b>
        <b>
          {opt.changes.length}
          <small>Cites modificades</small>
        </b>
        <b>
          {Object.values(opt.days).reduce((a, v) => a + Math.max(0, v), 0)}
          <small>Dies afegits</small>
        </b>
      </div>
      {Object.entries(opt.days)
        .filter(([, n]) => n > 0)
        .map(([p, n]) => (
          <div key={p} className="extra">
            <TriangleAlert size={14} />
            {p.replace(':', ' · ')} · +{n} {n === 1 ? 'dia' : 'dies'}
          </div>
        ))}
      {!opt.changes.length && <p>No cal moure cap cita. Es desarà el canvi de configuració.</p>}
      {!summaryOnly &&
        opt.changes.map(({ before: a, after: b }) => (
          <button
            type="button"
            className="change"
            key={b.id}
            disabled={!focus}
            onClick={() => focus?.(Math.floor(b.start / 1440))}
          >
            <span>
              <b>{who(b)}</b> · {task(b)} {proposal.affected.includes(b.id) && <i>Directe</i>}
            </span>
            <span>
              <s>{stamp(a.start)}</s> <ArrowRight size={13} /> <strong>{stamp(b.start)}</strong>
            </span>
            <small>
              {a.resources.join() !== b.resources.join() ? a.resources.join(' / ') + ' → ' : ''}
              {b.resources.join(' / ')}
            </small>
          </button>
        ))}
    </>
  )
}

export function Shortfall({ findings }: { findings: Deficit[] }) {
  return (
    <section className="shortfall">
      <strong>Capacitat insuficient</strong>
      <p>
        L’agenda es manté intacta. Cada prova inclou 10 min de preparació.{' '}
        {findings.length > 1 && 'El càlcul conjunt ja inclou NEURO.'}
      </p>
      {findings.map((f) => (
        <article key={f.resources + f.scope}>
          <b>{f.scope}</b>
          <h3>Falten almenys {f.deficit} min útils</h3>
          <span>
            {f.resources} · {f.period}
          </span>
          <p>
            {f.details}. Calen {f.demand} min i n’hi ha {f.usable} d’aprofitables.
          </p>
          <strong>Demana {f.request} a Imatge.</strong>
        </article>
      ))}
      <p>És un mínim de capacitat. Cal confirmar les franges i tornar a validar l’agenda.</p>
    </section>
  )
}

function TightWindows({ changes, agenda }: Proposal['options'][number]) {
  return changes.map(({ after: s }) => {
    if (s.visit !== 'S' || s.activity !== 'A10') return null
    const basal = agenda.slots
      .filter((t) => t.study === s.study && t.pid === s.pid && t.visit === 'B')
      .sort((a, b) => a.start - b.start)[0]
    if (!basal) return null
    for (let d = Math.floor(s.start / 1440) + 1; d < Math.floor(basal.start / 1440); d++) {
      if (d % 7 >= 1 && d % 7 <= 5) return null
    }
    return (
      <div key={s.id} className="extra">
        <TriangleAlert size={18} />
        <span>
          <b>{who(s)} · Marge ajustat</b>
          <br />
          Selecció el {stamp(s.start).slice(0, 5)} i inici de la basal el{' '}
          {stamp(basal.start).slice(0, 5)}. Cap dia de dilluns a divendres entremig.
        </span>
      </div>
    )
  })
}

export function Review({
  p,
  index,
  setIndex,
  focus,
  impactView,
  chained = false,
  applyChain,
  ...actions
}: {
  p: Proposal
  index: number
  setIndex: (n: number) => void
  focus: (d: number) => void
  impactView: boolean
  chained?: boolean
  applyChain?: () => void
} & (
  | { previewCalls: () => void }
  | {
      decide: (n: number | null, r: string) => void
      convert: () => void
      close: () => void
      others: number
    }
)) {
  const [reason, setReason] = useState('')
  const opt = p.options[index]
  const first = [...new Set(opt?.changes.map((c) => nameOf(c.after).split(' ')[0]) ?? [])]
  const recipients = first.length > 1 ? first.slice(0, -1).join(', ') + ' i ' + first.at(-1) : first[0]
  const extraDays = (o: typeof opt) => Object.values(o.days).reduce((a, d) => a + Math.max(0, d), 0)
  const alternate = p.options.length === 2 ? p.options[1 - index] : undefined
  const tradeoff = alternate && extraDays(alternate) !== extraDays(opt)
  const grouped = tradeoff
    ? p.options[1].changes.filter((c) => !p.options[0].changes.some((x) => x.after.id === c.after.id))
    : []
  return (
    <aside className="review">
      <div className="row">
        <span className="eyebrow">{p.id ? 'Pendent de validació' : 'Simulació aïllada'}</span>
        {'close' in actions && (
          <button aria-label="Tanca" className="icon" onClick={actions.close}>
            <X />
          </button>
        )}
      </div>
      <h2>{p.title}</h2>
      {p.issue ? (
        p.deficits?.length ? (
          <Shortfall findings={p.deficits} />
        ) : (
          <p className="extra">{p.issue}</p>
        )
      ) : (
        <>
          <div className="muted">
            <ShieldCheck size={15} /> CP-SAT · regles del protocol auditades ·{' '}
            {p.seconds.toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s
          </div>
          {p.options.length > 1 && (
            <div className="seg">
              {p.options.map((o, i) => (
                <button
                  key={i}
                  aria-pressed={index === i}
                  className={index === i ? 'on' : ''}
                  onClick={() => setIndex(i)}
                >
                  <b>
                    {tradeoff
                      ? i === 0
                        ? 'Menys canvis'
                        : extraDays(o) === 0
                          ? 'Sense dies extra'
                          : 'Menys dies extra'
                      : 'Opció ' + (i + 1)}
                  </b>
                  <small>
                    {o.changes.length} canvis · {extraDays(o) === 0 ? '0' : '+' + extraDays(o)}{' '}
                    {extraDays(o) === 1 ? 'dia' : 'dies'}
                  </small>
                </button>
              ))}
            </div>
          )}
          <div className="review-list">
            <Changes proposal={p} index={index} focus={focus} summaryOnly={impactView} />
            {impactView && tradeoff && (
              <div className="tradeoff">
                <strong>{index === 0 ? 'Què conservem?' : 'Què agrupem?'}</strong>
                {grouped
                  .filter(({ before, after }, i, all) => {
                    const pick = (c: { before: Slot; after: Slot }) => (index === 0 ? c.before : c.after)
                    const key = (s: Slot) => who(s) + ':' + Math.floor(s.start / 1440)
                    return all.findIndex((c) => key(pick(c)) === key(pick({ before, after }))) === i
                  })
                  .slice(0, 3)
                  .map(({ before, after }) => {
                    const target = index === 0 ? before : after
                    const day = Math.floor(target.start / 1440)
                    const sameDay = opt.agenda.slots
                      .filter((s) => who(s) === who(target) && Math.floor(s.start / 1440) === day)
                      .sort((a, b) => a.start - b.start)
                    return (
                      <div key={after.id}>
                        <p>
                          {who(target)} ·{' '}
                          {index === 0
                            ? 'Es manté la cita de ' +
                              task(before) +
                              ' del ' +
                              stamp(before.start).slice(0, 5)
                            : 'Es mou ' + task(before) + ' al ' + stamp(after.start).slice(0, 5)}
                          .
                        </p>
                        {sameDay.map((s) => (
                          <div className="row appointment-detail" key={s.id}>
                            <span>{task(s)}</span>
                            <b>
                              {clock(s.start)}–{clock(s.start + s.duration)}
                            </b>
                          </div>
                        ))}
                      </div>
                    )
                  })}
                <p>
                  {index === 0
                    ? 'Es mouen menys cites. Revisa els dies afegits amb les persones afectades.'
                    : 'Confirma la disponibilitat amb els serveis implicats i valora la durada de la jornada amb la família.'}
                </p>
              </div>
            )}
            {impactView && <TightWindows {...opt} />}
            {(p.id || chained) && <Calls proposal={p} index={index} current preview />}
            {impactView && (
              <small className="validation-note">
                Un auditor independent, sense el solver, ha revisat finestres, recursos, ordre, trasllats
                i cites confirmades. Cal validació de coordinació.
              </small>
            )}
          </div>
          <div className="decision">
            {(p.id || chained) && opt.changes.length > 0 && (
              <small className="recipients">
                <b>S’enviarà a:</b>{' '}
                {[...new Map(opt.changes.map((c) => [who(c.after), nameOf(c.after)])).entries()]
                  .map(([id, name]) => `${name} (${id.split(' ')[1]})`)
                  .join(', ')}
              </small>
            )}
            {opt.status === 'FEASIBLE' && (
              <small>Solució vàlida. La cerca ha arribat al límit de temps.</small>
            )}
            {chained ? (
              <>
                <small>
                  Seqüència: cada incidència parteix de l’opció triada a l’anterior. Res no canvia fins
                  que l’apliquis.
                </small>
                {applyChain && (
                  <button className="btn primary" onClick={applyChain}>
                    <Check /> Aplica la seqüència i envia els missatges
                  </button>
                )}
              </>
            ) : 'previewCalls' in actions ? (
              <button
                className="btn primary to-families"
                aria-label="Previsualitza els missatges"
                onClick={actions.previewCalls}
              >
                <span>Missatges a {recipients}</span> <ArrowRight />
              </button>
            ) : p.id ? (
              <>
                {actions.others > 0 && (
                  <small>
                    Aprovar invalidarà {actions.others} propostes pendents de la mateixa versió.
                  </small>
                )}
                <input
                  placeholder="Motiu de la decisió"
                  aria-label="Motiu de la decisió"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={500}
                />
                <div className="row">
                  <button
                    className="btn"
                    disabled={!reason.trim()}
                    onClick={() => actions.decide(null, reason)}
                  >
                    Rebutja
                  </button>
                  <button
                    className="btn primary"
                    disabled={!reason.trim()}
                    onClick={() => actions.decide(index, reason)}
                  >
                    <Check /> Aprova els canvis
                  </button>
                </div>
              </>
            ) : (
              <>
                <small>
                  Es comprovarà que la tria continua vigent. L’agenda només canviarà quan aprovis la
                  proposta.
                </small>
                <button className="btn primary" onClick={actions.convert}>
                  Crea una proposta <ArrowRight />
                </button>
              </>
            )}
          </div>
        </>
      )}
    </aside>
  )
}

// Ready-made incidents from the challenge, so a demo never depends on typing dates.
const presets: [string, EventSpec][] = [
  ['E03 · PET 3/2', { kind: 'block', resource: 'PET01', day: 3, length: 1 }],
  ['E01 · RM 2/2', { kind: 'block', resource: 'RM01', day: 2, length: 1 }],
  ['PET 10/2', { kind: 'block', resource: 'PET01', day: 10, length: 1 }],
  ['E06 · PET 59 dies', { kind: 'block', resource: 'PET01', day: 1, length: 59 }],
]

export function Incident({
  state,
  catalog,
  seed,
  simulation,
  run,
  chain,
}: {
  state: Snapshot
  catalog: Catalog
  seed: EventSpec
  simulation: boolean
  run: (event: EventSpec) => void
  /** Runs several incidents in a row, each on the schedule chosen for the previous one. */
  chain?: (events: EventSpec[]) => void
}) {
  const [form, set] = useState(seed)
  const [queued, queue] = useState<EventSpec[]>([])
  const dm = (d: number) => date(d).slice(8) + '/' + date(d).slice(5, 7)
  const label = (q: EventSpec) =>
    q.kind === 'block'
      ? `${q.resource} · ${dm(q.day ?? 1)}${(q.length ?? 1) > 1 ? ` · ${q.length} d` : ''}`
      : `Absència · ${who(state.agenda.slots.find((s) => s.id === q.slot)!)} · ${dm(q.day ?? 1)}`
  const chaining = !!chain && (form.kind === 'block' || form.kind === 'absence')
  const slots = state.agenda.slots
  const people = Array.from(new Map(slots.map((s) => [who(s), s])).values())
  const slot = slots.find((s) => s.id === form.slot)
  const day = form.day ?? Math.floor((form.start || 1440) / 1440)
  const affected = slots.filter(
    (s) =>
      s.start >= day * 1440 &&
      s.start < (day + (form.length || 1)) * 1440 &&
      (form.kind === 'block' ? s.resources.includes(form.resource!) : slot && who(slot) === who(s)),
  )
  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault()
        if (chaining && queued.length) chain([...queued, form])
        else run(form)
      }}
    >
      {form.kind === 'amend' ? (
        <>
          <p>
            IMAGEN-PILOTO · v{state.agenda.version}. Dies des de l’1 de febrer de 2027. La versió es
            publicarà quan s’aprovi la proposta.
          </p>
          <label>
            Visita
            <select
              value={form.visit}
              onChange={(e) =>
                set({ ...form, visit: e.target.value, window: state.agenda.windows[e.target.value] })
              }
            >
              {Object.keys(state.agenda.windows).map((k) => (
                <option key={k} value={k}>
                  {k} · {task(slots.find((s) => s.visit === k)!)}
                </option>
              ))}
            </select>
          </label>
          <div className="pair">
            {['Primer dia', 'Últim dia'].map((l, i) => (
              <label key={l}>
                {l}
                <input
                  type="number"
                  min={0}
                  max={90}
                  required
                  value={form.window![i]}
                  onChange={(e) => {
                    const window = [...form.window!] as [number, number]
                    window[i] = +e.target.value
                    set({ ...form, window })
                  }}
                />
              </label>
            ))}
          </div>
        </>
      ) : form.kind === 'move' ? (
        <>
          <p>
            {who(slot!)} · {task(slot!)} · {stamp(slot!.start)}
          </p>
          <div className="pair">
            <label>
              Nova data
              <DateField
                aria-label="Nova data"
                required
                min={date(1)}
                max={date(240)}
                value={date(day)}
                onChange={(e) =>
                  e.target.value &&
                  set({ ...form, start: indexOfDay(e.target.value) * 1440 + (form.start! % 1440) })
                }
              />
            </label>
            <label>
              Inici
              <input
                type="time"
                required
                value={clock(form.start!)}
                onChange={(e) => set({ ...form, start: day * 1440 + e.target.valueAsNumber / 60000 })}
              />
            </label>
          </div>
        </>
      ) : (
        <>
          {queued.length > 0 && (
            <div className="presets" aria-label="Seqüència d’incidències">
              <span className="eyebrow">Seqüència</span>
              {queued.map((q, i) => (
                <span key={i} className="chip is-queued">
                  {i + 1} · {label(q)}
                  <button
                    type="button"
                    aria-label={'Treu ' + label(q)}
                    onClick={() => queue(queued.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </span>
              ))}
              <span className="chip is-next">{queued.length + 1} · aquesta</span>
            </div>
          )}
          <div className="presets" aria-label="Escenaris preparats">
            <span className="eyebrow">Escenaris preparats</span>
            {presets.map(([label, event]) => (
              <button key={label} type="button" className="chip" onClick={() => set(event)}>
                {label}
              </button>
            ))}
          </div>
          <div className="seg">
            <button
              type="button"
              className={form.kind === 'block' ? 'on' : ''}
              onClick={() => set({ kind: 'block', resource: 'PET01', day, length: 1 })}
            >
              Recurs fora de servei
            </button>
            <button
              type="button"
              className={form.kind === 'absence' ? 'on' : ''}
              onClick={() => set({ kind: 'absence', slot: people[0].id, day, length: 1 })}
            >
              Absència
            </button>
          </div>
          {form.kind === 'block' ? (
            <label>
              Recurs
              <select value={form.resource} onChange={(e) => set({ ...form, resource: e.target.value })}>
                {catalog.resources.map((r) => (
                  <option key={r.resource_id} value={r.resource_id}>
                    {r.resource_id} · {r.nom}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              Participant
              <select
                value={people.find((s) => slot && who(s) === who(slot))?.id}
                onChange={(e) => set({ ...form, slot: e.target.value })}
              >
                {people.map((s) => (
                  <option key={s.id} value={s.id}>
                    {who(s)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="pair">
            <label>
              Primer dia
              <DateField
                aria-label="Primer dia"
                min={date(1)}
                max={date(240)}
                required
                value={date(day)}
                onChange={(e) => e.target.value && set({ ...form, day: indexOfDay(e.target.value) })}
              />
            </label>
            <label>
              Durada en dies
              <input
                type="number"
                required
                min={1}
                max={60}
                value={form.length ?? 1}
                onChange={(e) => set({ ...form, length: +e.target.value })}
              />
            </label>
          </div>
          <div className="affected">
            <b>{affected.length} cites directament afectades</b>
            {affected.slice(0, 6).map((s) => (
              <div key={s.id} className="row">
                <span>
                  {who(s)} · {task(s)}
                </span>
                <small>{stamp(s.start)}</small>
              </div>
            ))}
          </div>
        </>
      )}
      <small>
        {simulation || (chaining && queued.length)
          ? 'Simulació sense modificar l’agenda.'
          : 'Els canvis quedaran pendents de validació.'}
      </small>
      {chaining && queued.length < 4 && (
        <button type="button" className="btn" onClick={() => queue([...queued, form])}>
          + Afegeix una altra incidència
        </button>
      )}
      <button className="btn primary">
        {chaining && queued.length
          ? `Calcula la seqüència (${queued.length + 1})`
          : simulation
            ? 'Simula l’impacte'
            : 'Calcula la proposta'}
        <ArrowRight />
      </button>
    </form>
  )
}

export function Today({
  state,
  calendar,
  review,
  select,
  create,
  sim,
}: {
  state: Snapshot
  calendar: (day: number) => void
  review: (p: Proposal) => void
  select: (s: Slot) => void
  create: () => void
  sim?: Proposal
}) {
  const today = state.agenda.slots.filter((s) => s.start < 2880).sort((a, b) => a.start - b.start)
  const pending = state.pending[0]
  const alert = pending || sim
  return (
    <div className="page today">
      <div className="row">
        <div>
          <div className="eyebrow">Dilluns · 1 de febrer de 2027</div>
          <h1>Bon dia, coordinació.</h1>
        </div>
        <button className="btn" onClick={() => calendar(1)}>
          <CalendarDays /> Obre el calendari <ArrowUpRight />
        </button>
      </div>
      <div className="banner">
        <div className="wave" />
        <div>
          <span className="tag">
            <span className="dot" />{' '}
            {pending
              ? 'Pendent de validació'
              : alert
                ? 'Escenari de demostració'
                : 'Agenda de la unitat'}
          </span>
          <h2>
            {pending
              ? pending.title
              : alert
                ? 'El PET del dimecres 3 queda fora de servei.'
                : 'Revisa la planificació de la setmana.'}
          </h2>
          <p>
            {alert
              ? alert.affected.length +
                ' cites afectades directament · ' +
                alert.options.length +
                (alert.options.length === 1 ? ' opció calculada' : ' alternatives calculades')
              : state.agenda.slots.length + ' cites planificades en dos assajos'}
          </p>
          <button className="btn primary" onClick={() => (alert ? review(alert) : create())}>
            {alert
              ? alert.options.length > 1
                ? 'Revisa les alternatives'
                : 'Revisa la proposta'
              : 'Nova incidència'}{' '}
            <ArrowRight />
          </button>
        </div>
      </div>
      <div className="today-grid">
        <div>
          <h3>
            Agenda d’avui <span className="number">{today.length}</span>
          </h3>
          {today.map((s) => (
            <button className="activity" key={s.id} onClick={() => select(s)}>
              <time>
                {clock(s.start)}
                <small>{clock(s.start + s.duration)}</small>
              </time>
              <span className={'stripe ' + (s.study.startsWith('NEURO') ? '' : 'green')} />
              <span>
                <b>{task(s)}</b>
                <small>
                  {who(s)} · {s.visit}
                </small>
              </span>
              <small>{s.resources[0]}</small>
              <ChevronRight size={15} />
            </button>
          ))}
        </div>
        <div>
          <h3>Assajos actius</h3>
          {[...new Set(state.agenda.slots.map((s) => s.study))].map((study) => {
            const list = state.agenda.slots.filter((s) => s.study === study)
            return (
              <button
                className="study"
                key={study}
                onClick={() => calendar(Math.floor(Math.min(...list.map((s) => s.start)) / 1440))}
              >
                <Layers3 size={18} />
                <span>
                  <b>{study}</b>
                  <small>
                    {new Set(list.map((s) => s.pid)).size} participants · {list.length} cites
                  </small>
                </span>
                <ArrowUpRight size={16} />
              </button>
            )
          })}
          <h3>Pròxims tancaments de finestra</h3>
          {state.agenda.slots
            .filter((s) => s.visit === 'B' && s.activity === 'A09')
            .sort((a, b) => a.start - b.start)
            .slice(0, 4)
            .map((s) => (
              <button className="study" key={s.id} onClick={() => select(s)}>
                <Clock3 size={16} />
                <span>{who(s)} · Selecció</span>
                <b>{stamp(s.start - 1440).slice(0, 5)}</b>
              </button>
            ))}
        </div>
      </div>
    </div>
  )
}
