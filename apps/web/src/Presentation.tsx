import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Maximize, Minimize, RotateCcw, X } from 'lucide-react'
import { api, clock, stamp, task, who, type Catalog, type Proposal, type Slot } from './types'
import { Impact } from './Impact'
import { Review, Shortfall } from './Panels'
import { Calls } from './Calls'
import { Metrics } from './Metrics'
import './presentation.css'

const steps = ['El repte', 'Avaria del PET', 'El model', 'Planificació', 'Capacitat', 'Pilot']
const last = steps.length - 1
type Scenario = Proposal & { originals: Slot[] }

function Schedule({ slots }: { slots: Slot[] }) {
  return (
    <div className="show-schedule">
      {[...slots]
        .sort((a, b) => a.start - b.start)
        .map((s) => (
          <div key={s.id}>
            <time>
              {clock(s.start)}–{clock(s.start + s.duration)}
            </time>
            <b>
              {task(s)}
              <small>{who(s)}</small>
            </b>
            <span>{s.resources.join(' · ')}</span>
          </div>
        ))}
    </div>
  )
}

function Details({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} className="show-dialog" onClose={close}>
      <div className="row">
        <h2>{title}</h2>
        <button className="icon" aria-label="Tanca el detall" onClick={() => ref.current?.close()}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}

function Model() {
  return (
    <section className="show-model">
      <header>
        <div className="show-kicker">Com decideix Kairos</div>
        <h1>Un model, no regles a mà.</h1>
      </header>
      <div className="mdl-grid">
        <article>
          <h2>
            <i>1</i> Què pot canviar
          </h2>
          <p>
            Per a cada cita que es pot moure, el motor tria <b>dia, hora i parella de recursos</b> (sala
            i equip).
          </p>
          <p>
            El D0 i les cites confirmades queden fixos. Primer obre les cites afectades, després la resta
            de la visita i les que competeixen pel mateix equip. Màxim 5 s.
          </p>
        </article>
        <article>
          <h2>
            <i>2</i> Regles que no es trenquen
          </h2>
          <ul>
            <li>Finestres del protocol</li>
            <li>Ordre de proves i informes previs</li>
            <li>Sense solapaments, amb 10 min de preparació</li>
            <li>Trasllats, descansos i màxim diari</li>
            <li>Disponibilitat de cada persona</li>
          </ul>
        </article>
        <article className="mdl-formula">
          <h2>
            <i>3</i> Què minimitza
          </h2>
          <div className="mdl-eq">
            <span>Menys canvis</span>
            <code>
              min M·(W·<var>C</var> + <var>D</var>) + Σ|Δ<var>t</var>|
            </code>
            <span>Sense dies extra</span>
            <code>
              min M·(W·<var>D</var> + <var>C</var>) + Σ|Δ<var>t</var>|
            </code>
          </div>
          <p>
            <var>C</var> cites modificades · <var>D</var> dies extra per persona · Δ<var>t</var> minuts
            desplaçats. W i M fan que cada prioritat pesi més que tota la següent: és un ordre estricte.
          </p>
        </article>
      </div>
      <div className="mdl-proof">
        <div>
          <b>Auditor independent</b>
          <span>
            Un altre programa, sense el solver, recomprova l’agenda sencera. Si falla, no es mostra.
          </span>
        </div>
        <div>
          <b>140 és el mínim</b>
          <span>
            Cota inferior: 97 dies dels seguiments (⌈minuts actius ÷ màxim diari⌉) + 43 de selecció i
            basal. Hi ha una agenda vàlida de 140.
          </span>
        </div>
        <div>
          <b>Impossible, demostrat</b>
          <span>Si la càrrega obligatòria supera el temps útil d’equip i sala, no hi ha agenda.</span>
        </div>
      </div>
      <footer>Optimitzador CP-SAT (Google OR-Tools) · Python · React</footer>
    </section>
  )
}

