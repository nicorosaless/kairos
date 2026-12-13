import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  ClipboardCheck,
  Clock3,
  FileText,
  FlaskConical,
  History,
  ListChecks,
  Printer,
  RotateCcw,
  UserRound,
} from 'lucide-react'
import { date, stamp, type Catalog, type Slot } from './types'
import {
  STUDY,
  SERVICES,
  draft,
  emptyForm,
  entries,
  example,
  followUp,
  gaps,
  hasReport,
  priorFor,
  template,
  visitKey,
  type Form,
  type Procedure,
  type Selection,
  type VisitSession,
} from './visitModel'
import './visits.css'

const when = (iso: string) =>
  new Date(iso).toLocaleString('ca-ES', { dateStyle: 'short', timeStyle: 'short' })
const day = (minutes: number) => new Date(date(Math.floor(minutes / 1440)) + 'T12:00:00')
const datesLabel = new Intl.DateTimeFormat('ca-ES', { day: 'numeric', month: 'short', year: 'numeric' })
const visitName = (catalog: Catalog, id: string) =>
  catalog.visits.find((v) => v.visit_id === id)?.nom ?? id
type Props = { session: VisitSession; catalog: Catalog; slots: Slot[]; onCalendar: (d: number) => void }
type Panel = 'record' | 'note' | 'coordination'

