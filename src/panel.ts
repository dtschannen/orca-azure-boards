// The panel, as an HTML frame so it can look like Azure DevOps. No build step: Orca strips the
// types when it loads. The frame has no network: every Azure DevOps call goes through the worker
// (src/worker.ts). Work item text only reaches the page as text nodes or through markdownToHtml.
import { ago, ALL, hex, initials, matches, personaColor, stateColor, typeColor, type Filter } from './look'
import { markdownToHtml } from './markdown'
import type { ConnectionResult, ConnectionView, Icons, Look, OrcaProject, WorkItem, WorkItemDetail } from './protocol'
import { STYLES } from './styles'

type Draft = { id?: string; name: string; organizationUrl: string; savedQueryId: string; token: string }
type StartForm = { item: WorkItem; projects: OrcaProject[]; projectId: string; agent: string }
type Note = { tone: 'good' | 'bad'; text: string }
type Child = Node | string | number | null | undefined | false

const ui = {
  view: 'items' as 'items' | 'connections',
  connections: null as ConnectionView[] | null,
  results: null as ConnectionResult[] | null,
  icons: {} as Icons,
  loading: false,
  filter: { connection: ALL, type: ALL, state: ALL, search: '' } as Filter,
  /** The open work item; kept, so the panel comes back to the item being read. */
  selected: null as { connectionId: string; id: number } | null,
  detail: null as WorkItemDetail | null,
  /** Items opened from the open one (related work, a "#123" mention): Back returns to them. */
  trail: [] as { connectionId: string; id: number }[],
  /** Unsent comments, by item, so going back and forth loses nothing. */
  comments: {} as Record<string, string>,
  draft: null as Draft | null,
  notes: {} as Record<string, Note>,
  armedDelete: null as string | null,
  start: null as StartForm | null,
  busy: false
}
let listScroll = 0
let loadedAt = 0
let refreshes = 0
/** Sections the person folded; a redraw keeps them folded. */
const folded = new Set<string>()
/** Pictures by connection and address: asked for once, then drawn at once on every redraw. */
const pictures = new Map<string, string | undefined>()
const pictureRequests = new Map<string, Promise<string | undefined>>()

// ---- DOM helpers ----

/** `h('button.btn.primary', { onclick }, 'Save')`: properties where the element has them, else attributes. */
function h(selector: string, props: Record<string, unknown> = {}, ...children: (Child | Child[])[]): HTMLElement {
  const [tag, ...classes] = selector.split('.')
  const element = document.createElement(tag)
  if (classes.length) element.className = classes.join(' ')
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value as EventListener)
    else if (key in element && key !== 'style') (element as unknown as Record<string, unknown>)[key] = value
    else if (value !== false) element.setAttribute(key, String(value))
  }
  element.append(...children.flat().filter((c): c is Node | string | number => c !== null && c !== undefined && c !== false).map((c) => (typeof c === 'number' ? String(c) : c)))
  return element
}

const ICONS = {
  back: 'M9.5 3.5 5 8l4.5 4.5M5 8h9',
  refresh: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3',
  open: 'M9.5 2.5h4v4M13.5 2.5 8 8M11.5 9.5v4h-9v-9h4',
  comment: 'M2.5 3.5h11v7.5H8l-3 2.5V11H2.5z',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5l3.5 3.5',
  add: 'M8 3v10M3 8h10',
  play: 'M5 3.5v9l7.5-4.5z'
}
function icon(name: keyof typeof ICONS): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', ICONS[name])
  svg.append(path)
  return svg
}

type ButtonOptions = { kind?: 'primary' | 'subtle' | 'danger'; disabled?: boolean; title?: string }
const button = (label: Child | Child[], onclick: () => unknown, { kind, disabled, title }: ButtonOptions = {}) =>
  // aria-disabled, not disabled: a disabled button drops keyboard focus when the panel redraws.
  h(`button.btn${kind ? `.${kind}` : ''}`, { type: 'button', onclick: () => disabled || onclick(), 'aria-disabled': disabled, title, 'aria-label': title }, label)

