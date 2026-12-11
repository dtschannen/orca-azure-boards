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
  comment: '',
  draft: null as Draft | null,
  notes: {} as Record<string, Note>,
  armedDelete: null as string | null,
  start: null as StartForm | null,
  busy: false
}
let listScroll = 0

// ---- DOM helpers ----

/** `h('button.btn.primary', { onclick }, 'Save')`: properties where the element has them, else attributes. */
function h(selector: string, props: Record<string, unknown> = {}, ...children: (Child | Child[])[]): HTMLElement {
  const [tag, ...classes] = selector.split('.')
  const element = document.createElement(tag)
  if (classes.length) element.className = classes.join(' ')
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value as EventListener)
    else if (key in element && key !== 'style') (element as unknown as Record<string, unknown>)[key] = value
    else element.setAttribute(key, String(value))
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
  h(`button.btn${kind ? `.${kind}` : ''}`, { type: 'button', onclick, disabled, title, 'aria-label': title }, label)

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

const avatar = (name: string) => h('span.avatar', { style: `background:${personaColor(name)}`, 'aria-hidden': 'true' }, initials(name))

function rich(markdown: string): HTMLElement {
  const element = h('div.rich')
  element.innerHTML = markdownToHtml(markdown)
  return element
}

const group = (title: Child | Child[], ...children: (Child | Child[])[]) =>
  h('details.group', { open: true }, h('summary', {}, title), ...children)

// ---- state ----

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const persist = () => void orca.storage.set('ui', { filter: ui.filter, selected: ui.selected }).catch(() => undefined)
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
    if (ui.selected?.connectionId !== selected.connectionId || ui.selected.id !== selected.id) return
    Object.assign(ui.icons, icons)
    ui.detail = item
  } catch (error) {
    note('detail', { tone: 'bad', text: message(error) })
  }
  render()
}

function openItem(connectionId: string, id: number): void {
  if (!ui.selected) listScroll = window.scrollY
  Object.assign(ui, { selected: { connectionId, id }, detail: null, start: null, comment: '' })
  for (const key of ['start', 'comment', 'detail']) note(key, null)
  persist()
  render()
  window.scrollTo(0, 0)
  void loadDetail()
}

function closeItem(): void {
  Object.assign(ui, { selected: null, detail: null, start: null })
  persist()
  render()
  window.scrollTo(0, listScroll)
}

async function addComment(): Promise<void> {
  const item = ui.detail
  const text = ui.comment.trim()
  if (!item || !text || ui.busy) return
  ui.busy = true
  note('comment', null)
  render()
  try {
    const { comment } = await orca.plugin.request('comments.add', { connectionId: item.connectionId, id: item.id, text })
    if (ui.detail === item) {
      ui.detail = { ...item, comments: [comment, ...item.comments], commentCount: item.commentCount + 1 }
      ui.comment = ''
    }
  } catch (error) {
    note('comment', { tone: 'bad', text: message(error) })
  }
  ui.busy = false
  render()
}

async function refresh(): Promise<void> {
  ui.loading = true
  note('list', null)
  render()
  void loadDetail()
  try {
    ui.connections = (await orca.plugin.request('connections.list')).connections
    if (ui.connections.length === 0) ui.results = []
    else {
      const answer = await orca.plugin.request('workItems.list', {}, { timeoutMs: 120000 })
      ui.results = answer.results
      Object.assign(ui.icons, answer.icons)
    }
  } catch (error) {
    note('list', { tone: 'bad', text: message(error) })
  }
  ui.loading = false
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
    ui.start = { item, projects: options.projects, projectId: options.projectId ?? options.projects[0]?.id ?? '', agent: options.agent }
  } catch (error) {
    note('start', { tone: 'bad', text: message(error) })
  }
  render()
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
    for (const result of ui.results ?? [])
      for (const item of result.items)
        if (item.connectionId === form.item.connectionId && item.id === form.item.id) item.workspaceId = workspaceId
    if (ui.detail?.id === form.item.id && ui.detail.connectionId === form.item.connectionId) ui.detail = { ...ui.detail, workspaceId }
    ui.start = null
    note('start', { tone: 'good', text: 'Workspace created; the agent is starting.' })
  } catch (error) {
    note('start', { tone: 'bad', text: message(error) })
  }
  ui.busy = false
  render()
}