export function Visits({ session, catalog, slots, onCalendar }: Props) {
  const [panel, setPanel] = useState<Panel>('record')
  const [service, setService] = useState(SERVICES[0])
  const [reviewed, confirm] = useState(false)
  const [replace, setReplace] = useState(false)
  const root = useRef<HTMLElement>(null)
  const { book, selection } = session
  const { pid, visit } = selection
  const key = visitKey(selection)
  const entry = book[key] ?? { ...selection, form: emptyForm() }
  const { form, approval, edit } = entry
  const items = approval?.items ?? template(catalog, slots, selection)
  const before = approval?.before ?? priorFor(catalog, book, selection)
  const active = before.events.filter((e) => e.active)
  const past = before.events.filter((e) => !e.active)
  const patients = [...new Set(slots.filter((s) => s.study === STUDY).map((s) => s.pid))].sort()
  const dates = items.flatMap((p) => (p.slot ? [p.slot.start] : [])).sort((a, b) => a - b)
  const services = SERVICES.filter((s) => items.some((p) => p.service === s))
  const current = services.includes(service) ? service : services[0]
  const group = items.filter((p) => p.service === current)
  const completed = items.filter((i) => !!form.status[i.code]).length
  const missing = gaps(form, before, items, visit)
  const tasks = followUp(form, items)
  const generated = draft(selection, items, before, form)
  const text = approval?.note ?? edit?.text ?? generated
  const stale = !!edit && !approval && edit.source !== generated
  const next = catalog.visits[catalog.visits.findIndex((v) => v.visit_id === visit) + 1]
  const demo = pid === 'P001' && visit === 'B'
  const state = approval ? 'Validada' : book[key] ? 'En curs' : 'Per registrar'
  function changePanel(p: Panel) {
    setPanel(p)
    confirm(false)
    setReplace(false)
    root.current?.scrollTo(0, 0)
  }
  function select(s: Selection, p: Panel = 'record') {
    session.select(s)
    setService(SERVICES[0])
    changePanel(p)
  }
  function patch(fields: Partial<Form>) {
    session.write({ ...entry, form: { ...form, ...fields } })
    confirm(false)
  }
  function jump(role: string) {
    setService(role)
    changePanel('record')
  }
  useEffect(() => {
    confirm(false)
    setReplace(false)
  }, [key])
  const coordination = panel === 'coordination'
  return (
    <section className="kv" ref={root} aria-label="Visites i seguiment">
      <div className="kv-frame">
        <div className="kv-bar">
          <div className="kv-ident">
            <FlaskConical size={16} /> NEURO-RUTA-02 <span>Protocol v2.1</span>
          </div>
          <div className="kv-safe">Dades sintètiques · Només en aquesta pestanya</div>
        </div>
        {session.volatile && (
          <div role="alert" className="kv-warn">
            El navegador no permet desar la sessió. Els canvis es perdran en sortir.
          </div>
        )}
        <div className="kv-heading">
          <div className="kv-pickers">
            <label>
              <UserRound size={18} />
              <select
                aria-label="Participant de la visita"
                value={pid}
                onChange={(e) => select({ pid: e.target.value, visit })}
              >
                {patients.map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
            </label>
            <ChevronRight className="kv-sep" size={18} />
            <label>
              <select
                aria-label="Visita del protocol"
                value={visit}
                onChange={(e) => select({ pid, visit: e.target.value })}
              >
                {catalog.visits.map((row) => (
                  <option value={row.visit_id} key={row.visit_id}>
                    {row.nom}
                  </option>
                ))}
              </select>
            </label>
            <span className={'kv-state' + (approval ? ' is-signed' : '')}>{state}</span>
          </div>
          {!!dates.length && (
            <button
              className="kv-link"
              onClick={() => onCalendar(Math.floor(dates[0] / 1440))}
              title="Ves al primer dia de la visita"
            >
              <CalendarDays size={15} />
              {datesLabel.formatRange(day(dates[0]), day(dates[dates.length - 1]))}{' '}
              <ArrowUpRight size={14} />
            </button>
          )}
        </div>
        <nav className="kv-nav" aria-label="Apartats de la visita">
          <button aria-pressed={panel === 'record'} onClick={() => changePanel('record')}>
            <ClipboardCheck />
            Registre
          </button>
          <button aria-pressed={panel === 'note'} onClick={() => changePanel('note')}>
            <FileText />
            Curs clínic
          </button>
          <button aria-pressed={coordination} onClick={() => changePanel('coordination')}>
            <ListChecks />
            Coordinació
            {session.unfinished > 0 && (
              <b aria-label={session.unfinished === 1 ? '1 pendent' : session.unfinished + ' pendents'}>
                {session.unfinished}
              </b>
            )}
          </button>
        </nav>
        {coordination ? (
          <Coordination session={session} catalog={catalog} select={select} />
        ) : (
          <div className="kv-grid">
            {panel === 'record' ? (
              <div className="kv-sheet">
                <header className="kv-row">
                  <div>
                    <h2>Registre de la visita</h2>
                    <p>
                      {completed} de {items.length} activitats registrades
                    </p>
                  </div>
                  {demo && !book[key] && (
                    <button
                      className="kv-example"
                      title="Omple la visita basal amb un exemple fictici. Podràs revisar-lo abans de validar."
                      onClick={() => patch(example(items, before))}
                    >
                      <FlaskConical size={15} /> Simula E12
                    </button>
                  )}
                  {!demo && !book[visitKey({ pid: 'P001', visit: 'B' })] && (
                    <button className="kv-link" onClick={() => select({ pid: 'P001', visit: 'B' })}>
                      Obre l’exemple E12 <ArrowRight size={14} />
                    </button>
                  )}
                </header>
                <div className="kv-progress" aria-hidden>
                  {items.map((i) => (
                    <i key={i.code} className={form.status[i.code] || ''} />
                  ))}
                </div>
                <div className="kv-roles" role="group" aria-label="Professional">
                  {services.map((s) => {
                    const ready =
                      items.filter((i) => i.service === s).every((i) => !!form.status[i.code]) &&
                      !missing.some((g) => g.service === s)
                    return (
                      <button key={s} onClick={() => setService(s)} aria-pressed={s === current}>
                        {ready && <Check size={14} />}
                        {s}
                      </button>
                    )
                  })}
                </div>
                <fieldset disabled={!!approval} className="kv-fields">
                  {group.map((item) => (
                    <ProcedureRow key={item.code} item={item} form={form} patch={patch} />
                  ))}
                  {current === 'Neurologia' && form.status.A02 !== 'missed' && (
                    <>
                      <div className="kv-pair">
                        <label>
                          Situació clínica *
                          <select
                            value={form.situation}
                            onChange={(e) => patch({ situation: e.target.value })}
                          >
                            <option value="">Selecciona l’estat</option>
                            <option>Sense canvis referits</option>
                            <option>Amb canvis</option>
                          </select>
                        </label>
                        {visit !== 'S' && (
                          <label>
                            Medicació concomitant *
                            <select
                              value={form.medication}
                              onChange={(e) => patch({ medication: e.target.value })}
                            >
                              <option value="">Revisa la medicació</option>
                              <option value="igual">Sense canvis</option>
                              <option value="canvi">Actualitzada</option>
                            </select>
                          </label>
                        )}
                      </div>
                      {visit !== 'S' && form.medication === 'canvi' && (
                        <label>
                          Medicació fictícia actualitzada *
                          <input
                            maxLength={150}
                            value={form.newMedication}
                            onChange={(e) => patch({ newMedication: e.target.value })}
                          />
                        </label>
                      )}
                      {visit !== 'S' &&
                        active.map((a) => (
                          <div className="kv-ae" key={a.id}>
                            <span>
                              <b>Revisió de {a.id} *</b>
                              <small>{a.value}</small>
                            </span>
                            <select
                              aria-label={'Estat de ' + a.id}
                              value={form.events[a.id] ?? ''}
                              onChange={(e) =>
                                patch({
                                  events: {
                                    ...form.events,
                                    [a.id]: e.target.value as Form['events'][string],
                                  },
                                })
                              }
                            >
                              <option value="">Per revisar</option>
                              <option value="active">Continua actiu</option>
                              <option value="closed">Tancat</option>
                            </select>
                          </div>
                        ))}
                    </>
                  )}
                  {current === 'Infermeria' && form.status.A03 !== 'missed' && (
                    <label>
                      Constants de prova *
                      <input
                        maxLength={180}
                        value={form.vitals}
                        placeholder="Registre de constants simulades"
                        onChange={(e) => patch({ vitals: e.target.value })}
                      />
                    </label>
                  )}
                  {current === 'Neuropsicologia' && form.status.A04 !== 'missed' && (
                    <label>
                      Puntuació de prova *
                      <input
                        type="number"
                        step="any"
                        value={form.score}
                        placeholder="Valor sintètic"
                        onChange={(e) => patch({ score: e.target.value })}
                      />
                    </label>
                  )}
                  <label>
                    {current === 'Infermeria' ? 'Incidències i observacions' : 'Observacions'}
                    {current === 'Neurologia' && form.situation === 'Amb canvis' ? ' *' : ''}
                    <textarea
                      rows={2}
                      placeholder="Fes servir només dades fictícies"
                      maxLength={800}
                      value={form.notes[current] ?? ''}
                      onChange={(e) => patch({ notes: { ...form.notes, [current]: e.target.value } })}
                    />
                  </label>
                </fieldset>
                <div className="kv-foot">
                  <small>
                    {approval
                      ? 'Validada el ' + when(approval.at)
                      : '* Camps obligatoris segons el procediment'}
                  </small>
                  <button className="btn primary" onClick={() => changePanel('note')}>
                    {approval ? 'Veure el curs clínic' : 'Revisa l’esborrany'} <ArrowRight />
                  </button>
                </div>
              </div>
            ) : (
              <div className="kv-sheet kv-document">
                <div className="kv-row">
                  <div>
                    <h2>{approval ? 'Curs clínic validat' : 'Esborrany del curs clínic'}</h2>
                    <p>
                      {approval
                        ? 'Validació simulada · ' + when(approval.at)
                        : 'Revisa el text generat a partir del registre i edita’l abans de validar.'}
                    </p>
                  </div>
                  <button
                    className="kv-print"
                    aria-label="Imprimeix el curs clínic"
                    title="Imprimeix"
                    onClick={() => window.print()}
                  >
                    <Printer size={17} />
                  </button>
                </div>
                {!approval && missing.length > 0 && (
                  <div className="kv-warn" role="alert">
                    <b>Falta completar el registre</b>
                    <div className="kv-row">
                      <span>{missing[0].message}</span>
                      <button className="kv-link" onClick={() => jump(missing[0].service)}>
                        Completa el registre <ArrowRight size={14} />
                      </button>
                    </div>
                  </div>
                )}
                {stale && (
                  <div className="kv-warn" role="alert">
                    El registre ha canviat. Actualitza l’esborrany abans de validar.
                  </div>
                )}
                {approval ? (
                  <div className="kv-signed">{text}</div>
                ) : (
                  <>
                    <textarea
                      className="kv-draft"
                      aria-label="Esborrany del curs clínic"
                      value={text}
                      onChange={(e) => {
                        session.write({
                          ...entry,
                          edit: { source: edit?.source ?? generated, text: e.target.value },
                        })
                        confirm(false)
                      }}
                    />
                    {edit && (
                      <div className="kv-row">
                        {replace ? (
                          <>
                            <span>Vols substituir les edicions pel registre actual?</span>
                            <button
                              className="kv-link"
                              onClick={() => {
                                session.write({ ...entry, edit: undefined })
                                setReplace(false)
                                confirm(false)
                              }}
                            >
                              Sí, actualitza
                            </button>
                            <button className="kv-link" onClick={() => setReplace(false)}>
                              Cancel·la
                            </button>
                          </>
                        ) : (
                          <button className="kv-link" onClick={() => setReplace(true)}>
                            <RotateCcw size={14} /> Actualitza l’esborrany
                          </button>
                        )}
                      </div>
                    )}
                    <label className="kv-check">
                      <input
                        type="checkbox"
                        checked={reviewed}
                        disabled={!!missing.length || stale || !text.trim()}
                        onChange={(e) => confirm(e.target.checked)}
                      />
                      He revisat el registre i el curs clínic de prova.
                    </label>
                  </>
                )}
                <div className="kv-paper" aria-hidden>
                  <strong>
                    Simulació · Sense ús clínic · {pid} · {visitName(catalog, visit)}
                  </strong>
                  {'\n'}
                  {text}
                </div>
                <div className="kv-foot">
                  <small>Cap dada s’envia a l’hospital.</small>
                  {approval ? (
                    <button className="btn primary" onClick={() => changePanel('coordination')}>
                      Ves a coordinació <ArrowRight />
                    </button>
                  ) : (
                    <button
                      className="btn primary"
                      disabled={!reviewed || !!missing.length || stale || !text.trim()}
                      onClick={() => {
                        session.approve(entry, items, before, text)
                        changePanel('coordination')
                      }}
                    >
                      <CheckCircle2 /> Valida la visita
                    </button>
                  )}
                </div>
              </div>
            )}
            <aside className="kv-side">
              <section>
                <h3>
                  <History size={17} /> Abans de la visita
                </h3>
                {active.length > 0 && (
                  <div className="kv-prior">
                    <div className="kv-label">Esdeveniments actius</div>
                    {active.map((a) => (
                      <div className="kv-event" key={a.id}>
                        <i />
                        {a.id} · {a.value}
                      </div>
                    ))}
                  </div>
                )}
                <div className="kv-prior">
                  <div className="kv-label">Medicació vigent</div>
                  <b>{before.medication || 'Sense registre previ'}</b>
                </div>
                <div className="kv-prior">
                  <div className="kv-label">Neuropsicologia anterior</div>
                  <b>{before.score || 'Sense registre previ'}</b>
                </div>
                {!!past.length && (
                  <details>
                    <summary>Historial d’esdeveniments tancats ({past.length})</summary>
                    {past.map((a) => (
                      <p key={a.id}>
                        {a.id} · {a.value} · Tancat
                      </p>
                    ))}
                  </details>
                )}
              </section>
              <section>
                <h3>
                  <ListChecks size={17} /> Següent pas
                </h3>
                {approval ? (
                  <>
                    <p>
                      Visita validada.{' '}
                      {approval.tasks.length
                        ? approval.tasks.length +
                          (approval.tasks.length === 1
                            ? ' tasca de seguiment a coordinació.'
                            : ' tasques de seguiment a coordinació.')
                        : 'Sense tasques de seguiment.'}
                    </p>
                  </>
                ) : missing.length ? (
                  <>
                    <p>{missing[0].message}</p>
                    <button className="kv-link" onClick={() => jump(missing[0].service)}>
                      Revisa {missing[0].service} <ArrowRight size={14} />
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      Registre complet.{' '}
                      {tasks.length
                        ? tasks.length +
                          ' ' +
                          (tasks.length === 1
                            ? 'pendent per a coordinació.'
                            : 'pendents per a coordinació.')
                        : 'Cap resultat pendent.'}
                    </p>
                    {tasks.map((t) => (
                      <div key={t.code} className="kv-task-hint">
                        <Clock3 size={14} />
                        {t.title} · {t.label}
                      </div>
                    ))}
                  </>
                )}
                {next && <div className="kv-next">Propera visita · {next.nom}</div>}
              </section>
              {demo && !approval && (
                <small className="kv-help">
                  E12 · La selecció de P001 aporta un esdeveniment actiu i un de tancat. La simulació és
                  independent del calendari.
                </small>
              )}
            </aside>
          </div>
        )}
      </div>
    </section>
  )
}

function ProcedureRow({
  item,
  form,
  patch,
}: {
  item: Procedure
  form: Form
  patch: (fields: Partial<Form>) => void
}) {
  const { code, title, slot } = item
  const status = form.status[code] ?? ''
  return (
    <div className={'kv-procedure ' + status}>
      <div className="kv-row">
        <div className="kv-act">
          {status === 'done' ? <CheckCircle2 size={17} /> : <CircleDashed size={17} />}
          <div>
            <b>{title}</b>
            <small>
              {slot ? stamp(slot.start) + ' · ' + slot.duration + ' min' : 'Sense cita'} ·{' '}
              {item.conditional ? 'Condicional' : 'Obligatòria'}
            </small>
          </div>
        </div>
        <select
          aria-label={'Estat de ' + title}
          value={status}
          onChange={(e) =>
            patch({ status: { ...form.status, [code]: e.target.value as Form['status'][string] } })
          }
        >
          <option value="">Per fer</option>
          <option value="done">Feta</option>
          <option value="missed">No feta</option>
        </select>
      </div>
      {status === 'missed' && (
        <label>
          Motiu de la incidència *
          <input
            aria-label={'Motiu de ' + title}
            maxLength={240}
            value={form.reason[code] ?? ''}
            onChange={(e) => patch({ reason: { ...form.reason, [code]: e.target.value } })}
          />
        </label>
      )}
      {status === 'done' && hasReport(code) && (
        <label>
          Estat del resultat *
          <select
            aria-label={'Resultat de ' + title}
            value={form.result[code] ?? ''}
            onChange={(e) =>
              patch({ result: { ...form.result, [code]: e.target.value as Form['result'][string] } })
            }
          >
            <option value="">Selecciona l’estat</option>
            <option value="pending">Resultat pendent</option>
            <option value="received">Resultat rebut</option>
          </select>
        </label>
      )}
    </div>
  )
}

function Coordination({
  session,
  catalog,
  select,
}: {
  session: VisitSession
  catalog: Catalog
  select: (s: Selection, p?: Panel) => void
}) {
  const list = entries(session.book)
  return (
    <div className="kv-sheet kv-queue">
      <div className="kv-row">
        <div>
          <h2>Seguiment de visites</h2>
          <p>
            {list.length} {list.length === 1 ? 'visita validada' : 'visites validades'} ·{' '}
            {session.unfinished} {session.unfinished === 1 ? 'tasca pendent' : 'tasques pendents'}
          </p>
        </div>
        <button className="kv-link" onClick={() => select(session.selection)}>
          Torna al registre <ArrowRight size={14} />
        </button>
      </div>
      {!list.length && (
        <div className="kv-empty">
          <ClipboardCheck size={26} />
          <b>Encara no hi ha visites validades.</b>
          <p>
            Quan validis el curs clínic, hi trobaràs els procediments no fets i els resultats pendents.
          </p>
        </div>
      )}
      {list.map((e) => {
        const next = catalog.visits[catalog.visits.findIndex((v) => v.visit_id === e.visit) + 1]
        const ready = next && session.book[visitKey({ pid: e.pid, visit: next.visit_id })]
        const pending = e.approval.after.events.filter((a) => a.active)
        const done = e.approval.items.filter((i) => e.form.status[i.code] === 'done').length
        return (
          <article className="kv-episode" key={visitKey(e)}>
            <header className="kv-row">
              <div className="kv-act">
                <CheckCircle2 size={21} />
                <div>
                  <h3>
                    {e.pid} · {visitName(catalog, e.visit)}
                  </h3>
                  <small>
                    Validada el {when(e.approval.at)} · {done} de {e.approval.items.length} activitats
                    fetes
                  </small>
                </div>
              </div>
              <button className="kv-link" onClick={() => select(e, 'note')}>
                <FileText size={15} /> Consulta el curs clínic
              </button>
            </header>
            {e.approval.tasks.map((t) => {
              const resolved = e.resolved?.[t.code]
              return (
                <div className={'kv-follow kv-row' + (resolved ? ' is-done' : '')} key={t.code}>
                  <div className="kv-act">
                    {resolved ? <Check size={17} /> : <Clock3 size={17} />}
                    <div>
                      <b>{t.title}</b>
                      <small>{resolved ? 'Gestionat el ' + when(resolved) : t.label}</small>
                    </div>
                  </div>
                  {!resolved && (
                    <button className="btn" onClick={() => session.finish(e, t.code)}>
                      {t.action}
                    </button>
                  )}
                </div>
              )
            })}
            {next && (
              <div className="kv-row kv-forward">
                <div>
                  <b>Propera visita · {next.nom}</b>
                  {!!pending.length && !ready?.approval && (
                    <p>{pending.map((a) => a.id).join(', ')} · Pendent de revisió</p>
                  )}
                  {ready?.approval && <p>Visita ja validada</p>}
                </div>
                <button
                  className="btn primary"
                  onClick={() => select({ pid: e.pid, visit: next.visit_id })}
                >
                  Obre {next.nom} <ArrowRight />
                </button>
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}

export function VisitHistory({
  session,
  catalog,
  open,
}: {
  session: VisitSession
  catalog: Catalog
  open: (s: Selection) => void
}) {
  const list = entries(session.book)
  if (!list.length) return null
  return (
    <section className="kv-log" aria-label="Historial de visites">
      <h3>Visites validades</h3>
      {list.map((e) => {
        const left = e.approval.tasks.filter((t) => !e.resolved?.[t.code]).length
        return (
          <button key={visitKey(e)} className="item" onClick={() => open(e)}>
            <ClipboardCheck size={17} />
            <span>
              {e.pid} · {visitName(catalog, e.visit)}
              <small>
                {when(e.approval.at)} ·{' '}
                {left
                  ? left + (left === 1 ? ' tasca pendent' : ' tasques pendents')
                  : 'Seguiment al dia'}
              </small>
            </span>
            <ArrowUpRight size={15} />
          </button>
        )
      })}
    </section>
  )
}