const bar = (tone: 'good' | 'bad' | 'warn', text: string) => h(`div.bar.${tone}`, { role: tone === 'bad' ? 'alert' : 'status' }, text)
const noteBar = (key: string) => (ui.notes[key] ? bar(ui.notes[key].tone, ui.notes[key].text) : null)
const spinner = () => h('div.spinner', { role: 'status', 'aria-label': 'Loading' })
const when = (iso: string) => h('span', { title: iso ? new Date(iso).toLocaleString(orca.locale) : '' }, ago(iso, orca.locale))

function typeIcon(item: Look & { type: string }): HTMLElement {
  const src = item.typeIcon ? ui.icons[item.typeIcon] : undefined
  return src
    ? h('img.wit', { src, alt: '', title: item.type })
    : h('span.wit', { title: item.type, style: `background:#${hex(item.typeColor) ?? typeColor(item.type)}` })
}

const stateDot = (item: Look & { state: string }) =>
  h('span.state', {}, h('i', { style: `background:#${hex(item.stateColor) ?? stateColor(item.state)}` }), item.state)

/** A picture from the organization as a data URL, through the worker: the frame has no network. */
function picture(connectionId: string, url: string): Promise<string | undefined> {
  const key = `${connectionId} ${url}`
  let request = pictureRequests.get(key)
  if (!request) {
    request = orca.plugin.request('image.get', { connectionId, url }, { timeoutMs: 60000 }).then(
      ({ src }) => {
        const picture = src && /^data:image\/(png|jpeg|gif|webp|bmp);base64,/.test(src) ? src : undefined
        pictures.set(key, picture)
        return picture
      },
      // No answer is not "no picture": the next redraw asks again.
      () => void pictureRequests.delete(key)
    )
    pictureRequests.set(key, request)
  }
  return request
}

/** Initials on the person's colour, replaced by their picture once it is there. */
function avatar(name: string, connectionId?: string, url?: string): HTMLElement {
  const element = h('span.avatar', { style: `background:${personaColor(name)}`, 'aria-hidden': 'true' }, initials(name))
  if (!connectionId || !url) return element
  const show = (src: string | undefined) => src && element.replaceChildren(h('img', { src, alt: '' }))
  const key = `${connectionId} ${url}`
  if (pictures.has(key)) show(pictures.get(key))
  else void picture(connectionId, url).then(show)
  return element
}

