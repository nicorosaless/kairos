import { useState } from 'react'
import { Copy, Phone } from 'lucide-react'
import { stamp, task, who, type Change, type Proposal } from './types'
import { nameOf } from './names'

export function Calls({
  proposal,
  index,
  current,
  preview = false,
}: {
  proposal: Proposal
  index: number
  current: boolean
  preview?: boolean
}) {
  const [status, setStatus] = useState('')
  const groups = new Map<string, Change[]>()
  for (const change of proposal.options[index].changes) {
    const id = who(change.after)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(change)
  }
  if (!groups.size || !current) return null
  const lines = [...groups].map(([id, changes]) => {
    const text = changes
      .sort((a, b) => a.after.start - b.after.start)
      .map(({ before, after }) => {
        const room = before.resources.join(' / ') !== after.resources.join(' / ')
        return (
          task(after) +
          ' · ' +
          stamp(before.start) +
          (room ? ' · ' + before.resources.join(' / ') : '') +
          ' → ' +
          stamp(after.start) +
          ' · ' +
          after.resources.join(' / ')
        )
      })
    return { id, name: nameOf(changes[0].after), text }
  })
  const title = preview ? 'Missatges a les famílies' : 'Missatges enviats'
  const summary = [
    'Coordinació · Dades sintètiques · ' + title,
    proposal.title,
    ...lines.map(({ id, name, text }) => [`${name} (${id})`, ...text].join('\n')),
  ].join('\n\n')
  async function copy() {
    try {
      await navigator.clipboard.writeText(summary)
      setStatus('Resum copiat')
    } catch {
      setStatus('Selecciona el text de la llista per copiar-lo manualment.')
    }
  }
  return (
    <section className="calls" aria-label={title}>
      <div className="row">
        <h2>
          <Phone size={18} /> {title} · {groups.size}
        </h2>
        <button className="btn" onClick={copy}>
          <Copy /> Copia el resum per a coordinació
        </button>
      </div>
      <p>
        {preview
          ? 'Simulació pendent de validació. En aprovar, cada família rebrà el seu missatge.'
          : 'Enviats a l’app de missatges de prova.'}{' '}
        Noms ficticis · No s’envia cap SMS real.
      </p>
      {status && <span role="status">{status}</span>}
      {lines.map(({ id, name, text }) => (
        <div key={id} className="call-person">
          <strong>
            {name} <small>{id}</small>
          </strong>
          <div>
            {text.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        </div>
      ))}
    </section>
  )
}
