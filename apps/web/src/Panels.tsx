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
}: {
  proposal: Proposal
  index: number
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
          +{Object.values(opt.days).reduce((a, v) => a + Math.max(0, v), 0)}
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
      {opt.changes.map(({ before: a, after: b }) => (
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

export function Review({
  p,
  index,
  setIndex,
  focus,
  decide,
  convert,
  close,
  others,
}: {
  p: Proposal
  index: number
  setIndex: (n: number) => void
  focus: (d: number) => void
  decide: (n: number | null, r: string) => void
  convert: () => void
  close: () => void
  others: number
}) {
  const [reason, setReason] = useState('')
  const opt = p.options[index]
  return (
    <aside className="review">
      <div className="row">
        <span className="eyebrow">{p.id ? 'Pendent de validació' : 'Simulació aïllada'}</span>
        <button aria-label="Tanca" className="icon" onClick={close}>
          <X />
        </button>
      </div>
      <h2>{p.title}</h2>
      {p.issue ? (
        <p className="extra">{p.issue}</p>
      ) : (
        <>
          <div className="muted">
            <ShieldCheck size={15} /> Protocols verificats · {p.seconds.toFixed(2)} s
          </div>
          {p.options.length > 1 && (
            <div className="seg">
              {p.options.map((o, i) => (
                <button key={i} className={index === i ? 'on' : ''} onClick={() => setIndex(i)}>
                  {i === 0 ? 'Recomanada' : 'Alternativa'} · {o.changes.length}
                </button>
              ))}
            </div>
          )}
          <div className="review-list">
            <Changes proposal={p} index={index} focus={focus} />
          </div>
          <div className="decision">
            {opt.status === 'FEASIBLE' && (
              <small>Solució vàlida. La cerca ha arribat al límit de temps.</small>
            )}
            {p.id ? (
              <>
                {others > 0 && (
                  <small>Aprovar invalidarà {others} propostes pendents de la mateixa versió.</small>
                )}
                <input
                  placeholder="Motiu de la decisió"
                  aria-label="Motiu de la decisió"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={500}
                />
                <div className="row">
                  <button className="btn" disabled={!reason.trim()} onClick={() => decide(null, reason)}>
                    Rebutja
                  </button>
                  <button
                    className="btn primary"
                    disabled={!reason.trim()}
                    onClick={() => decide(index, reason)}
                  >
                    <Check /> Aprova els canvis
                  </button>
                </div>
              </>
            ) : (
              <>
                <small>
                  L’agenda activa es manté intacta. Torna a calcular sobre la versió vigent abans de
                  validar.
                </small>
                <button className="btn primary" onClick={convert}>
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

export function Incident({
  state,
  catalog,
  seed,
  simulation,
  run,
}: {
  state: Snapshot
  catalog: Catalog
  seed: EventSpec
  simulation: boolean
  run: (event: EventSpec) => void
}) {
  const [form, set] = useState(seed)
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
        run(form)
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
              <input
                type="date"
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
              <input
                type="date"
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
        {simulation
          ? 'Simulació sense modificar l’agenda.'
          : 'Els canvis quedaran pendents de validació.'}
      </small>
      <button className="btn primary">
        {simulation ? 'Simula l’impacte' : 'Calcula la proposta'}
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
                ' alternatives calculades'
              : state.agenda.slots.length + ' cites planificades en dos assajos'}
          </p>
          <button className="btn primary" onClick={() => (alert ? review(alert) : create())}>
            {alert ? 'Revisa les alternatives' : 'Nova incidència'} <ArrowRight />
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

export function Metrics({ catalog, capacity }: { catalog: Catalog; capacity: boolean }) {
  const [n, setN] = useState(5)
  const row = catalog.capacity[n - 1]
  const hours = (m: number) => Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min'
  return (
    <section className="page report">
      <div className="eyebrow">Laboratori · Dades sintètiques</div>
      <h1>{capacity ? 'Quantes altes hi caben?' : 'Sis mesos de visites'}</h1>
      {capacity ? (
        <>
          <p>
            Temps extraordinari de PET amb la resposta de NEURO-RUTA protegida. Inclou equip, sala i
            preparació.
          </p>
          <label>
            Altes d’IMAGEN-PILOTO · {n}
            <input type="range" min="1" max="5" value={n} onChange={(e) => setN(+e.target.value)} />
          </label>
          <h2>
            {hours(row.robust)} per cobrir {row.cases} avisos dobles
          </h2>
          {catalog.capacity.map((r) => (
            <button className="meter" key={r.n} onClick={() => setN(r.n)}>
              <b>
                {r.n} {r.n === 1 ? 'alta' : 'altes'}
              </b>
              <span>
                <i style={{ width: (100 * r.robust) / 680 + '%', opacity: n === r.n ? 1 : 0.45 }} />
              </span>
              <strong>{hours(r.robust)}</strong>
            </button>
          ))}
          <p>
            Amb {n} altes, el mínim sense incidències és de {hours(row.nominal)}. Les franges són
            hipotètiques i requereixen confirmació del servei.
          </p>
          {n === 5 && (
            <div className="note">
              En negociar els horaris entre assajos, 10 h 50 min van ser suficients per als 274 avisos
              simulats. Reservar mitja hora més va evitar 37 canvis de cita en el conjunt de les
              simulacions.
            </div>
          )}
        </>
      ) : (
        <>
          <p>
            NEURO-RUTA-02 · 478 activitats de 10 participants. Comparació d’agendes de referència
            verificades.
          </p>
          {catalog.measures.map((r, i) => (
            <div className="meter" key={r.name}>
              <b>
                {['Primer buit', 'Mínim de dies', 'Equilibrada', 'Resilient · 143R'][i]}
                <small>{hours(r.waiting_min)} d’espera</small>
              </b>
              <span>
                <i
                  style={{
                    width: (100 * r.days) / 189 + '%',
                    background: i === 0 ? '#cbc6be' : undefined,
                  }}
                />
              </span>
              <strong>{r.days} dies</strong>
            </div>
          ))}
          <h2>49 dies de desplaçament menys</h2>
          <p>
            El mínim de dies redueix l’assistència de 189 a 140 dies-persona. L’agenda activa parteix de
            143R, que va admetre reparacions en 106 de 106 incidències individuals simulades.
          </p>
        </>
      )}
    </section>
  )
}
