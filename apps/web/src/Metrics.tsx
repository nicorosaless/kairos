import { useState } from 'react'
import { Check, Copy, TriangleAlert } from 'lucide-react'
import { clock, date, type Catalog } from './types'
import './metrics.css'

type Measure = Catalog['measures'][number]
type Row = Catalog['capacity'][number]
type Opening = Row['openings'][number]

const LABELS: Record<string, string> = {
  greedy: 'Primer buit',
  joint_140: 'Mínim de dies',
  joint_141: 'Equilibrada',
  joint_143R: 'Resilient · 143R',
}

const hours = (m: number) => {
  const h = Math.floor(m / 60)
  const r = m % 60
  return h && r ? `${h} h ${r} min` : h ? `${h} h` : `${r} min`
}
const length = (o: Opening) => o.end - o.start
const total = (list: Opening[]) => list.reduce((a, o) => a + length(o), 0)
const dayName = new Intl.DateTimeFormat('ca', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})
const dayFull = new Intl.DateTimeFormat('ca', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const when = (o: Opening, f = dayName) => f.format(new Date(date(o.day)))
const span = (o: Opening) => `${clock(o.start)}–${clock(o.end)}`

export function Metrics({ catalog, capacity }: { catalog: Catalog; capacity: boolean }) {
  return (
    <section className="mx">
      <div className="mx-in">
        {capacity ? <Capacity rows={catalog.capacity} /> : <Planner measures={catalog.measures} />}
      </div>
    </section>
  )
}

function Planner({ measures }: { measures: Measure[] }) {
  const byDays = [...measures].sort((a, b) => a.days - b.days)
  const ref = measures.find((m) => m.name === 'greedy')!
  const low = byDays[0]
  const pick = measures.find((m) => m.name === 'joint_143R')!
  const saved = ref.days - pick.days
  const paid = pick.days - low.days
  const failed = (low.cases ?? 0) - (low.covered ?? 0)
  const name = pick.name.replace('joint_', '')
  return (
    <>
      <header className="mx-head">
        <div>
          <div className="mx-eyebrow">Planificador · NEURO-RUTA-02 · Dades sintètiques</div>
          <h1>
            {name} estalvia {saved} dies-persona
          </h1>
          <p className="mx-lead">
            Agenda de referència per a 10 participants i {pick.activities} activitats. Un dia-persona és
            un dia que una persona ha de venir a l’hospital.
          </p>
        </div>
        <div className="mx-hero" aria-hidden="true">
          <b>−{saved}</b>
          <span>
            dies-persona
            <br />
            de {ref.days} a {pick.days}
          </span>
        </div>
      </header>

      <div className="mx-card">
        <div className="mx-table" role="table" aria-label="Comparació d’agendes">
          <div className="mx-tr mx-th" role="row">
            <span role="columnheader">Agenda</span>
            <span role="columnheader" className="mx-span2">
              Dies-persona
            </span>
            <span role="columnheader">Incidències resoltes</span>
            <span role="columnheader" className="mx-obs">
              Estada total
            </span>
            <span role="columnheader" className="mx-obs">
              Espera lliure
            </span>
          </div>
          {measures.map((m) => {
            const tone = m === pick ? 'pick' : m === ref ? 'ref' : 'alt'
            return (
              <div className={'mx-tr mx-' + tone} role="row" key={m.name}>
                <span role="cell">
                  <b>{LABELS[m.name] ?? m.name}</b>
                  {m === ref && <small>Referència de laboratori</small>}
                  {m === low && <small>Mínim possible amb aquestes regles</small>}
                </span>
                <span role="cell" className="mx-bar">
                  <i style={{ width: (100 * m.days) / ref.days + '%' }} />
                </span>
                <strong role="cell">{m.days}</strong>
                <span role="cell">
                  {m.cases ? (
                    <>
                      <b>
                        {m.covered} de {m.cases}
                      </b>
                      {m.covered === m.cases ? (
                        <small className="mx-ok">Totes</small>
                      ) : (
                        <small>{(m.cases ?? 0) - (m.covered ?? 0)} sense resposta</small>
                      )}
                    </>
                  ) : (
                    <small>No avaluada</small>
                  )}
                </span>
                <span role="cell" className="mx-obs">
                  {Math.round(m.presence_min / 60)} h
                </span>
                <span role="cell" className="mx-obs">
                  {hours(m.waiting_min)}
                </span>
              </div>
            )
          })}
        </div>
        <p className="mx-foot">
          S’han simulat avaries d’un dia de PET o RM, absències el dia del PET amiloide i retards de
          l’informe de RM, sempre per separat. Resolta vol dir que hi ha una agenda vàlida que conserva
          la basal i tots els seguiments.
        </p>
      </div>

      <div className="mx-grid3">
        <article className="mx-card">
          <h2>D’on surten els {saved} dies</h2>
          <p>
            Assignar el primer buit vàlid suma <b>{ref.days} dies</b>. Agrupant proves es baixa fins a{' '}
            <b>{low.days}</b>, el mínim demostrat amb aquestes dades. {name} en fa servir{' '}
            <b>{pick.days}</b>.
          </p>
        </article>
        <article className="mx-card mx-accent">
          <h2>
            Per què afegim {paid} {paid === 1 ? 'dia' : 'dies'}
          </h2>
          <p>
            Amb {low.days} dies, <b>{failed}</b> de {low.cases} casos queden sense solució si es fixen la
            basal i els seguiments. Amb {name}, P001, P003 i P008 venen un dia més i es cobreixen{' '}
            <b>
              {pick.covered} de {pick.cases}
            </b>
            .
          </p>
        </article>
        <article className="mx-card">
          <h2>Temps i referències</h2>
          <p>
            L’estada i l’espera sumen el temps dels deu participants. La comparació és amb un algorisme
            de laboratori. Cal un pilot per mesurar l’estalvi real a Sant Pau.
          </p>
        </article>
      </div>
    </>
  )
}

function Capacity({ rows }: { rows: Row[] }) {
  const last = rows[rows.length - 1]
  const [n, setN] = useState(last.n)
  const row = rows.find((r) => r.n === n) ?? last
  const people = (k: number) => `${k} ${k === 1 ? 'pacient nou' : 'pacients nous'}`
  return (
    <>
      <header className="mx-head">
        <div>
          <div className="mx-eyebrow">Capacitat · El PET és compartit entre assajos</div>
          <h1>Hi caben més pacients?</h1>
          <p className="mx-lead">
            Un segon assaig vol incorporar pacients. Tots necessiten PET, i la màquina ja està gairebé
            plena amb el primer assaig.
          </p>
        </div>
        <label className="mx-slider">
          <span>Pacients nous</span>
          <b>{n}</b>
          <input
            type="range"
            min={rows[0].n}
            max={last.n}
            step={1}
            value={n}
            onChange={(e) => setN(+e.target.value)}
          />
        </label>
      </header>

      <div className="mx-split">
        <article className="mx-card mx-answer">
          <small>Resposta de Kairos per a {people(n)}</small>
          <h2>
            Sí, si demanem <b>{hours(row.robust)}</b> més de PET.
          </h2>
          <p>
            Amb aquestes hores hi caben tots i l’agenda continua aguantant averies i absències: ho hem
            provat amb {row.cases} combinacions.
          </p>
          <p className="mx-dim">
            Sense marge n’hi hauria prou amb {hours(row.nominal)}, però la primera avaria deixaria algú
            sense cita.
          </p>
        </article>
        <Request key={n} n={n} row={row} />
      </div>
    </>
  )
}

function Request({ n, row }: { n: number; row: Row }) {
  const [copy, setCopy] = useState<'ok' | 'fail' | null>(null)
  const list = [...row.openings].sort((a, b) => a.day - b.day || a.start - b.start)
  const text = [
    'Simulació interna · Dades sintètiques · IMAGEN-PILOTO v1.0',
    'Bon dia,',
    '',
    `Per incorporar ${n} ${n === 1 ? 'alta' : 'altes'} de l’assaig IMAGEN-PILOTO, us volem consultar la disponibilitat de PET01 amb PET_SALA en aquestes franges:`,
    '',
    ...list.map(
      (o) =>
        `- ${when(o, dayFull)}, de ${clock(o.start)} a ${clock(o.end)} (${hours(length(o))})` +
        (o.reserve ? ', com a reserva: només s’utilitzaria si cal allargar.' : ''),
    ),
    '',
    `Total: ${hours(row.robust)}, inclosos deu minuts de preparació per cita.`,
    'És una consulta de disponibilitat, no una reserva. Us agrairíem que ens confirméssiu si aquestes franges són possibles.',
    '',
    'Gràcies.',
  ].join('\n')

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text)
      setCopy('ok')
    } catch {
      setCopy('fail')
    }
  }

  return (
    <aside className="mx-card mx-request">
      <h2>Què demanem a Imatge</h2>
      <p className="mx-sub">Aquestes franges · {hours(row.robust)} en total</p>
      {list.length ? (
        <ol className="mx-slots">
          {list.map((o) => (
            <li key={o.day + ':' + o.start} className={o.reserve ? 'is-reserve' : ''}>
              <span>
                <b>{when(o)}</b>
                <small>{o.reserve ? 'Reserva · només si cal allargar' : 'Sessió programada'}</small>
              </span>
              <span className="mx-time">
                {span(o)}
                <small>{hours(length(o))}</small>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p>No cal demanar cap franja extra.</p>
      )}
      <p className="mx-warn" role="note">
        <TriangleAlert size={16} aria-hidden="true" />
        <span>
          Franges calculades, no sol·licitades. Cal que el servei confirmi personal i equip abans de
          donar cap cita.
        </span>
      </p>
      <button type="button" className="mx-copy" onClick={copyText} disabled={!list.length}>
        {copy === 'ok' ? <Check size={16} /> : <Copy size={16} />}
        {copy === 'ok' ? 'Sol·licitud copiada' : 'Copia la sol·licitud'}
      </button>
      <small className="mx-note" aria-live="polite">
        {copy === 'fail'
          ? 'No s’ha pogut copiar. Selecciona el text:'
          : 'Només copia el text. No s’envia res.'}
      </small>
      {copy === 'fail' && (
        <textarea className="mx-text" readOnly value={text} onFocus={(e) => e.target.select()} />
      )}
    </aside>
  )
}
