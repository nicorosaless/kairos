import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import * as Dialog from '@radix-ui/react-dialog'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesColumn,
  ClipboardCheck,
  ChevronRight,
  Download,
  FlaskConical,
  History,
  Inbox,
  ChevronDown,
  Bell,
  Layers3,
  MessageCircle,
  LoaderCircle,
  PanelLeft,
  Plus,
  Presentation as Projector,
  RotateCcw,
  Search,
  Settings2,
  SlidersHorizontal,
  Stethoscope,
  Sun,
  Upload,
  Users,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './app.css'
import {
  api,
  clock,
  stamp,
  task,
  who,
  type ScheduleError,
  type Catalog,
  type EventSpec,
  type Proposal,
  type Slot,
  type Snapshot,
} from './types'
import { AgendaList } from './AgendaList'
import { Calendar as Timeline } from './Calendar'
import { Directory } from './Directory'
import { Changes, Incident, Review, Shortfall, Today } from './Panels'
import { Metrics } from './Metrics'
import { Impact } from './Impact'
import { Calls } from './Calls'
import { Landing } from './Landing'
import { Presentation } from './Presentation'
import { Sms } from './Sms'
import { familyStatus, type Reply } from './family'
import { nameOf } from './names'
import { Visits, VisitHistory } from './Visits'
import { STUDY, useVisits, type Selection } from './visitModel'

