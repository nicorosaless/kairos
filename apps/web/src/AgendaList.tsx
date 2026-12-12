import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { date, stamp, task, who, type Slot } from './types'

export type CalendarProps = {
  slots: Slot[]
  proposed: Slot[] | null
  day: number
  onDay: (d: number) => void
  onSelect: (s: Slot) => void
  onMove: (s: Slot, t: number) => void
  onBlock: (rid: string, d: number) => void
}

export function AgendaList({ slots, proposed, day, onDay, onSelect }: CalendarProps) {
  const [filter, set] = useState('')
  const old = new Map(slots.map((s) => [s.id, s]))
  const changed = (s: Slot) =>
    s.start !== old.get(s.id)!.start || s.resources.join() !== old.get(s.id)!.resources.join()
  const list = (proposed ?? slots)
    .filter((s) => (proposed ? changed(s) : Math.floor(s.start / 1440) === day))
    .filter((s) =>
      [who(s), task(s), s.visit, ...s.resources].join(' ').toLowerCase().includes(filter.toLowerCase()),
    )
    .sort((a, b) => a.start - b.start)
  return (
    <div className="page listview">
      <div className="row">
        <h2>{proposed ? 'Canvis proposats' : date(day).split('-').reverse().join('/')}</h2>
        {!proposed && (
          <div className="actions">
            <button
              aria-label="Dia anterior"
              disabled={day <= 1}
              className="icon"
              onClick={() => onDay(day - 1)}
            >
              <ChevronLeft />
            </button>
            <button className="btn" onClick={() => onDay(1)}>
              Avui
            </button>
            <button
              className="icon"
              aria-label="Dia següent"
              disabled={day >= 240}
              onClick={() => onDay(day + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
      <input
        aria-label="Filtra les cites"
        value={filter}
        onChange={(e) => set(e.target.value)}
        placeholder="Participant, prova o recurs…"
      />
      <div className="listrow">
        <small>Participant</small>
        <small>Prova</small>
        <small>{proposed ? 'Canvi d’inici' : 'Inici'}</small>
        <small>Recursos</small>
      </div>
      {list.map((s) => (
        <button className="listrow" key={s.id} onClick={() => onSelect(old.get(s.id)!)}>
          <span>{who(s)}</span>
          <b>
            {task(s)}
            <small>
              {s.visit} · {s.duration} min
            </small>
          </b>
          <span>
            {proposed && (
              <small>
                <s>{stamp(old.get(s.id)!.start)}</s>
              </small>
            )}
            {stamp(s.start)}
          </span>
          <span>{s.resources.join(' / ')}</span>
        </button>
      ))}
      {!list.length && <p>No hi ha cites amb aquests criteris.</p>}
    </div>
  )
}
