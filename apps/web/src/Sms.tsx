import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Reply } from './family'
import { ChevronLeft, Search } from 'lucide-react'
import {
  api,
  clock,
  date,
  task,
  who,
  type Catalog,
  type Change,
  type Proposal,
  type Snapshot,
} from './types'
import { nameOf } from './names'
import './sms.css'

// Families' side of a decision: every approved change becomes a text in that person's chat.
type Bubble = {
  key: string
  from: 'unit' | 'family'
  text: string
  at: string
  reply?: { slot: string; day: number; decision: string; person: string }
}

const WD = ['dg', 'dl', 'dt', 'dc', 'dj', 'dv', 'ds']
const when = (t: number) => {
  const d = Math.floor(t / 1440)
  const [, m, dd] = date(d).split('-')
  return `${WD[d % 7]} ${+dd}/${+m} a les ${clock(t % 1440)}`
}
const hour = (iso: string) =>
  new Date(iso).toLocaleTimeString('ca-ES', { hour: '2-digit', minute: '2-digit' })
const initials = (name: string) =>
  name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)

function reasonOf(p: Proposal, catalog: Catalog) {
  const r = p.request
  if (r?.kind === 'block') {
    const group = catalog.resources.find((x) => x.resource_id === r.resource)?.group_id
    const name =
      group === 'PET'
        ? 'l’equip de PET'
        : group === 'RM'
          ? 'l’equip de ressonància'
          : (catalog.resources.find((x) => x.resource_id === r.resource)?.nom ?? r.resource)
    return `Per una avaria, ${name} no estarà disponible el ${when((r.day ?? 1) * 1440).split(' a les')[0]}`
  }
  if (r?.kind === 'absence') return 'Ens heu dit que no podíeu venir aquell dia'
  return 'Hem hagut de reorganitzar l’agenda'
}

function message(p: Proposal, changes: Change[], extra: number, catalog: Catalog) {
  const lines = changes
    .sort((a, b) => a.after.start - b.after.start)
    .map((c) => `• ${task(c.after)}: ${when(c.before.start)} → ${when(c.after.start)}`)
  const days =
    extra > 0
      ? `Haureu de venir ${extra === 1 ? 'un dia més' : extra + ' dies més'}.`
      : extra < 0
        ? 'Vindreu un dia menys a l’hospital.'
        : 'Continueu venint els mateixos dies.'
  return [
    `Hola, us escrivim de la Unitat de Memòria de Sant Pau. ${reasonOf(p, catalog)}.`,
    `${changes.length === 1 ? 'Hem canviat aquesta cita' : 'Hem canviat aquestes cites'}:`,
    ...lines,
    days,
    'Responeu CONFIRMO o NO PUC.',
  ].join('\n')
}

const STORE = 'kairos-sms-replies'
function load(): Record<string, Bubble[]> {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}')
  } catch {
    return {}
  }
}

