import { useState, type ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, CalendarRange, MoveRight, Users } from 'lucide-react'
import { type Catalog, type Slot, task, who, clock } from './types'
import './landing.css'

export function Landing({ logo, slots, catalog }: { logo: ReactNode; slots: Slot[]; catalog: Catalog }) {
  const [day, pick] = useState(3)
  const first = slots.filter((s) => Math.floor(s.start / 1440) === day).sort((a, b) => a.start - b.start)
  const [greedy, compact, , robust] = catalog.measures
  return (
    <div className="landing">
      <nav>
        <div className="brand">{logo} Kairos</div>
        <span>BitsxLaMarató 2026</span>
        <a className="btn primary" href="#app">
          Obre la demo <ArrowUpRight />
        </a>
      </nav>
      <section className="intro">
        <div>
          <div className="tile">
            <CalendarRange size={26} />
          </div>
          <h1>
            Menys viatges a l’hospital.
            <br />
            Més temps per a les famílies.
          </h1>
          <a href="#demo" className="btn primary">
            Inicia la presentació <ArrowRight />
          </a>
        </div>
        <p>
          Kairos coordina les cites dels assajos clínics. Quan falla un equip, mostra quines visites
          perillen i què canviaria per a cada persona.
        </p>
      </section>
      <div className="paper">
        <svg viewBox="0 0 1200 480" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({ length: 48 }, (_, i) => (
            <path
              key={i}
              d={
                'M -20 ' +
                (5 + i * 10) +
                ' C 220 ' +
                (40 + i * 15) +
                ', 365 ' +
                (-190 + i * 11) +
                ', 640 ' +
                (210 + i * 5) +
                ' S 990 ' +
                (490 - i * 6) +
                ', 1240 ' +
                (60 + i * 10)
              }
              fill="none"
              stroke="#ded8d0"
              strokeWidth="1.1"
            />
          ))}
        </svg>
        <div className="sample">
          <div className="row">
            <b>Febrer de 2027</b>
            <small>Agenda de la demo</small>
          </div>
          <div className="week">
            {['Dl', 'Dt', 'Dc', 'Dj', 'Dv'].map((l, i) => (
              <button key={l} aria-pressed={day === i + 1} onClick={() => pick(i + 1)}>
                {l} {i + 1}
              </button>
            ))}
          </div>
          {first.slice(0, 4).map((s) => (
            <div className="meeting" key={s.id}>
              <time>{clock(s.start)}</time>
              <span>
                {task(s)}
                <small>{who(s)}</small>
              </span>
              <b>{s.resources[0]}</b>
            </div>
          ))}
          <a href="#app">
            {first.length} cites programades <MoveRight size={17} />
          </a>
        </div>
      </div>
      <section className="outcomes">
        <div>
          <Users size={24} />
          <h2>{greedy.days - robust.days} dies-persona menys</h2>
          <p>
            Amb les {greedy.activities} activitats sintètiques de NEURO-RUTA 02, el primer buit vàlid
            suma {greedy.days} dies-persona. El pla de partida en suma {robust.days} i cobreix{' '}
            {robust.covered} de {robust.cases} incidències individuals simulades. El mínim d’assistència
            és de {compact.days} dies-persona.
          </p>
        </div>
        <div>
          <CalendarRange size={24} />
          <h2>Dues agendes, un sol equip</h2>
          <p>
            La simulació combina 15 participants de dos assajos. Pots provar una avaria, comparar
            alternatives i revisar els canvis abans d’acceptar-los.
          </p>
        </div>
      </section>
      <footer>
        <span>Porks in Paris · Plan Better, Research Better</span>
        <small>Prototip amb dades sintètiques · Sense ús clínic</small>
      </footer>
    </div>
  )
}
