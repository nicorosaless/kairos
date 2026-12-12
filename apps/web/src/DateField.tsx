import { CalendarDays } from 'lucide-react'
import type { ComponentProps } from 'react'

// Keep the platform date picker while displaying an unambiguous Catalan date.
const format = new Intl.DateTimeFormat('ca-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
export function DateField({
  value,
  className = '',
  ...rest
}: Omit<ComponentProps<'input'>, 'value' | 'type'> & { value: string }) {
  return (
    <span className={'date-field ' + className}>
      <span aria-hidden="true">{format.format(new Date(value))}</span>
      <CalendarDays size={14} aria-hidden="true" />
      <input type="date" value={value} {...rest} />
    </span>
  )
}
