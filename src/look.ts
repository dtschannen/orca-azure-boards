// What the panel draws when Azure DevOps did not say: its default colours, initials, short dates.
import type { WorkItem } from './protocol'

export const ALL = '*'
export type Filter = { connection: string; type: string; state: string; search: string }

/** Colours of the Agile, Scrum, Basic and CMMI processes. */
const TYPES: Record<string, string> = {
  bug: 'CC293D',
  task: 'F2CB1D',
  'user story': '009CCC',
  'product backlog item': '009CCC',
  requirement: '009CCC',
  feature: '773B93',
  epic: 'FF7B00',
  issue: 'B4009E',
  impediment: 'B4009E',
  'test case': '004B50'
}
export const typeColor = (type: string) => TYPES[type.toLowerCase()] ?? '0078D4'

/** The state category colours: proposed grey, in progress blue, resolved orange, completed green. */
export function stateColor(state: string): string {
  const s = state.toLowerCase()
  if (/^(new|to do|proposed|approved|open|design)$/.test(s)) return 'B2B2B2'
  if (/^(resolved|ready)$/.test(s)) return 'FF9D00'
  if (/^(closed|done|completed|removed|inactive)$/.test(s)) return '339933'
  return '007ACC'
}

export const hex = (value: string | undefined) => (value && /^[0-9a-f]{6}$/i.test(value) ? value : undefined)

export function initials(name: string): string {
  const words = name.replace(/<[^>]*>|\([^)]*\)/g, '').trim().split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase() || '?'
}

const PERSONAS = ['#a4262c', '#ca5010', '#986f0b', '#498205', '#038387', '#005b70', '#0078d4', '#4f6bed', '#8764b8', '#c239b3']
/** The same person gets the same colour everywhere. */
export function personaColor(name: string): string {
  let sum = 0
  for (const char of name) sum = (sum * 31 + char.charCodeAt(0)) >>> 0
  return PERSONAS[sum % PERSONAS.length]
}

/** "5 minutes ago", "yesterday", then the date. */
export function ago(iso: string, locale?: string, now = Date.now()): string {
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return ''
  const seconds = Math.round((time - now) / 1000)
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (Math.abs(seconds) < 60) return relative.format(0, 'second')
  if (Math.abs(seconds) < 3600) return relative.format(Math.round(seconds / 60), 'minute')
  if (Math.abs(seconds) < 86400) return relative.format(Math.round(seconds / 3600), 'hour')
  if (Math.abs(seconds) < 30 * 86400) return relative.format(Math.round(seconds / 86400), 'day')
  return new Date(time).toLocaleDateString(locale, { dateStyle: 'medium' })
}

export function matches(item: WorkItem, filter: Filter): boolean {
  const search = filter.search.trim().toLowerCase()
  return (
    (filter.connection === ALL || item.connectionId === filter.connection) &&
    (filter.type === ALL || item.type === filter.type) &&
    (filter.state === ALL || item.state === filter.state) &&
    (!search || `${item.id} ${item.title} ${item.project} ${item.assignedTo}`.toLowerCase().includes(search))
  )
}
