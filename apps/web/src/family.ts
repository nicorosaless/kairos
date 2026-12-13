import type { Snapshot } from './types'

export type Reply = {
  decision: string
  person: string
  answer: 'confirm' | 'decline'
  at: string
  /** Set when the family wrote first, not in reply to a change. */
  text?: string
  slot?: string
  day?: number
}
export type FamilyStatus = 'ok' | 'wait' | 'no'

/** For every appointment moved by an approved decision: has the family confirmed it? */
export function familyStatus(
  history: Snapshot['history'],
  replies: Reply[],
): Record<string, FamilyStatus> {
  const out: Record<string, FamilyStatus> = {}
  for (const h of [...history].sort((a, b) => a.at.localeCompare(b.at))) {
    if (h.choice === null) continue
    for (const c of h.proposal.options[h.choice].changes) {
      const person = `${c.after.study}:${c.after.pid}`
      const r = replies.find((x) => x.decision === h.id && x.person === person)
      out[c.after.id] = r ? (r.answer === 'confirm' ? 'ok' : 'no') : 'wait'
    }
  }
  return out
}