const RICH_TAGS = new Set('P BR STRONG EM S CODE PRE A IMG UL OL LI H1 H2 H3 H4 H5 H6 HR BLOCKQUOTE TABLE THEAD TBODY TR TH TD'.split(' '))
const RICH_ATTRIBUTES: Record<string, RegExp> = { 'A href': /^(https?:\/\/|#\d+$)/i, 'IMG data-src': /^https?:\/\//i, 'IMG alt': /^/, 'LI value': /^\d+$/ }

/**
 * Second lock behind the renderer: parsed where nothing runs or loads, and only the renderer's
 * own tags and attributes reach the page. The frame can read this plugin's secrets, so work item
 * text must never become script.
 */
function safeHtml(html: string): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = html
  for (const element of [...template.content.querySelectorAll('*')]) {
    if (!RICH_TAGS.has(element.tagName)) element.replaceWith(element.textContent ?? '')
    else
      for (const { name, value } of [...element.attributes])
        if (!RICH_ATTRIBUTES[`${element.tagName} ${name}`]?.test(value)) element.removeAttribute(name)
  }
  return template.content
}

function rich(markdown: string, connectionId: string): HTMLElement {
  const element = h('div.rich', {}, safeHtml(markdownToHtml(markdown)))
  for (const image of element.querySelectorAll<HTMLImageElement>('img[data-src]')) {
    const url = image.dataset.src ?? ''
    const show = (src: string | undefined) => {
      if (src) image.src = src
      // Too large, not a picture, or not from this organization: say so and offer the address,
      // unless the picture already sits in a link.
      else {
        const text = `[image${image.alt ? `: ${image.alt}` : ''}]`
        image.replaceWith(image.closest('a') ? text : h('a', { href: url }, text))
      }
    }
    const key = `${connectionId} ${url}`
    if (pictures.has(key)) show(pictures.get(key))
    else void picture(connectionId, url).then(show)
  }
  return element
}

function group(title: string, extra: Child, ...children: (Child | Child[])[]): HTMLElement {
  return h(
    'details.group',
    {
      id: `group-${title.replace(/\W+/g, '-')}`,
      open: !folded.has(title),
      ontoggle: (event: Event) => ((event.target as HTMLDetailsElement).open ? folded.delete(title) : folded.add(title))
    },
    h('summary', {}, title, extra),
    ...children
  )
}

// ---- state ----

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const persist = () => void orca.storage.set('ui', { filter: ui.filter, selected: ui.selected }).catch(() => undefined)
const draftKey = (item: { connectionId: string; id: number }) => `${item.connectionId}/${item.id}`
const multiple = () => (ui.connections?.length ?? 0) > 1
const connectionName = (id: string) => ui.connections?.find((c) => c.id === id)?.name ?? ''

function note(key: string, value: Note | null): void {
  if (value) ui.notes[key] = value
  else delete ui.notes[key]
}

async function loadDetail(): Promise<void> {
  const selected = ui.selected
  if (!selected) return
  note('detail', null)
  try {
    const { item, icons } = await orca.plugin.request('workItems.get', selected, { timeoutMs: 60000 })
    if (ui.selected !== selected) return
    Object.assign(ui.icons, icons)
    ui.detail = item
  } catch (error) {
    // The answer for an item the person has already left says nothing about the open one.
    if (ui.selected !== selected) return
    note('detail', { tone: 'bad', text: message(error) })
  }
  render()
}

function show(selected: { connectionId: string; id: number } | null): void {
  Object.assign(ui, { selected, detail: null, start: null })
  for (const key of ['start', 'comment', 'detail']) note(key, null)
  persist()
  render()
  window.scrollTo(0, selected ? 0 : listScroll)
  void loadDetail()
}

function openItem(connectionId: string, id: number): void {
  if (ui.selected?.connectionId === connectionId && ui.selected.id === id) return
  if (ui.selected) ui.trail.push(ui.selected)
  else listScroll = window.scrollY
  show({ connectionId, id })
}

/** Back: to the item this one was opened from, else to the list. */
function closeItem(): void {
  show(ui.trail.pop() ?? null)
}

async function addComment(): Promise<void> {
  const item = ui.detail
  const text = (item ? (ui.comments[draftKey(item)] ?? '') : '').trim()
  if (!item || !text || ui.busy) return
  ui.busy = true
  note('comment', null)
  render()
  try {
    const { comment } = await orca.plugin.request('comments.add', { connectionId: item.connectionId, id: item.id, text })
    delete ui.comments[draftKey(item)]
    // The item may have been loaded again while the comment was on its way.
    const open = ui.detail
    if (open && draftKey(open) === draftKey(item) && !open.comments.some((c) => c.id === comment.id))
      ui.detail = { ...open, comments: [comment, ...open.comments], commentCount: open.commentCount + 1 }
  } catch (error) {
    note('comment', { tone: 'bad', text: message(error) })
  }
  ui.busy = false
  render()
}

async function refresh(): Promise<void> {
  // Only the newest of overlapping refreshes may draw: an older answer can arrive last.
  const run = ++refreshes
  ui.loading = true
  note('list', null)
  render()
  void loadDetail()
  try {
    const { connections } = await orca.plugin.request('connections.list')
    if (run !== refreshes) return
    ui.connections = connections
    // The connection filter is hidden with one connection: a saved choice must not filter unseen.
    if (ui.filter.connection !== ALL && (connections.length < 2 || !connections.some((c) => c.id === ui.filter.connection))) {
      ui.filter.connection = ALL
      persist()
    }
    if (connections.length === 0) ui.results = []
    else {
      const answer = await orca.plugin.request('workItems.list', {}, { timeoutMs: 120000 })
      if (run !== refreshes) return
      ui.results = answer.results
      Object.assign(ui.icons, answer.icons)
    }
  } catch (error) {
    if (run !== refreshes) return
    note('list', { tone: 'bad', text: message(error) })
  }
  ui.loading = false
  loadedAt = Date.now()
  render()
}

async function saveDraft(): Promise<void> {
  const draft = ui.draft
  if (!draft || ui.busy) return
  note('form', null)
  ui.busy = true
  render()
  try {
    await orca.plugin.request('connections.save', {
      ...(draft.id ? { id: draft.id } : {}),
      name: draft.name,
      organizationUrl: draft.organizationUrl,
      savedQueryId: draft.savedQueryId,
      ...(draft.token ? { token: draft.token } : {})
    })
    ui.draft = null
    ui.busy = false
    await refresh()
  } catch (error) {
    note('form', { tone: 'bad', text: message(error) })
    ui.busy = false
    render()
  }
}

/** Deleting takes a second press. */
async function remove(id: string): Promise<void> {
  if (ui.armedDelete !== id) {
    ui.armedDelete = id
    return render()
  }
  ui.armedDelete = null
  try {
    await orca.plugin.request('connections.delete', { id })
    note(id, null)
  } catch (error) {
    note(id, { tone: 'bad', text: message(error) })
  }
  await refresh()
}

async function testConnection(id: string): Promise<void> {
  note(id, { tone: 'good', text: 'Testing…' })
  render()
  try {
    const answer = await orca.plugin.request('connections.test', { id }, { timeoutMs: 60000 })
    note(id, answer.ok ? { tone: 'good', text: `Signed in as ${answer.user}.` } : { tone: 'bad', text: answer.error })
  } catch (error) {
    note(id, { tone: 'bad', text: message(error) })
  }
  render()
}

async function openStart(item: WorkItem): Promise<void> {
  note('start', null)
  try {
    const options = await orca.plugin.request('start.options', { connectionId: item.connectionId, project: item.project })
    if (!ui.selected || draftKey(ui.selected) !== draftKey(item)) return
    ui.start = { item, projects: options.projects, projectId: options.projectId ?? options.projects[0]?.id ?? '', agent: options.agent }
  } catch (error) {
    if (!ui.selected || draftKey(ui.selected) !== draftKey(item)) return
    note('start', { tone: 'bad', text: message(error) })
  }
  render()
}

/** Shows the item's workspace, or none, in the list and on the open item. */
function setWorkspace(of: { connectionId: string; id: number }, workspaceId: string | undefined): void {
  for (const result of ui.results ?? [])
    for (const item of result.items) if (draftKey(item) === draftKey(of)) item.workspaceId = workspaceId
  if (ui.detail && draftKey(ui.detail) === draftKey(of)) ui.detail = { ...ui.detail, workspaceId }
}

async function startWorkspace(): Promise<void> {
  const form = ui.start
  if (!form?.projectId || ui.busy) return
  ui.busy = true
  note('start', null)
  render()
  try {
    const { workspaceId } = await orca.plugin.request(
      'workspace.start',
      { connectionId: form.item.connectionId, workItemId: form.item.id, projectId: form.projectId },
      { timeoutMs: 120000 }
    )
    setWorkspace(form.item, workspaceId)
    ui.start = null
    note('start', { tone: 'good', text: 'Workspace created; the agent is starting.' })
  } catch (error) {
    note('start', { tone: 'bad', text: message(error) })
  }
  ui.busy = false
  render()
}

async function openWorkspace(item: WorkItem): Promise<void> {
  try {
    await orca.plugin.request('workspace.open', { workspaceId: item.workspaceId ?? '' })
  } catch (error) {
    // Most likely deleted in Orca: offer a new one instead of a button that cannot work.
    setWorkspace(item, undefined)
    note('start', { tone: 'bad', text: `${message(error)} If the workspace was deleted in Orca, start a new one.` })
    render()
  }
}

/** Orca asks the person before it opens the address; only called from a click. */
function openExternal(url: string): void {
  if (!/^https?:\/\//i.test(url)) return
  if (orca.shell) return void orca.shell.openExternal(url)
  // No way to open a browser from here (Orca in a browser client): show the address to copy.
  note(ui.selected ? 'detail' : 'list', { tone: 'good', text: url })
  render()
}

// ---- views ----

function itemRow(item: WorkItem): HTMLElement {
  return h(
    'button.item',
    { type: 'button', onclick: () => openItem(item.connectionId, item.id) },
    typeIcon(item),
    h(
      'span.item-main',
      {},
      h('span.item-title', {}, h('span.id', {}, item.id), item.title),
      h(
        'span.meta',
        {},
        stateDot(item),
        h('span', {}, [multiple() ? connectionName(item.connectionId) : '', item.project].filter(Boolean).join(' / ')),
        // A saved query can list other people's items.
        ui.connections?.some((c) => c.savedQueryId) && item.assignedTo ? h('span', {}, item.assignedTo) : null,
        when(item.changedDate),
        item.workspaceId ? h('span.chip', {}, 'Workspace') : null
      )
    )
  )
}

function itemList(): HTMLElement {
  if (!ui.results) return h('div.items', { id: 'items' }, ui.loading ? spinner() : null)
  const all = ui.results.flatMap((r) => r.items)
  const shown = all.filter((item) => matches(item, ui.filter)).sort((a, b) => b.changedDate.localeCompare(a.changedDate))
  if (shown.length) return h('div.items', { id: 'items' }, shown.map(itemRow))
  const failed = ui.results.some((r) => r.error)
  return h(
    'div.items',
    { id: 'items' },
    failed && !all.length ? null : h('div.empty', {}, all.length ? 'No work items match the filter.' : 'No work items assigned to you.')
  )
}

function select(id: string, label: string, values: [string, string][], value: string, onchange: (value: string) => void): HTMLElement {
  return h(
    'select',
    { id, 'aria-label': label, onchange: (event: Event) => onchange((event.target as HTMLSelectElement).value) },
    // A saved choice that no item has any more stays visible, so the empty list explains itself.
    [[ALL, label] as [string, string], ...values, ...(value === ALL || values.some(([v]) => v === value) ? [] : [[value, value] as [string, string]])].map(
      ([v, text]) => h('option', { value: v, selected: v === value }, text)
    )
  )
}

function itemsView(): HTMLElement {
  if (ui.connections?.length === 0)
    return h(
      'div.page',
      {},
      h(
        'div.empty',
        {},
        h('b', {}, 'Connect Azure DevOps'),
        'Add an organization and a personal access token to see the work items assigned to you.',
        button([icon('add'), 'Add connection'], () => editConnection(), { kind: 'primary' })
      )
    )
  const all = (ui.results ?? []).flatMap((r) => r.items)
  const distinct = (pick: (item: WorkItem) => string) => [...new Set(all.map(pick))].sort().map((v): [string, string] => [v, v])
  const change = (patch: Partial<Filter>) => {
    Object.assign(ui.filter, patch)
    persist()
    document.getElementById('items')?.replaceWith(itemList())
  }
  return h(
    'div.page',
    {},
    h(
      'div.filter',
      {},
      h(
        'label',
        {},
        icon('search'),
        h('input', {
          id: 'search',
          type: 'search',
          placeholder: 'Filter by keyword',
          'aria-label': 'Filter by keyword',
          value: ui.filter.search,
          oninput: (event: Event) => change({ search: (event.target as HTMLInputElement).value })
        })
      ),
      select('f-type', 'Types', distinct((i) => i.type), ui.filter.type, (type) => change({ type })),
      select('f-state', 'States', distinct((i) => i.state), ui.filter.state, (state) => change({ state })),
      multiple()
        ? select('f-connection', 'Connections', (ui.connections ?? []).map((c) => [c.id, c.name]), ui.filter.connection, (connection) => change({ connection }))
        : null
    ),
    noteBar('list'),
    (ui.results ?? []).filter((r) => r.error).map((r) => bar('bad', `${r.name}: ${r.error}`)),
    itemList()
  )
}

function editConnection(connection?: ConnectionView): void {
  ui.view = 'connections'
  ui.draft = connection
    ? { id: connection.id, name: connection.name, organizationUrl: connection.organizationUrl, savedQueryId: connection.savedQueryId ?? '', token: '' }
    : { name: '', organizationUrl: '', savedQueryId: '', token: '' }
  note('form', null)
  render()
}

function connectionForm(draft: Draft): HTMLElement {
  const field = (id: string, label: string, key: keyof Omit<Draft, 'id'>, placeholder: string, type = 'text') =>
    h(
      'label.field',
      {},
      h('span', {}, label),
      h('input.input', {
        id,
        type,
        placeholder,
        value: draft[key],
        autocomplete: 'off',
        spellcheck: false,
        oninput: (event: Event) => (draft[key] = (event.target as HTMLInputElement).value)
      })
    )
  return h(
    'form.page',
    {
      onsubmit: (event: Event) => {
        event.preventDefault()
        void saveDraft()
      }
    },
    h('h2', { style: 'margin:0;font-size:16px;font-weight:600' }, draft.id ? 'Edit connection' : 'New connection'),
    field('c-name', 'Name', 'name', 'Internal, Client A, …'),
    field('c-url', 'Organization URL', 'organizationUrl', 'https://dev.azure.com/your-org'),
    field('c-query', 'Saved query id (optional)', 'savedQueryId', 'Leave empty for items assigned to you'),
    field('c-token', 'Personal access token', 'token', draft.id ? 'Leave empty to keep the saved token' : 'Scope: Work Items (Read)', 'password'),
    h('div.muted.small', {}, "The token is kept in Orca's encrypted plugin secrets and only used by this plugin's worker. Work Items (Read & write) lets you comment."),
    noteBar('form'),
    h(
      'div.row',
      {},
      h('button.btn.primary', { type: 'submit', 'aria-disabled': ui.busy }, 'Save'),
      button('Cancel', () => {
        ui.draft = null
        render()
      })
    )
  )
}

function connectionsView(): HTMLElement {
  if (ui.draft) return connectionForm(ui.draft)
  const list = ui.connections ?? []
  return h(
    'div.page',
    {},
    h('div.row', {}, button([icon('add'), 'New connection'], () => editConnection(), { kind: 'primary' })),
    list.length === 0 && ui.connections ? h('div.empty', {}, 'No connections yet.') : null,
    list.map((c) =>
      h(
        'section.card',
        {},
        h('h2', {}, c.name),
        h('div.muted', { style: 'overflow-wrap:anywhere' }, c.organizationUrl),
        c.savedQueryId ? h('div.muted.small', {}, `Saved query ${c.savedQueryId}`) : null,
        c.hasToken ? null : bar('warn', 'No token saved: edit to add one.'),
        noteBar(c.id),
        h(
          'div.row',
          {},
          button('Test connection', () => testConnection(c.id)),
          button('Edit', () => editConnection(c), { kind: 'subtle' }),
          button(ui.armedDelete === c.id ? 'Confirm delete' : 'Delete', () => remove(c.id), { kind: 'danger' })
        )
      )
    )
  )
}

function mainView(): HTMLElement {
  const tab = (view: typeof ui.view, label: string) =>
    h(
      'button',
      {
        type: 'button',
        role: 'tab',
        'aria-selected': String(ui.view === view),
        onclick: () => {
          Object.assign(ui, { view, draft: null, armedDelete: null })
          render()
        }
      },
      label
    )
  return h(
    'div',
    {},
    h('header.top', {}, h('h1', {}, 'Work items'), button(h(`span.turn${ui.loading ? '.on' : ''}`, {}, icon('refresh')), refresh, { kind: 'subtle', title: 'Refresh', disabled: ui.loading })),
    h('nav.pivot', { role: 'tablist' }, tab('items', ui.connections?.some((c) => c.savedQueryId) ? 'Query results' : 'Assigned to me'), tab('connections', 'Connections')),
    ui.view === 'items' ? itemsView() : connectionsView()
  )
}

function startForm(form: StartForm): HTMLElement {
  if (!form.projects.length) return bar('warn', 'Orca has no Git project to start a workspace in. Add one in Orca first.')
  return h(
    'section.card',
    {},
    h(
      'label.field',
      {},
      h('span', {}, 'Orca project'),
      h(
        'select.input',
        { id: 'start-project', onchange: (event: Event) => (form.projectId = (event.target as HTMLSelectElement).value) },
        form.projects.map((p) => h('option', { value: p.id, selected: p.id === form.projectId }, p.name))
      )
    ),
    h('div.muted.small', {}, `Creates workspace ab-${form.item.id}-… and starts ${form.agent} with this work item as the task.`),
    h(
      'div.row',
      {},
      button([icon('play'), 'Start'], startWorkspace, { kind: 'primary', disabled: ui.busy }),
      button('Cancel', () => {
        ui.start = null
        render()
      })
    )
  )
}

function discussion(item: WorkItemDetail): HTMLElement {
  return group(
    'Discussion',
    item.commentCount ? h('span.muted', {}, `(${item.commentCount})`) : null,
    item.commentsError ? bar('bad', item.commentsError) : null,
    h(
      'div.composer',
      {},
      h('textarea.input', {
        id: 'comment',
        placeholder: 'Add a comment.',
        'aria-label': 'Add a comment',
        value: ui.comments[draftKey(item)] ?? '',
        oninput: (event: Event) => (ui.comments[draftKey(item)] = (event.target as HTMLTextAreaElement).value),
        onkeydown: (event: KeyboardEvent) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void addComment()
        }
      }),
      noteBar('comment'),
      h('div.row', {}, button('Comment', addComment, { kind: 'primary', disabled: ui.busy }))
    ),
    item.comments.map((c) =>
      h(
        'article.comment',
        {},
        avatar(c.author, item.connectionId, c.avatar),
        h('div.bubble', {}, h('div.who', {}, h('b', {}, c.author), ' commented ', when(c.date)), rich(c.markdown, item.connectionId))
      )
    ),
    item.commentCount > item.comments.length
      ? h('div.muted.small', { style: 'margin-top:12px' }, `Showing the newest ${item.comments.length} of ${item.commentCount} comments.`)
      : null
  )
}

function relatedWork(item: WorkItemDetail): HTMLElement | null {
  if (!item.related.length) return null
  const relations = [...new Set(item.related.map((r) => r.relation))]
  return group(
    'Related Work',
    null,
    relations.flatMap((relation) => [
      h('div.relation', {}, relation),
      h(
        'div.links',
        {},
        item.related
          .filter((r) => r.relation === relation)
          .map((r) =>
            h(
              'button.link',
              { type: 'button', onclick: () => openItem(item.connectionId, r.id) },
              typeIcon(r),
              h('span', {}, h('span.link-title', {}, h('span.id', {}, r.id), r.title), h('span.meta', {}, stateDot(r)))
            )
          )
      )
    ])
  )
}

function detailView(): HTMLElement {
  const item = ui.detail
  const commands = h(
    'div.commands',
    {},
    button([icon('back'), ui.trail.length ? 'Back' : 'Work items'], closeItem, { kind: 'subtle' }),
    h('span.grow'),
    button(icon('refresh'), loadDetail, { kind: 'subtle', title: 'Refresh' }),
    item ? button([icon('open'), h('span.roomy', {}, 'Open in Azure DevOps')], () => openExternal(item.url), { kind: 'subtle', title: 'Open in Azure DevOps' }) : null
  )
  if (!item) return h('div', {}, commands, h('div.page', {}, noteBar('detail') ?? spinner()))
  const core = (label: string, value: Child) => (value ? h('div', {}, h('dt', {}, label), h('dd', {}, value)) : null)
  return h(
    'div',
    {},
    commands,
    h(
      'section.form-header',
      { style: `border-left-color:#${hex(item.typeColor) ?? typeColor(item.type)}` },
      h('div.kind', {}, typeIcon(item), `${item.type} ${item.id}`, multiple() ? ` · ${connectionName(item.connectionId)}` : null),
      h('h1.title', {}, item.title),
      h(
        'div.people',
        {},
        h('span', {}, item.assignedTo ? avatar(item.assignedTo, item.connectionId, item.assignedToAvatar) : null, item.assignedTo || 'Unassigned'),
        h(
          'button.plain.muted',
          { type: 'button', onclick: () => document.getElementById('group-Discussion')?.scrollIntoView({ block: 'start' }) },
          icon('comment'),
          `${item.commentCount} ${item.commentCount === 1 ? 'comment' : 'comments'}`
        ),
        item.tags.map((tag) => h('span.chip', {}, tag))
      ),
      h(
        'dl.core',
        {},
        core('State', stateDot(item)),
        core('Reason', item.reason),
        core('Area', item.areaPath),
        core('Iteration', item.iterationPath),
        core('Updated', when(item.changedDate))
      )
    ),
    h(
      'div.page',
      {},
      noteBar('detail'),
      h(
        'div.row',
        {},
        item.workspaceId
          ? button([icon('play'), 'Open workspace'], () => openWorkspace(item), { kind: 'primary' })
          : ui.start
            ? null
            : button([icon('play'), 'Start workspace'], () => openStart(item), { kind: 'primary' })
      ),
      ui.start ? startForm(ui.start) : null,
      noteBar('start'),
      h(
        'div.columns',
        {},
        h('div', {}, item.sections.map((s) => group(s.title, null, rich(s.markdown, item.connectionId))), discussion(item)),
        h(
          'div',
          {},
          item.fields.length ? group('Details', null, h('dl.fields', {}, item.fields.map((f) => h('div', {}, h('dt', {}, f.label), h('dd', {}, f.value))))) : null,
          item.links.length
            ? group(
                'Development',
                null,
                h(
                  'div.links',
                  {},
                  item.links.map((l) => h('div.link', {}, h('span.muted', {}, l.label), l.url ? h('a', { href: l.url }, l.text) : h('span', {}, l.text)))
                )
              )
            : null,
          relatedWork(item)
        )
      )
    )
  )
}

// ---- start ----

const sheet = new CSSStyleSheet()
sheet.replaceSync(STYLES)
document.adoptedStyleSheets = [sheet]
const app = document.body.appendChild(h('div'))

const controls = () => [...app.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary')]
let drawn = ''

/**
 * Draws the whole panel again and keeps the keyboard where it was: the same field with its caret,
 * else the control in the same place (Delete becomes Confirm delete), else the first control of a
 * new screen.
 */
function render(): void {
  const active = document.activeElement as HTMLInputElement | null
  const focus = active && app.contains(active) ? { id: active.id, index: controls().indexOf(active), start: active.selectionStart, end: active.selectionEnd } : null
  const screen = ui.selected ? `item ${draftKey(ui.selected)}` : `${ui.view} ${ui.draft ? 'form' : ''}`
  app.replaceChildren(ui.selected ? detailView() : mainView())
  const same = screen === drawn
  drawn = screen
  if (!focus) return
  const element = ((focus.id && document.getElementById(focus.id)) || controls()[same ? focus.index : 0]) as HTMLInputElement | undefined
  element?.focus({ preventScroll: true })
  // Selects and buttons have no caret.
  if (element?.id === focus.id && focus.id && typeof focus.start === 'number' && typeof focus.end === 'number') element.setSelectionRange(focus.start, focus.end)
}

// Links never navigate the frame: a work item of the open organization opens here, any other web
// address in the browser. A picture opens full size in the browser.
document.addEventListener('click', (event) => {
  const target = event.target as Element | null
  const link = target?.closest?.('a[href]')
  const image = link ? null : target?.closest?.<HTMLImageElement>('img[data-src]')
  if (image) return openExternal(image.dataset.src ?? '')
  if (!link) return
  event.preventDefault()
  const href = link.getAttribute('href') ?? ''
  const base = ui.connections?.find((c) => c.id === ui.selected?.connectionId)?.organizationUrl.toLowerCase()
  const mention = /^#(\d+)$/.exec(href) ?? (base && href.toLowerCase().startsWith(`${base}/`) ? /\/_workitems\/edit\/(\d+)\/?(?:[?#].*)?$/i.exec(href) : null)
  if (mention && ui.selected) openItem(ui.selected.connectionId, Number(mention[1]))
  else openExternal(href)
})

// A middle click would load the address inside the frame.
document.addEventListener('auxclick', (event) => {
  if ((event.target as Element | null)?.closest?.('a[href]')) event.preventDefault()
})

// Escape goes back, as long as nobody is typing.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !ui.selected || ui.start) return
  if ((event.target as Element | null)?.closest?.('input, textarea, select')) return
  closeItem()
})

// Coming back to the panel after a while shows current items.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !ui.loading && !ui.busy && !ui.draft && loadedAt && Date.now() - loadedAt > 5 * 60_000) void refresh()
})

const saved = (await orca.storage.get('ui').catch(() => null)) as { filter?: Partial<Filter>; selected?: typeof ui.selected } | null
if (saved?.filter) Object.assign(ui.filter, saved.filter)
if (saved?.selected && typeof saved.selected.connectionId === 'string' && Number.isInteger(saved.selected.id)) ui.selected = saved.selected
void refresh()