export function Sms({ state, catalog }: { state: Snapshot; catalog: Catalog }) {
  const client = useQueryClient()
  const [open, setOpen] = useState<string>()
  const [replies, setReplies] = useState<Record<string, Bubble[]>>(load)
  const [busy, setBusy] = useState(false)
  const names = useMemo(() => new Map<string, string>(), [])
  const inbound =
    useQuery({
      queryKey: ['replies'],
      queryFn: () => fetch('/api/replies').then((r) => r.json() as Promise<Reply[]>),
      refetchInterval: 3000,
    }).data ?? []
  const end = useRef<HTMLDivElement>(null)

  const chats = useMemo(() => {
    const map = new Map<string, Bubble[]>()
    names.clear()
    for (const h of [...state.history].sort((a, b) => a.at.localeCompare(b.at))) {
      if (h.choice === null) continue
      const opt = h.proposal.options[h.choice]
      const byPerson = new Map<string, Change[]>()
      for (const c of opt.changes) byPerson.set(who(c.after), [...(byPerson.get(who(c.after)) ?? []), c])
      for (const [id, changes] of byPerson) {
        names.set(id, nameOf(changes[0].after))
        const last = changes.reduce((a, b) => (b.after.start > a.after.start ? b : a))
        map.set(id, [
          ...(map.get(id) ?? []),
          {
            key: h.id + id,
            from: 'unit',
            at: h.at,
            text: message(
              h.proposal,
              changes,
              opt.days[`${last.after.study}:${last.after.pid}`] ?? 0,
              catalog,
            ),
            reply: {
              slot: last.after.id,
              day: Math.floor(last.after.start / 1440),
              decision: h.id,
              person: `${last.after.study}:${last.after.pid}`,
            },
          },
        ])
      }
    }
    for (const r of inbound) {
      if (!r.text) continue
      const [study, pid] = r.person.split(':')
      const id = `${study.split('-')[0]} ${pid}`
      names.set(id, nameOf({ study, pid }))
      map.set(id, [...(map.get(id) ?? []), { key: 'in' + r.at, from: 'family', at: r.at, text: r.text }])
    }
    for (const [id, own] of Object.entries(replies))
      if (map.has(id))
        map.set(
          id,
          [...map.get(id)!, ...own].sort((a, b) => a.at.localeCompare(b.at)),
        )
    return [...map].sort((a, b) => b[1][b[1].length - 1].at.localeCompare(a[1][a[1].length - 1].at))
  }, [state.history, replies, catalog, inbound, names])

  // A demo reset empties the history: forget the replies typed on this phone too.
  useEffect(() => {
    if (state.history.length || !Object.keys(replies).length) return
    setReplies({})
    try {
      localStorage.removeItem(STORE)
    } catch {
      /* nothing stored */
    }
  }, [state.history.length, replies])

  const thread = chats.find(([id]) => id === open)?.[1] ?? []
  const lastUnit = [...thread].reverse().find((b) => b.from === 'unit')
  const answered = lastUnit && thread.some((b) => b.from === 'family' && b.at > lastUnit.at)

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [open, thread.length])

  function add(id: string, ...bubbles: Bubble[]) {
    setReplies((prev) => {
      const next = { ...prev, [id]: [...(prev[id] ?? []), ...bubbles] }
      try {
        localStorage.setItem(STORE, JSON.stringify(next))
      } catch {
        /* the chat still works for this session */
      }
      return next
    })
  }

  async function reply(id: string, yes: boolean) {
    if (!lastUnit?.reply || busy) return
    const now = new Date().toISOString()
    add(id, { key: now, from: 'family', at: now, text: yes ? 'CONFIRMO' : 'NO PUC' })
    const { decision, person } = lastUnit.reply
    void api('replies', { decision, person, answer: yes ? 'confirm' : 'decline' })
      .then(() => client.invalidateQueries({ queryKey: ['replies'] }))
      .catch(() => undefined)
    if (yes) return
    setBusy(true)
    let text = 'Gràcies. Busquem una alternativa i us escriurem aviat.'
    try {
      await api('proposals', {
        revision: state.revision,
        kind: 'absence',
        slot: lastUnit.reply.slot,
        day: lastUnit.reply.day,
        length: 1,
      })
      await client.invalidateQueries({ queryKey: ['state'] })
    } catch {
      text = 'Gràcies. Coordinació us trucarà per buscar un altre dia.'
    } finally {
      setBusy(false)
      const later = new Date(Date.now() + 1000).toISOString()
      add(id, { key: later, from: 'unit', at: later, text })
    }
  }

  if (open)
    return (
      <div className="sms">
        <header className="sms-chat-head">
          <button className="sms-back" onClick={() => setOpen(undefined)} aria-label="Torna als xats">
            <ChevronLeft /> Xats
          </button>
          <div className="sms-who">
            <span className="sms-avatar">{initials(names.get(open) ?? open)}</span>
            <b>{names.get(open) ?? open}</b>
            <small>
              {open.split(' ')[1]} · {open.split(' ')[0] === 'NEURO' ? 'NEURO-RUTA-02' : 'IMAGEN-PILOTO'}{' '}
              · nom fictici
            </small>
          </div>
        </header>
        <main className="sms-thread" aria-live="polite">
          <p className="sms-note">Missatges de prova · Dades sintètiques · No s’envia cap SMS real</p>
          {thread.map((b) => (
            <div key={b.key} className={'sms-bubble ' + (b.from === 'unit' ? 'is-out' : 'is-in')}>
              {b.text}
              <time>{hour(b.at)}</time>
            </div>
          ))}
          {busy && (
            <div className="sms-bubble is-out is-typing">Kairos està buscant una alternativa…</div>
          )}
          <div ref={end} />
        </main>
        {lastUnit && !answered && (
          <footer className="sms-replies">
            <span>Resposta de la família (demo)</span>
            <div>
              <button onClick={() => reply(open, true)}>CONFIRMO</button>
              <button onClick={() => reply(open, false)}>NO PUC</button>
            </div>
          </footer>
        )}
      </div>
    )

  return (
    <div className="sms">
      <header className="sms-list-head">
        <h1>Missatges</h1>
        <div className="sms-search">
          <Search size={16} /> Cerca
        </div>
      </header>
      <main className="sms-list">
        {!chats.length && (
          <p className="sms-empty">
            Encara no s’ha enviat cap canvi. Quan coordinació aprovi una proposta a Kairos, cada família
            rebrà aquí el seu missatge.
          </p>
        )}
        {chats.map(([id, bubbles]) => {
          const last = bubbles[bubbles.length - 1]
          return (
            <button key={id} className="sms-row" onClick={() => setOpen(id)}>
              <span className="sms-avatar">{initials(names.get(id) ?? id)}</span>
              <span className="sms-row-main">
                <span className="sms-row-top">
                  <b>
                    {names.get(id) ?? id} <small>{id.split(' ')[1]}</small>
                  </b>
                  <time>{hour(last.at)}</time>
                </span>
                <span className="sms-preview">
                  {last.from === 'family' ? 'Família: ' : ''}
                  {last.text.replace(/\n/g, ' ')}
                </span>
              </span>
              {last.from === 'unit' && <i className="sms-dot" aria-label="Sense resposta" />}
            </button>
          )
        })}
      </main>
    </div>
  )
}