const pages = {
  today: ['Avui', Sun],
  inbox: ['Safata', Inbox],
  calendar: ['Calendari', CalendarDays],
  participants: ['Participants', Users],
  visits: ['Visites', ClipboardCheck],
  studies: ['Assajos', Layers3],
  resources: ['Recursos', Stethoscope],
  planner: ['Planificador', SlidersHorizontal],
  simulations: ['Simulacions', FlaskConical],
  capacity: ['Capacitat', ChartNoAxesColumn],
  history: ['Historial', History],
  alerts: ['Avisos', Bell],
  settings: ['Dades i ajustos', Settings2],
} as const
type Page = keyof typeof pages
// The workspace shows what coordination operates on. Planning, capacity and the model live in #demo.
const primary: Page[] = [
  'calendar',
  'alerts',
  'participants',
  'visits',
  'studies',
  'resources',
  'history',
]
type Modal = 'search' | 'incident' | 'simulate' | 'slot' | 'reset' | 'amend' | null
const client = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } })
const example: EventSpec = { kind: 'block', resource: 'PET01', day: 3, length: 1 }
function Logo() {
  return (
    <svg width="29" height="29" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
      <path d="M4 3h7v10L22 3h8L16 16l14 13h-9L11 19v10H4z" />
      <circle cx="25" cy="16" r="3" fill="#db6438" />
    </svg>
  )
}
function App() {
  const [route, setRoute] = useState(location.hash)
  useEffect(() => {
    const change = () => {
      setRoute(location.hash)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  const stateQuery = useQuery({
    queryKey: ['state'],
    enabled: route !== '#demo',
    queryFn: () => api<Snapshot>('state'),
    // The phone and the coordination screen see each other's decisions and replies.
    refetchInterval: route === '#sms' ? 2500 : 4000,
  })
  const catalogQuery = useQuery({
    queryKey: ['catalog'],
    queryFn: () => api<Catalog>('catalog'),
    staleTime: Infinity,
  })
  if ((route !== '#demo' && stateQuery.isError) || catalogQuery.isError)
    return (
      <div className="loading">
        No s’ha pogut obrir l’agenda.{' '}
        <button className="btn" onClick={() => location.reload()}>
          Reintenta
        </button>
      </div>
    )
  if (route === '#demo' && catalogQuery.data)
    return <Presentation logo={<Logo />} catalog={catalogQuery.data} />
  if (!stateQuery.data || !catalogQuery.data)
    return (
      <div className="loading">
        <Logo /> Carregant la unitat…
      </div>
    )
  if (route === '#sms') return <Sms state={stateQuery.data} catalog={catalogQuery.data} />
  if (route === '#presentacio')
    return <Landing logo={<Logo />} slots={stateQuery.data.agenda.slots} catalog={catalogQuery.data} />
  return <Workspace state={stateQuery.data} catalog={catalogQuery.data} />
}
function Workspace({ state, catalog }: { state: Snapshot; catalog: Catalog }) {
  const repliesQuery = useQuery({
    queryKey: ['replies'],
    queryFn: () => fetch('/api/replies').then((r) => r.json() as Promise<Reply[]>),
    refetchInterval: 3000,
  })
  const replies = repliesQuery.data ?? []
  const [seen, setSeen] = useState(0)
  const [page, setPage] = useState<Page>(() => (location.hash === '#visites' ? 'visits' : 'calendar'))
  const visits = useVisits()
  const [modal, open] = useState<Modal>(null)
  const [collapsed, collapse] = useState(false)
  const [day, setDay] = useState(1)
  const [view, setView] = useState<'impact' | 'timeline' | 'list'>('timeline')
  const [reviewCollapsed, setReviewCollapsed] = useState(true)
  const [receipt, setReceipt] = useState<string>()
  const asList = view === 'list'
  const Calendar = asList ? AgendaList : Timeline
  const [slot, pick] = useState<Slot>()
  const [seed, configure] = useState<EventSpec>(example)
  const [proposal, setProposal] = useState<Proposal>()
  const [choice, choose] = useState(0)
  const [chain, setChain] = useState<{ events: EventSpec[]; steps: Proposal[]; at: number }>()
  const [busy, working] = useState(false)
  const [query, search] = useState('')
  const [message, notify] = useState('')
  const [error, setError] = useState<ScheduleError>()
  const [sims, save] = useState<Proposal[]>([])
  const { agenda, revision, pending, history } = state
  const { slots } = agenda
  const activeCatalog = {
    ...catalog,
    blocks: agenda.blocks,
    imaging: {
      ...catalog.imaging,
      amendment: undefined,
      version: agenda.version,
      visits: catalog.imaging.visits.map((v) => ({ ...v, window: agenda.windows[v.id] })),
    },
  }
  const preview = useQuery({
    queryKey: ['sample', revision],
    enabled: page === 'today' && !history.length && !pending.length,
    staleTime: Infinity,
    queryFn: () => api<Proposal>('simulate', { ...example, revision }),
  })
  const sample = !history.length && !pending.length ? preview.data : undefined
  // Mirrors the solver's date ranges so dragging shows where an appointment may land.
  function windowOf(s: Slot): [number, number] | null {
    if (!s.study.startsWith('NEURO')) {
      const w = agenda.windows[s.visit]
      return w ? [w[0] + 1, w[1] + 1] : null
    }
    const basal = agenda.slots.find(
      (x) => x.study === s.study && x.pid === s.pid && x.visit === 'B' && x.activity === 'A09',
    )
    const visit = catalog.visits.find((v) => v.visit_id === s.visit)
    if (!basal || !visit) return null
    const d0 = Math.floor(basal.start / 1440)
    if (s.visit === 'B' && s.activity === 'A09') return [d0, d0]
    return [Math.max(1, d0 + Number(visit.dia_min)), d0 + Number(visit.dia_max)]
  }
  function navigate(next: Page) {
    if (next === 'alerts') setSeen(replies.length)
    if (next === 'visits' && location.hash !== '#visites') location.hash = 'visites'
    if (next !== 'visits' && location.hash === '#visites') location.hash = 'app'
    setChain(undefined)
    setPage(next)
    setProposal(undefined)
    setReceipt(undefined)
    if (view === 'impact') setView('timeline')
    open(null)
    setError(undefined)
  }
  function openVisit(selection: Selection) {
    visits.select(selection)
    navigate('visits')
  }
  useEffect(() => {
    function syncView() {
      if (location.hash === '#visites' && page !== 'visits') navigate('visits')
      else if (location.hash !== '#visites' && page === 'visits') navigate('calendar')
    }
    window.addEventListener('hashchange', syncView)
    return () => window.removeEventListener('hashchange', syncView)
  }, [page])
  function calendar(d: number) {
    setDay(d)
    navigate('calendar')
  }
  function showModal(m: Modal) {
    setError(undefined)
    open(m)
  }
  function select(s: Slot) {
    pick(s)
    showModal('slot')
  }
  function incident(event: EventSpec = example, simulation = false) {
    configure(event)
    showModal(simulation ? 'simulate' : event.kind === 'amend' ? 'amend' : 'incident')
  }
  function review(p: Proposal) {
    // The pitch counts trips first: open the option that adds the fewest days to families.
    const extra = (o: Proposal['options'][number]) =>
      Object.values(o.days).reduce((a, d) => a + Math.max(0, d), 0)
    const index =
      p.selected ?? p.options.reduce((best, o, i) => (extra(o) < extra(p.options[best]) ? i : best), 0)
    const first =
      p.options[index]?.changes.find((c) => p.affected.includes(c.before.id))?.before ??
      p.options[index]?.changes[0]?.before
    calendar(first ? Math.floor(first.start / 1440) : p.request?.day || 1)
    setView(p.options[index]?.changes.length ? 'impact' : 'timeline')
    setReviewCollapsed(true)
    choose(index)
    setProposal(p)
  }
  async function action(fn: () => Promise<void>) {
    if (busy) return
    working(true)
    setError(undefined)
    try {
      await fn()
    } catch (err) {
      setError(err as ScheduleError)
      await client.invalidateQueries({ queryKey: ['state'] })
    } finally {
      working(false)
    }
  }
  function calculate(event: EventSpec, simulation = false, selection?: string) {
    action(async () => {
      const p = await api<Proposal>(
        simulation
          ? 'simulate'
          : selection
            ? 'proposals?selection=' + encodeURIComponent(selection)
            : 'proposals',
        { ...event, revision },
      )
      if (simulation) save((prev) => [{ ...p, revision }, ...prev])
      else await client.invalidateQueries({ queryKey: ['state'] })
      review(p)
    })
  }
  function runChain(events: EventSpec[], choices: number[], at = 0) {
    action(async () => {
      const steps = await api<Proposal[]>('sequence', {
        revision,
        events: events.map((e) => ({ ...e, revision })),
        choices,
      })
      const k = Math.min(at, steps.length - 1)
      review(steps[k])
      setChain({ events, steps, at: k })
    })
  }
  function applyChain() {
    if (!chain) return
    const { events, steps } = chain
    action(async () => {
      const next = await api<Snapshot & { applied: number }>('sequence/apply', {
        revision,
        events: events.map((e) => ({ ...e, revision })),
        choices: steps.map((s) => s.selected ?? 0),
      })
      client.setQueryData(['state'], next)
      closeReview()
      navigate('history')
      notify(`${next.applied} incidències aplicades · Missatges enviats a les famílies`)
    })
  }
  function showStep(k: number) {
    if (!chain) return
    review(chain.steps[k])
    setChain({ ...chain, at: k })
  }
  function pickOption(i: number) {
    choose(i)
    if (!chain || chain.at === chain.steps.length - 1) return
    const choices = chain.steps.map((s) => s.selected ?? 0)
    if (choices[chain.at] === i) return
    choices[chain.at] = i
    runChain(chain.events, choices, chain.at)
  }
  function decide(n: number | null, reason: string) {
    action(async () => {
      const next = await api<Snapshot>('proposals/' + proposal?.id + '/decision', { choice: n, reason })
      client.setQueryData(['state'], next)
      setProposal(undefined)
      if (view === 'impact') setView('timeline')
      if (n !== null && next.history[0].proposal.options[n].changes.length) {
        setPage('history')
        setReceipt(next.history[0].id)
      }
      notify(n === null ? 'Proposta rebutjada' : 'Agenda actualitzada · Canvis registrats')
    })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        search('')
        showModal('search')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => notify(''), 3400)
      return () => clearTimeout(t)
    }
  }, [message])
  const results = slots
    .filter((s) =>
      [s.study, s.pid, task(s), s.visit, ...s.resources, stamp(s.start)]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) => a.start - b.start)
    .slice(0, 40)
  const option = proposal?.options[choice]
  const compact = proposal ? reviewCollapsed : collapsed
  function focusDay(d: number) {
    setDay(d)
    setView('timeline')
  }
  function closeReview() {
    setChain(undefined)
    setProposal(undefined)
    if (view === 'impact') setView('timeline')
  }
  const block = (resource: string, d: number) => incident({ kind: 'block', day: d, resource, length: 1 })
  const err = error && (
    <div className="error" role="alert">
      {error.deficits?.length ? <Shortfall findings={error.deficits} /> : error.message}
      <button aria-label="Tanca l’avís" className="icon" onClick={() => setError(undefined)}>
        <X />
      </button>
    </div>
  )
  return (
    <div className={'shell ' + (compact ? 'compact' : '')}>
      <aside className="sidebar">
        <div className="brand">
          <Logo />
          <span>Kairos</span>
        </div>
        <button
          className="find"
          aria-label="Cerca"
          onClick={() => {
            search('')
            showModal('search')
          }}
        >
          <Search />
          <span>Cerca</span>
          <kbd>⌘ K</kbd>
        </button>
        <nav>
          {primary.map((k) => {
            const [title, Icon] = pages[k]
            return (
              <button
                key={k}
                aria-label={title}
                title={title}
                className={page === k ? 'active' : ''}
                onClick={() => navigate(k)}
              >
                <Icon />
                <span>{title}</span>
                {k === 'visits' && visits.unfinished > 0 && <b>{visits.unfinished}</b>}
                {k === 'alerts' && replies.length > seen && page !== 'alerts' && (
                  <b>{replies.length - seen}</b>
                )}
              </button>
            )
          })}
        </nav>
        <div className="unit">
          <div className="unitmark">
            <Activity />
          </div>
          <span>
            <b>Sant Pau</b>
            <small>Unitat de Memòria</small>
          </span>
        </div>
      </aside>
      <main className="workspace">
        <header className="top">
          <button
            className="icon"
            aria-label="Alterna la barra lateral"
            onClick={() => (proposal ? setReviewCollapsed(!compact) : collapse(!compact))}
          >
            <PanelLeft />
          </button>
          <span className="crumb">
            Unitat de Memòria <ChevronRight />
          </span>
          <b>{pages[page][0]}</b>
          <span className="spacer" />
          {page === 'calendar' ? (
            <div className="seg display-modes" aria-label="Vista de l’agenda">
              {!!option?.changes.length && (
                <button
                  className={view === 'impact' ? 'on' : ''}
                  aria-pressed={view === 'impact'}
                  onClick={() => setView('impact')}
                >
                  Impacte
                </button>
              )}
              <button
                className={view === 'timeline' ? 'on' : ''}
                aria-pressed={view === 'timeline'}
                onClick={() => setView('timeline')}
              >
                Cronologia
              </button>
              <button
                className={asList ? 'on' : ''}
                aria-pressed={asList}
                onClick={() => setView('list')}
              >
                Llista
              </button>
            </div>
          ) : (
            <span className="demo">Demo · Dades sintètiques</span>
          )}
          {!!pending.length && !proposal && (
            <button className="btn" onClick={() => review(pending[0])}>
              {pending.length} {pending.length === 1 ? 'proposta pendent' : 'propostes pendents'}
            </button>
          )}
          <a
            className="icon"
            href="#sms"
            target="_blank"
            rel="noopener"
            title="Missatges a les famílies"
            aria-label="Missatges a les famílies"
          >
            <MessageCircle />
          </a>
          <a className="icon" href="#demo" title="Mode presentació" aria-label="Mode presentació">
            <Projector />
          </a>
          <button
            className="icon"
            title="Reinicia la demo"
            aria-label="Reinicia la demo"
            onClick={() => showModal('reset')}
          >
            <RotateCcw />
          </button>
          <button className="btn primary" onClick={() => incident()}>
            <Plus /> Nova incidència
          </button>
        </header>
        {!modal && err}
        <div className="workbody">
          <div className="surface">
            {page === 'visits' && (
              <Visits session={visits} slots={slots} catalog={activeCatalog} onCalendar={calendar} />
            )}
            {page === 'today' && (
              <Today
                state={state}
                calendar={calendar}
                review={review}
                select={select}
                create={() => incident()}
                sim={sample}
              />
            )}
            {chain && page === 'calendar' && (
              <div className="chain-tabs" role="tablist" aria-label="Seqüència d’incidències">
                {chain.steps.map((s, k) => {
                  const o = s.options[s.selected ?? 0]
                  const extra = o ? Object.values(o.days).reduce((a, d) => a + Math.max(0, d), 0) : 0
                  return (
                    <button
                      key={k}
                      role="tab"
                      aria-selected={k === chain.at}
                      className={k === chain.at ? 'on' : ''}
                      onClick={() => showStep(k)}
                    >
                      <b>{k + 1}</b> {s.title.replace('Bloqueig · ', '')}
                      <small>
                        {o
                          ? `${o.changes.length} canvis · +${extra} ${extra === 1 ? 'dia' : 'dies'}`
                          : 'sense alternativa'}
                      </small>
                    </button>
                  )
                })}
                {chain.steps.length < chain.events.length && (
                  <span className="chain-stop">
                    La seqüència s’atura: cap alternativa per a la incidència {chain.steps.length}.
                  </span>
                )}
              </div>
            )}
            {page === 'calendar' && view === 'impact' && proposal && option && (
              <Impact proposal={proposal} index={choice} onDay={focusDay} />
            )}
            {page === 'calendar' && view !== 'impact' && (
              <Calendar
                slots={slots}
                proposed={option?.agenda.slots ?? null}
                day={day}
                onDay={(d) => setDay(Math.max(1, Math.min(240, d)))}
                onSelect={select}
                onMove={(s, t) => incident({ kind: 'move', slot: s.id, start: t })}
                onBlock={block}
                windowOf={windowOf}
                family={familyStatus(history, replies)}
              />
            )}
            {(page === 'participants' || page === 'studies' || page === 'resources') && (
              <>
                <Directory
                  onVisit={openVisit}
                  onAmend={() => incident({ kind: 'amend', visit: 'P', window: agenda.windows.P })}
                  view={page}
                  slots={slots}
                  catalog={activeCatalog}
                  onSelect={select}
                  onBlock={block}
                  onCalendar={calendar}
                />
              </>
            )}
            {(page === 'capacity' || page === 'planner') && (
              <Metrics catalog={catalog} capacity={page === 'capacity'} />
            )}
            {page === 'inbox' && (
              <section className="page">
                <div className="eyebrow">Coordinació</div>
                <h1>Pendents de validació</h1>
                {!pending.length && (
                  <p>No hi ha propostes pendents. Registra una incidència per calcular alternatives.</p>
                )}
                {pending.map((p) => (
                  <button className="item" key={p.id} onClick={() => review(p)}>
                    <Inbox />
                    <span>
                      <b>{p.title}</b>
                      <small>
                        {p.affected.length} cites afectades · {p.options.length} opcions
                      </small>
                    </span>
                    <ArrowRight />
                  </button>
                ))}
                <h3>Indisponibilitats aprovades</h3>
                {agenda.blocks.length === 0 && <p>Cap bloqueig actiu.</p>}
                {agenda.blocks.map((b, i) => (
                  <div className="item" key={i}>
                    {b.person || b.resource} · {stamp(b.day * 1440).slice(0, 5)} · {b.length} d
                  </div>
                ))}
              </section>
            )}
            {page === 'simulations' && (
              <section className="page">
                <div className="eyebrow">Entorn de prova</div>
                <h1>Què passaria si…?</h1>
                <p>Compara opcions sense modificar l’agenda. Les simulacions duren aquesta sessió.</p>
                <button className="btn primary" onClick={() => incident(example, true)}>
                  <Plus /> Nova simulació
                </button>
                <h3>Escenaris</h3>
                {[...sims, ...(sample ? [sample] : [])].map((p, i) => (
                  <button
                    className="item"
                    key={i}
                    onClick={() =>
                      p.revision !== undefined && p.revision !== revision
                        ? calculate(p.request, true)
                        : review(p)
                    }
                  >
                    <FlaskConical />
                    <span>
                      <b>{p.title}</b>
                      <small>
                        {p.revision !== undefined && p.revision !== revision
                          ? 'Torna a simular en la versió vigent'
                          : p.options.length
                            ? 'Canvis de cita · ' + p.options[0].changes.length
                            : 'Sense alternativa'}
                      </small>
                    </span>
                    <ArrowUpRight />
                  </button>
                ))}
              </section>
            )}
            {page === 'alerts' && (
              <section className="page alerts">
                <div className="eyebrow">Missatges · Famílies</div>
                <h1>Avisos</h1>
                <p>Respostes de les famílies als canvis aprovats. Noms ficticis · Dades sintètiques.</p>
                {!replies.length && <p>Encara no ha respost cap família.</p>}
                {[...replies]
                  .sort((a, b) => b.at.localeCompare(a.at))
                  .map((r) => {
                    const [study, pid] = r.person.split(':')
                    const decision = history.find((h) => h.id === r.decision)
                    // Keep the family's original request, but only offer to move a visit
                    // that is still scheduled for the day they cannot attend.
                    const rescheduled =
                      !r.decision && r.slot && r.day !== undefined
                        ? slots.find((s) => s.id === r.slot && Math.floor(s.start / 1440) !== r.day)
                        : undefined
                    const proposal =
                      r.answer === 'decline' && !rescheduled
                        ? pending.find((x) => x.affected.some((id) => id.startsWith(r.person + ':')))
                        : undefined
                    return (
                      <article
                        key={r.decision + r.person}
                        className={'alert is-' + (rescheduled ? 'rescheduled' : r.answer)}
                      >
                        <i>{rescheduled ? '↻' : r.answer === 'confirm' ? '✓' : '✕'}</i>
                        <div>
                          <b>
                            {nameOf({ study, pid })} <small>{pid}</small>{' '}
                            {rescheduled
                              ? '· Cita reprogramada · ' + stamp(rescheduled.start)
                              : r.answer === 'confirm'
                                ? 'confirma el canvi'
                                : 'no hi pot anar'}
                          </b>
                          {r.text && <q>{r.text}</q>}
                          <small>
                            {decision?.title ?? (r.text ? 'Missatge de la família' : 'Decisió anterior')}{' '}
                            ·{' '}
                            {new Date(r.at).toLocaleTimeString('ca-ES', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </small>
                        </div>
                        {proposal ? (
                          <button className="btn primary" onClick={() => review(proposal)}>
                            Revisa l’alternativa
                          </button>
                        ) : (
                          !r.decision &&
                          !rescheduled &&
                          r.slot && (
                            <button
                              className="btn primary"
                              onClick={() =>
                                incident({ kind: 'absence', slot: r.slot, day: r.day, length: 1 })
                              }
                            >
                              Busca una alternativa
                            </button>
                          )
                        )}
                      </article>
                    )
                  })}
              </section>
            )}
            {page === 'history' && (
              <section className="page">
                <div className="eyebrow">Traçabilitat · Coordinació</div>
                <h1>Historial de decisions</h1>
                <VisitHistory session={visits} catalog={activeCatalog} open={openVisit} />
                {!history.length && !Object.values(visits.book).some((v) => v.approval) && (
                  <p>Les decisions de la unitat apareixeran aquí.</p>
                )}
                {history.map((h) => (
                  <details className="record" key={h.id} open={receipt === h.id || undefined}>
                    <summary>
                      <span className="tag">{h.choice === null ? 'Rebutjada' : 'Aprovada'}</span>{' '}
                      {h.title} <small>{new Date(h.at).toLocaleString('ca-ES')}</small>
                    </summary>
                    <p>
                      {h.reason} · Versió {h.revision}
                    </p>
                    {h.choice !== null && (
                      <Calls proposal={h.proposal} index={h.choice} current={h.revision === revision} />
                    )}
                    <Changes proposal={h.proposal} index={h.choice ?? h.proposal.selected ?? 0} />
                  </details>
                ))}
              </section>
            )}
            {page === 'settings' && (
              <section className="page">
                <div className="eyebrow">Laboratori local · v{revision}</div>
                <h1>Dades de la unitat</h1>
                <p>
                  Agenda sintètica de 2027 · {slots.length} activitats. Només s’admet la plantilla CSV
                  amb totes les cites i les versions vigents.
                </p>
                <a href="/api/calendar.csv" className="item">
                  <Download />
                  <span>Descarrega l’agenda CSV</span>
                  <ArrowUpRight />
                </a>
                <label className="item">
                  <Upload />
                  <span>Importa i valida una agenda</span>
                  <input
                    type="file"
                    className="file-control"
                    accept=".csv"
                    onChange={async (e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f)
                        action(async () => {
                          const p = await api<Proposal>('import', { revision, csv: await f.text() })
                          await client.invalidateQueries({ queryKey: ['state'] })
                          review(p)
                        })
                    }}
                  />
                </label>
                <button className="item" onClick={() => showModal('reset')}>
                  <RotateCcw /> Reinicia la demo
                </button>
                <a className="item" href="#presentacio">
                  <ArrowUpRight /> Presentació de Kairos
                </a>
              </section>
            )}
          </div>
          {proposal && (
            <Review
              key={proposal.id ?? proposal.title}
              p={proposal}
              index={choice}
              setIndex={pickOption}
              chained={!!chain}
              applyChain={chain && applyChain}
              focus={focusDay}
              impactView={view === 'impact'}
              decide={decide}
              convert={() => calculate(proposal.request, false, option?.fingerprint)}
              close={closeReview}
              others={Math.max(0, pending.length - 1)}
            />
          )}
        </div>
      </main>
      <Dialog.Root
        open={!!modal}
        onOpenChange={(v) => {
          if (!v && !busy) {
            open(null)
            setError(undefined)
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="dialog" aria-describedby={undefined}>
            <div className="row">
              <Dialog.Title>
                {modal &&
                  {
                    search: 'Cerca a la unitat',
                    incident: seed.kind === 'move' ? 'Mou la cita' : 'Nova incidència',
                    simulate: 'Nova simulació',
                    slot: 'Detall de la cita',
                    reset: 'Reinicia la demo',
                    amend: 'Esmena de protocol',
                  }[modal]}
              </Dialog.Title>
              <Dialog.Close className="icon" aria-label="Tanca">
                <X />
              </Dialog.Close>
            </div>
            {err}
            {modal === 'search' && (
              <>
                <input
                  aria-label="Cerca cites"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  placeholder="Participant, prova, recurs o data…"
                />
                {!results.length && <p>Cap resultat</p>}
                {results.map((s) => (
                  <button className="item" key={s.id} onClick={() => select(s)}>
                    <span>
                      {who(s)} · {task(s)}
                    </span>
                    <small>{stamp(s.start)}</small>
                  </button>
                ))}
              </>
            )}
            {modal === 'slot' && slot && (
              <>
                <p>
                  {who(slot)} · {slot.visit} · {slot.confirmed ? 'Confirmada' : 'Planificada'}
                </p>
                <h2>{task(slot)}</h2>
                <p>
                  {stamp(slot.start)} – {clock(slot.start + slot.duration)} · {slot.duration} min
                </p>
                <p>
                  {slot.resources.join(' / ')} · Reserva fins a les{' '}
                  {clock(slot.start + slot.duration + 10)}
                </p>
                <div className="actions">
                  {slot.study === STUDY && (
                    <button className="btn" onClick={() => openVisit(slot)}>
                      <ClipboardCheck /> Obre visita
                    </button>
                  )}
                  <button className="btn" onClick={() => calendar(Math.floor(slot.start / 1440))}>
                    Ves al calendari
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      incident({
                        kind: 'absence',
                        slot: slot.id,
                        day: Math.floor(slot.start / 1440),
                        length: 1,
                      })
                    }
                  >
                    Absència
                  </button>
                  {!slot.confirmed && (
                    <button
                      className="btn primary"
                      onClick={() => incident({ kind: 'move', slot: slot.id, start: slot.start })}
                    >
                      Mou la cita
                    </button>
                  )}
                </div>
              </>
            )}
            {error?.deficits?.length ? (
              <button className="btn" onClick={() => setError(undefined)}>
                Revisa la incidència
              </button>
            ) : null}
            {(modal === 'incident' || modal === 'simulate' || modal === 'amend') && (
              <div hidden={!!error?.deficits?.length}>
                <Incident
                  state={state}
                  catalog={catalog}
                  seed={seed}
                  simulation={modal === 'simulate'}
                  run={(e) => calculate(e, modal === 'simulate')}
                  chain={modal === 'incident' ? (events) => runChain(events, []) : undefined}
                />
              </div>
            )}
            {modal === 'reset' && (
              <>
                <p>
                  Es restauraran les 503 cites inicials i s’esborraran les decisions, els bloquejos, les
                  propostes i els registres de visita d’aquesta pestanya.
                </p>
                <button
                  className="btn primary"
                  onClick={() =>
                    action(async () => {
                      const data = await api<Snapshot>('reset', {})
                      client.setQueryData(['state'], data)
                      save([])
                      visits.reset()
                      navigate('calendar')
                      notify('Demo reiniciada')
                    })
                  }
                >
                  Restaura l’agenda inicial
                </button>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {busy && (
        <div className="busy">
          <span>
            <LoaderCircle /> Processant l’agenda…
          </span>
        </div>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
)

if ('serviceWorker' in navigator && location.protocol === 'https:')
  navigator.serviceWorker.register('/sw.js').catch(() => undefined)
