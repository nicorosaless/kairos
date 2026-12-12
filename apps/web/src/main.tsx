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
  ChevronRight,
  Download,
  FileText,
  FlaskConical,
  History,
  Inbox,
  Layers3,
  LoaderCircle,
  PanelLeft,
  Plus,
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
  type Catalog,
  type EventSpec,
  type Proposal,
  type Slot,
  type Snapshot,
} from './types'
import { AgendaList } from './AgendaList'
import { Calendar as Timeline } from './Calendar'
import { Directory } from './Directory'
import { Changes, Incident, Metrics, Review, Today } from './Panels'
import { Landing } from './Landing'

const pages = {
  today: ['Avui', Sun],
  inbox: ['Safata', Inbox],
  calendar: ['Calendari', CalendarDays],
  participants: ['Participants', Users],
  studies: ['Assajos', Layers3],
  resources: ['Recursos', Stethoscope],
  planner: ['Planificador', SlidersHorizontal],
  simulations: ['Simulacions', FlaskConical],
  capacity: ['Capacitat', ChartNoAxesColumn],
  history: ['Historial', History],
  settings: ['Dades i ajustos', Settings2],
} as const
type Page = keyof typeof pages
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
  const [landing, setLanding] = useState(location.hash === '#presentacio')
  useEffect(() => {
    const change = () => {
      setLanding(location.hash === '#presentacio')
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  const stateQuery = useQuery({ queryKey: ['state'], queryFn: () => api<Snapshot>('state') })
  const catalogQuery = useQuery({
    queryKey: ['catalog'],
    queryFn: () => api<Catalog>('catalog'),
    staleTime: Infinity,
  })
  if (stateQuery.isError || catalogQuery.isError)
    return (
      <div className="loading">
        No s’ha pogut obrir l’agenda.{' '}
        <button className="btn" onClick={() => location.reload()}>
          Reintenta
        </button>
      </div>
    )
  if (!stateQuery.data || !catalogQuery.data)
    return (
      <div className="loading">
        <Logo /> Carregant la unitat…
      </div>
    )
  if (landing)
    return <Landing logo={<Logo />} slots={stateQuery.data.agenda.slots} catalog={catalogQuery.data} />
  return <Workspace state={stateQuery.data} catalog={catalogQuery.data} />
}
function Workspace({ state, catalog }: { state: Snapshot; catalog: Catalog }) {
  const [page, setPage] = useState<Page>('today')
  const [modal, open] = useState<Modal>(null)
  const [collapsed, collapse] = useState(false)
  const [day, setDay] = useState(1)
  const [asList, setList] = useState(false)
  const Calendar = asList ? AgendaList : Timeline
  const [slot, pick] = useState<Slot>()
  const [seed, configure] = useState<EventSpec>(example)
  const [proposal, setProposal] = useState<Proposal>()
  const [choice, choose] = useState(0)
  const [busy, working] = useState(false)
  const [query, search] = useState('')
  const [message, notify] = useState('')
  const [error, setError] = useState('')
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
    enabled: !history.length && !pending.length,
    staleTime: Infinity,
    queryFn: () => api<Proposal>('simulate', { ...example, revision }),
  })
  const sample = !history.length && !pending.length ? preview.data : undefined
  function navigate(next: Page) {
    setPage(next)
    setProposal(undefined)
    open(null)
    setError('')
  }
  function calendar(d: number) {
    setDay(d)
    navigate('calendar')
  }
  function showModal(m: Modal) {
    setError('')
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
    const first =
      p.options[0]?.changes.find((c) => p.affected.includes(c.before.id))?.before ??
      p.options[0]?.changes[0]?.before
    setList(false)
    calendar(first ? Math.floor(first.start / 1440) : p.request?.day || 1)
    choose(0)
    setProposal(p)
  }
  async function action(fn: () => Promise<void>) {
    if (busy) return
    working(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError((err as Error).message)
      await client.invalidateQueries({ queryKey: ['state'] })
    } finally {
      working(false)
    }
  }
  function calculate(event: EventSpec, simulation = false) {
    action(async () => {
      const p = await api<Proposal>(simulation ? 'simulate' : 'proposals', { ...event, revision })
      if (simulation) save((prev) => [{ ...p, revision }, ...prev])
      else await client.invalidateQueries({ queryKey: ['state'] })
      review(p)
    })
  }
  function decide(n: number | null, reason: string) {
    action(async () => {
      const next = await api<Snapshot>('proposals/' + proposal?.id + '/decision', { choice: n, reason })
      client.setQueryData(['state'], next)
      setProposal(undefined)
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
  const block = (resource: string, d: number) => incident({ kind: 'block', day: d, resource, length: 1 })
  const err = error && (
    <div className="error" role="alert">
      {error}
      <button aria-label="Tanca l’avís" className="icon" onClick={() => setError('')}>
        <X />
      </button>
    </div>
  )
  return (
    <div className={'shell ' + (collapsed ? 'compact' : '')}>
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
          {(Object.keys(pages) as Page[]).map((k) => {
            const [title, Icon] = pages[k],
              section = (
                { calendar: 'Espai de treball', planner: 'Planificació', history: 'Gestió' } as Partial<
                  Record<Page, string>
                >
              )[k]
            return (
              <div key={k}>
                {section && <div className="section">{section}</div>}
                <button
                  aria-label={title}
                  title={title}
                  className={page === k ? 'active' : ''}
                  onClick={() => navigate(k)}
                >
                  <Icon />
                  <span>{title}</span>
                  {k === 'inbox' && !!pending.length && <b>{pending.length}</b>}
                </button>
              </div>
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
            onClick={() => collapse(!collapsed)}
          >
            <PanelLeft />
          </button>
          <span className="crumb">
            Unitat de Memòria <ChevronRight />
          </span>
          <b>{pages[page][0]}</b>
          <span className="spacer" />
          {page === 'calendar' ? (
            <button className="btn" onClick={() => setList(!asList)}>
              {asList ? 'Cronologia' : 'Llista'}
            </button>
          ) : (
            <span className="demo">Demo · Dades sintètiques</span>
          )}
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
            {page === 'calendar' && (
              <Calendar
                slots={slots}
                proposed={option?.agenda.slots ?? null}
                day={day}
                onDay={(d) => setDay(Math.max(1, Math.min(240, d)))}
                onSelect={select}
                onMove={(s, t) => incident({ kind: 'move', slot: s.id, start: t })}
                onBlock={block}
              />
            )}
            {(page === 'participants' || page === 'studies' || page === 'resources') && (
              <>
                {page === 'studies' && (
                  <div className="subbar">
                    <small>IMAGEN-PILOTO · v{agenda.version}</small>
                    <button
                      className="btn"
                      onClick={() => incident({ kind: 'amend', visit: 'P', window: agenda.windows.P })}
                    >
                      <FileText /> Edita les finestres
                    </button>
                  </div>
                )}
                <Directory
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
            {page === 'history' && (
              <section className="page">
                <div className="eyebrow">Traçabilitat · Coordinació</div>
                <h1>Historial de decisions</h1>
                {!history.length && <p>Les decisions de la unitat apareixeran aquí.</p>}
                {history.map((h) => (
                  <details className="record" key={h.id}>
                    <summary>
                      <span className="tag">{h.choice === null ? 'Rebutjada' : 'Aprovada'}</span>{' '}
                      {h.title} <small>{new Date(h.at).toLocaleString('ca-ES')}</small>
                    </summary>
                    <p>
                      {h.reason} · Versió {h.revision}
                    </p>
                    <Changes proposal={h.proposal} index={h.choice ?? 0} />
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
              setIndex={choose}
              focus={setDay}
              decide={decide}
              convert={() => calculate(proposal.request)}
              close={() => setProposal(undefined)}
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
            setError('')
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
            {(modal === 'incident' || modal === 'simulate' || modal === 'amend') && (
              <Incident
                state={state}
                catalog={catalog}
                seed={seed}
                simulation={modal === 'simulate'}
                run={(e) => calculate(e, modal === 'simulate')}
              />
            )}
            {modal === 'reset' && (
              <>
                <p>
                  Es restauraran les 503 cites inicials i s’esborraran les decisions, els bloquejos i les
                  propostes de la demo.
                </p>
                <button
                  className="btn primary"
                  onClick={() =>
                    action(async () => {
                      const data = await api<Snapshot>('reset', {})
                      client.setQueryData(['state'], data)
                      save([])
                      navigate('today')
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