async function openWorkspace(workspaceId: string): Promise<void> {
  try {
    await orca.plugin.request('workspace.open', { workspaceId })
  } catch (error) {
    note('start', { tone: 'bad', text: message(error) })
    render()
  }
}

/** Orca asks the person before it opens the address; only called from a click. */
function openExternal(url: string): void {
  if (/^https?:\/\//i.test(url)) void orca.shell?.openExternal(url)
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
    [[ALL, label] as [string, string], ...values].map(([v, text]) => h('option', { value: v, selected: v === value }, text))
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
      h('button.btn.primary', { type: 'submit', disabled: ui.busy }, 'Save'),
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
    h('header.top', {}, h('h1', {}, 'Work items'), button(icon('refresh'), refresh, { kind: 'subtle', title: 'Refresh', disabled: ui.loading })),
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
    ['Discussion', item.commentCount ? h('span.muted', {}, `(${item.commentCount})`) : null],
    item.commentsError ? bar('bad', item.commentsError) : null,
    h(
      'div.composer',
      {},
      h('textarea.input', {
        id: 'comment',
        placeholder: 'Add a comment.',
        'aria-label': 'Add a comment',
        value: ui.comment,
        oninput: (event: Event) => (ui.comment = (event.target as HTMLTextAreaElement).value),
        onkeydown: (event: KeyboardEvent) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void addComment()
        }
      }),
      noteBar('comment'),
      h('div.row', {}, button('Comment', addComment, { kind: 'primary', disabled: ui.busy }))
    ),
    item.comments.map((c) =>
      h('article.comment', {}, avatar(c.author), h('div.bubble', {}, h('div.who', {}, h('b', {}, c.author), ' commented ', when(c.date)), rich(c.markdown)))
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
    button([icon('back'), 'Work items'], closeItem, { kind: 'subtle' }),
    h('span.grow'),
    button(icon('refresh'), loadDetail, { kind: 'subtle', title: 'Refresh' }),
    item ? button([icon('open'), 'Open in Azure DevOps'], () => openExternal(item.url), { kind: 'subtle' }) : null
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
        h('span', {}, item.assignedTo ? avatar(item.assignedTo) : null, item.assignedTo || 'Unassigned'),
        h('span.muted', {}, icon('comment'), `${item.commentCount} ${item.commentCount === 1 ? 'comment' : 'comments'}`),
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
          ? button([icon('play'), 'Open workspace'], () => openWorkspace(item.workspaceId as string), { kind: 'primary' })
          : ui.start
            ? null
            : button([icon('play'), 'Start workspace'], () => openStart(item), { kind: 'primary' })
      ),
      ui.start ? startForm(ui.start) : null,
      noteBar('start'),
      h(
        'div.columns',
        {},
        h('div', {}, item.sections.map((s) => group(s.title, rich(s.markdown))), discussion(item)),
        h(
          'div',
          {},
          item.fields.length ? group('Details', h('dl.fields', {}, item.fields.map((f) => h('div', {}, h('dt', {}, f.label), h('dd', {}, f.value))))) : null,
          item.links.length
            ? group(
                'Development',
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

/** Draws the whole panel again, keeping the caret where the person was typing. */
function render(): void {
  const active = document.activeElement as HTMLInputElement | null
  const focus = active?.id ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null
  app.replaceChildren(ui.selected ? detailView() : mainView())
  if (!focus) return
  const element = document.getElementById(focus.id) as HTMLInputElement | null
  element?.focus()
  if (element && focus.start !== null && focus.end !== null && element.type !== 'search') element.setSelectionRange(focus.start, focus.end)
}

// Every link is a web address from Azure DevOps: open it in the browser, never in the frame.
document.addEventListener('click', (event) => {
  const link = (event.target as Element | null)?.closest?.('a[href]')
  if (!link) return
  event.preventDefault()
  openExternal(link.getAttribute('href') ?? '')
})

const saved = (await orca.storage.get('ui').catch(() => null)) as { filter?: Partial<Filter>; selected?: typeof ui.selected } | null
if (saved?.filter) Object.assign(ui.filter, saved.filter)
if (saved?.selected && typeof saved.selected.connectionId === 'string' && Number.isInteger(saved.selected.id)) ui.selected = saved.selected
void refresh()