function Outage() {
  const query = useQuery({
    queryKey: ['presentation', 'extended'],
    queryFn: () => api<Scenario>('presentation?extended=true', {}),
    staleTime: Infinity,
  })
  if (query.isError)
    return (
      <button className="btn" onClick={() => query.refetch()}>
        Torna a calcular el dèficit
      </button>
    )
  if (!query.data) return <p role="status">Comprovant la capacitat conjunta…</p>
  return query.data.deficits?.length ? (
    <Shortfall findings={query.data.deficits} />
  ) : (
    <p>{query.data.issue ?? 'No s’ha demostrat cap dèficit.'}</p>
  )
}

function Repair({
  proposal,
  index,
  choose,
}: {
  proposal: Scenario
  index: number
  choose: (i: number) => void
}) {
  const [detail, open] = useState<number | 'calls'>()
  const option = proposal.options[index]
  return (
    <>
      <Impact proposal={proposal} index={index} onDay={open} />
      <Review
        p={proposal}
        index={index}
        setIndex={choose}
        focus={open}
        impactView
        previewCalls={() => open('calls')}
      />
      {detail !== undefined && (
        <Details
          title={
            detail === 'calls'
              ? 'Missatges a les famílies'
              : 'Agenda proposada · ' + stamp(detail * 1440).slice(0, 5)
          }
          close={() => open(undefined)}
        >
          {detail === 'calls' ? (
            <Calls proposal={proposal} index={index} current preview />
          ) : (
            <Schedule slots={option.agenda.slots.filter((s) => Math.floor(s.start / 1440) === detail)} />
          )}
        </Details>
      )}
    </>
  )
}

