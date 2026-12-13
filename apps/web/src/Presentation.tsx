import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Maximize, Minimize, X } from 'lucide-react'
import type { Catalog } from './types'
import { Metrics } from './Metrics'
import './presentation.css'

const steps = ['El repte', 'La mètrica', 'El model', 'Planificació', 'Capacitat']
const last = steps.length - 1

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

export function Presentation({ logo, catalog }: { logo: ReactNode; catalog: Catalog }) {
  const [step, go] = useState(0)
  const [full, setFull] = useState(false)
  const [denied, setDenied] = useState(false)
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return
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
          <section className="show-simple">
            <div className="show-kicker">Unitat de Memòria · Sant Pau</div>
            <h1>Menys viatges a l’hospital.</h1>
            <p>
              Assajos d’Alzheimer: cada prova és un dia que el pacient i el seu acompanyant han de venir.
              Kairos planifica les cites perquè vinguin els menys dies possibles, sense trencar cap regla
              del protocol.
            </p>
            <div className="show-facts">
              <div>
                <b>15</b>
                <span>pacients</span>
              </div>
              <div>
                <b>2</b>
                <span>assajos</span>
              </div>
              <div>
                <b>503</b>
                <span>cites</span>
              </div>
              <div>
                <b>12</b>
                <span>regles obligatòries</span>
              </div>
            </div>
          </section>
        )}
        {step === 1 && (
          <section className="show-simple">
            <div className="show-kicker">La mètrica</div>
            <h1>Comptem dies, no cites.</h1>
            <p>
              <b>Dia-persona</b>: cada dia que una persona ha de venir a l’hospital. Tres proves en tres
              dies són tres viatges. Les mateixes proves agrupades en un dia, un sol viatge.
            </p>
            <div className="show-days">
              <div>
                <small>A mà · primer forat lliure</small>
                <div className="show-row">
                  <i>Analítica</i>
                  <i>RM</i>
                  <i>Neurologia</i>
                </div>
                <b>3 dies-persona</b>
              </div>
              <div className="is-good">
                <small>Kairos · agrupa respectant l’ordre</small>
                <div className="show-row">
                  <i>Analítica · RM · Neurologia</i>
                </div>
                <b>1 dia-persona</b>
              </div>
            </div>
            <p className="show-then">
              Després, a igualtat de dies: tocar el mínim de cites ja confirmades i moure el mínim les
              hores.
            </p>
          </section>
        )}
        {step === 2 && <Model />}
        {(step === 3 || step === 4) && <Metrics catalog={catalog} capacity={step === 4} />}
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
          <a className="btn primary" href="#app">
            Passa a la demo <ArrowRight />
          </a>
        ) : (
          <button className="btn primary" onClick={() => go(step + 1)}>
            {steps[step + 1]} <ArrowRight />
          </button>
        )}
      </footer>
    </main>
  )
}