export function Presentation({ logo, catalog }: { logo: ReactNode; catalog: Catalog }) {
  const [step, go] = useState(0)
  const [index, choose] = useState(0)
  const [extended, showExtended] = useState(false)
  const [full, setFull] = useState(false)
  const [denied, setDenied] = useState(false)
  const root = useRef<HTMLElement>(null)
  const query = useQuery({
    queryKey: ['presentation', 'pet'],
    queryFn: () => api<Scenario>('presentation', {}),
    staleTime: Infinity,
    gcTime: 0,
  })
  const scenario = query.data
  function restart() {
    choose(0)
    go(0)
    void query.refetch()
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.defaultPrevented ||
        document.querySelector('dialog[open]')
      )
        return
      if (e.key === 'Escape') {
        if (!document.fullscreenElement) location.hash = 'app'
        return
      }
      if (e.target instanceof HTMLElement && e.target.matches('input,textarea,select,[contenteditable]'))
        return
      const targets: Record<string, number> = {
        Home: 0,
        End: last,
        PageDown: step + 1,
        ArrowRight: step + 1,
        PageUp: step - 1,
        ArrowLeft: step - 1,
      }
      if (Object.hasOwn(targets, e.key)) {
        e.preventDefault()
        if (!e.repeat) go(Math.max(0, Math.min(last, targets[e.key])))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [step])
  useEffect(() => {
    const update = () => setFull(document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  async function toggleFull() {
    try {
      if (full) await document.exitFullscreen()
      else await root.current?.requestFullscreen()
      setDenied(false)
    } catch {
      setDenied(true)
    }
  }
  const problem = query.isError || (scenario && !scenario.options.length)
  const retry = (
    <div role="alert">
      <p>{scenario?.issue ?? 'No s’ha pogut calcular l’alternativa.'}</p>
      <button
        className="btn"
        onClick={() => {
          choose(0)
          void query.refetch()
        }}
      >
        Torna-ho a provar
      </button>
    </div>
  )
  return (
    <main className="show" ref={root}>
      <header className="show-header">
        <div className="brand">{logo} Kairos</div>
        <nav aria-label="Passos de la presentació">
          {steps.map((s, i) => (
            <button key={s} onClick={() => go(i)} aria-current={step === i ? 'step' : undefined}>
              <span>0{i + 1}</span> {s}
            </button>
          ))}
        </nav>
        <div className="row">
          {denied && <small role="status">Pantalla completa no disponible</small>}
          {document.fullscreenEnabled && (
            <button
              className="icon"
              title="Pantalla completa"
              aria-label={full ? 'Redueix la pantalla' : 'Pantalla completa'}
              onClick={toggleFull}
            >
              {full ? <Minimize /> : <Maximize />}
            </button>
          )}
          <a
            href="#app"
            className="icon"
            aria-label="Surt de la presentació"
            title="Surt de la presentació (Esc)"
          >
            <X />
          </a>
        </div>
      </header>
      <div className="show-stage" key={step}>
        {step === 0 && (
          <section className="show-bookend">
            <div>
              <div className="show-kicker">Unitat de Memòria · Sant Pau</div>
              <h1>
                El PET s’ha avariat.
                <br />
                Qui haurà de tornar a l’hospital?
              </h1>
              <p>
                Un canvi en una prova pot obligar tota una família a tornar un altre dia. Kairos
                recalcula l’agenda en directe amb CP-SAT i un auditor independent revisa les regles del
                protocol.
              </p>
              <button className="btn primary" onClick={() => go(1)}>
                Compara les alternatives <ArrowRight />
              </button>
            </div>
            <article className="show-card">
              <div className="show-kicker">Dimecres 3 de febrer de 2027</div>
              <h2>
                <i /> PET01 fora de servei
              </h2>
              {query.isFetching ? (
                <p role="status">Calculant les alternatives…</p>
              ) : problem ? (
                retry
              ) : (
                scenario && (
                  <>
                    <Schedule slots={scenario.originals} />
                    <p>
                      {scenario.affected.length} cites directament afectades · {scenario.options.length}{' '}
                      {scenario.options.length === 1
                        ? 'alternativa verificada'
                        : 'alternatives verificades'}
                    </p>
                  </>
                )
              )}
            </article>
          </section>
        )}
        {step === 2 && <Model />}
        {(step === 3 || step === 4) && <Metrics catalog={catalog} capacity={step === 4} />}
        {step === 1 &&
          (query.isFetching ? (
            <div className="loading" role="status">
              Recalculant les cites…
            </div>
          ) : problem ? (
            <div className="loading">{retry}</div>
          ) : (
            scenario && <Repair proposal={scenario} index={index} choose={choose} />
          ))}
        {step === last && (
          <section className="show-bookend">
            <div>
              <div className="show-kicker">Proposta de pilot · Unitat de Memòria</div>
              <h1>Quatre setmanes amb coordinació.</h1>
              <p>
                Amb autorització de Sant Pau, compararíem les propostes amb les decisions de l’equip
                sense modificar l’agenda clínica. Primer cal saber si Imatge ofereix franges o assigna
                cites tancades.
              </p>
              <button className="btn" onClick={() => showExtended(true)}>
                I si el PET falla durant 59 dies? <ArrowRight />
              </button>
            </div>
            <article className="show-card">
              <div className="show-kicker">Què mesuraríem per incidència?</div>
              <h2>Temps de coordinació</h2>
              <p>Minuts de treball fins a tenir una alternativa revisada.</p>
              <h2>Dies afegits per persona</h2>
              <p>Qui ha de tornar i quants dies més.</p>
              <h2>Compliment del protocol</h2>
              <p>Objectiu de zero infraccions. Coordinació valida cada canvi.</p>
            </article>
            {extended && (
              <Details
                title="PET01 · Tancament de 59 dies des de l’01/02"
                close={() => showExtended(false)}
              >
                <Outage />
              </Details>
            )}
          </section>
        )}
      </div>
      <footer className="show-footer">
        <span>Porks in Paris · Dades sintètiques · Sense ús clínic</span>
        <button className="icon" aria-label="Pas anterior" disabled={!step} onClick={() => go(step - 1)}>
          <ArrowLeft />
        </button>
        <b aria-live="polite">
          {step + 1} / {steps.length}
        </b>
        {step === last ? (
          <button className="btn primary" onClick={restart}>
            <RotateCcw /> Torna a començar
          </button>
        ) : (
          <button className="btn primary" onClick={() => go(step + 1)}>
            {steps[step + 1]} <ArrowRight />
          </button>
        )}
      </footer>
    </main>
  )
}
