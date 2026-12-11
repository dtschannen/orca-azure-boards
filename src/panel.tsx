// No build step: Orca strips the types and compiles the JSX when the panel loads. The panel has no
// network: every Azure DevOps call goes through the worker (src/worker.ts).
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Card,
  EmptyState,
  Heading,
  IconButton,
  Input,
  KeyValue,
  Link,
  List,
  ListItem,
  Markdown,
  plugin,
  read,
  RelativeTime,
  Row,
  Select,
  set,
  shell,
  Skeleton,
  Spinner,
  Stack,
  Text,
  Textarea,
  update,
  type PanelContext
} from 'orca'
import type { ConnectionResult, ConnectionView, OrcaProject, WorkItem, WorkItemDetail } from './protocol'

const ALL = '*'

type Draft = { id?: string; name: string; organizationUrl: string; savedQueryId: string; token: string }
type StartForm = { item: WorkItem; projects: OrcaProject[]; projectId: string; agent: string }
type Note = { tone: 'success' | 'danger'; text: string }

const view = atom<'items' | 'connections'>('view', 'items')
const connections = atom<ConnectionView[] | null>(null)
const results = atom<ConnectionResult[] | null>(null)
const loading = atom(false)
const filter = atom('filter', { connection: ALL, type: ALL, state: ALL, search: '' }, { persist: 'plugin' })
/** The open work item; kept, so the panel comes back to the item being read. */
const selected = atom<{ connectionId: string; id: number } | null>('selected', null, { persist: 'plugin' })
const detail = atom<WorkItemDetail | null>(null)
const commentDraft = atom('commentDraft', '')
const draft = atom<Draft | null>(null)
const notes = atom<Record<string, Note>>({})
const armedDelete = atom<string | null>(null)
const startForm = atom<StartForm | null>(null)
const busy = atom(false)

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const note = (key: string, value: Note | null) =>
  update(notes, (all) => {
    const next = { ...all }
    if (value) next[key] = value
    else delete next[key]
    return next
  })

async function loadConnections(): Promise<ConnectionView[]> {
  const { connections: list } = await plugin.request('connections.list')
  set(connections, list)
  return list
}

async function loadDetail(): Promise<void> {
  const sel = read(selected)
  if (!sel) return
  note('detail', null)
  try {
    const { item } = await plugin.request('workItems.get', sel, { timeoutMs: 60000 })
    const now = read(selected)
    if (now?.connectionId === sel.connectionId && now.id === sel.id) set(detail, item)
  } catch (error) {
    note('detail', { tone: 'danger', text: message(error) })
  }
}

function openItem(connectionId: string, id: number): void {
  set(selected, { connectionId, id })
  set(detail, null)
  set(startForm, null)
  set(commentDraft, '')
  for (const key of ['start', 'comment']) note(key, null)
  void loadDetail()
}

function closeItem(): void {
  set(selected, null)
  set(detail, null)
  set(startForm, null)
  for (const key of ['start', 'comment', 'detail']) note(key, null)
}

async function addComment(): Promise<void> {
  const item = read(detail)
  const text = read(commentDraft).trim()
  if (!item || !text) return
  set(busy, true)
  note('comment', null)
  try {
    const { comment } = await plugin.request('comments.add', { connectionId: item.connectionId, id: item.id, text })
    update(detail, (d) => (d ? { ...d, comments: [comment, ...d.comments], commentCount: d.commentCount + 1 } : d))
    set(commentDraft, '')
  } catch (error) {
    note('comment', { tone: 'danger', text: message(error) })
  } finally {
    set(busy, false)
  }
}

async function refresh(): Promise<void> {
  set(loading, true)
  note('list', null)
  void loadDetail()
  try {
    const list = await loadConnections()
    if (list.length === 0) return set(results, [])
    const answer = await plugin.request('workItems.list', {}, { timeoutMs: 120000 })
    set(results, answer.results)
  } catch (error) {
    note('list', { tone: 'danger', text: message(error) })
  } finally {
    set(loading, false)
  }
}

async function saveDraft(): Promise<void> {
  const d = read(draft)
  if (!d) return
  note('form', null)
  set(busy, true)
  try {
    await plugin.request('connections.save', {
      ...(d.id ? { id: d.id } : {}),
      name: d.name,
      organizationUrl: d.organizationUrl,
      savedQueryId: d.savedQueryId,
      ...(d.token ? { token: d.token } : {})
    })
    set(draft, null)
    await refresh()
  } catch (error) {
    note('form', { tone: 'danger', text: message(error) })
  } finally {
    set(busy, false)
  }
}

async function remove(id: string): Promise<void> {
  if (read(armedDelete) !== id) return set(armedDelete, id)
  set(armedDelete, null)
  await plugin.request('connections.delete', { id })
  note(id, null)
  await refresh()
}

async function testConnection(id: string): Promise<void> {
  note(id, { tone: 'success', text: 'Testing…' })
  const answer = await plugin.request('connections.test', { id }, { timeoutMs: 60000 })
  note(id, answer.ok ? { tone: 'success', text: `Signed in as ${answer.user}.` } : { tone: 'danger', text: answer.error })
}

async function openStart(item: WorkItem): Promise<void> {
  note('start', null)
  try {
    const options = await plugin.request('start.options', { connectionId: item.connectionId, project: item.project })
    set(startForm, { item, projects: options.projects, projectId: options.projectId ?? options.projects[0]?.id ?? '', agent: options.agent })
  } catch (error) {
    note('start', { tone: 'danger', text: message(error) })
  }
}

async function startWorkspace(): Promise<void> {
  const form = read(startForm)
  if (!form?.projectId) return
  set(busy, true)
  note('start', null)
  try {
    const { workspaceId } = await plugin.request(
      'workspace.start',
      { connectionId: form.item.connectionId, workItemId: form.item.id, projectId: form.projectId },
      { timeoutMs: 120000 }
    )
    update(results, (all) =>
      (all ?? []).map((r) => ({
        ...r,
        items: r.items.map((i) => (i.connectionId === form.item.connectionId && i.id === form.item.id ? { ...i, workspaceId } : i))
      }))
    )
    update(detail, (d) => (d ? { ...d, workspaceId } : d))
    set(startForm, null)
    note('start', { tone: 'success', text: 'Workspace created; the agent is starting.' })
  } catch (error) {
    note('start', { tone: 'danger', text: message(error) })
  } finally {
    set(busy, false)
  }
}

async function openWorkspace(workspaceId: string): Promise<void> {
  try {
    await plugin.request('workspace.open', { workspaceId })
  } catch (error) {
    note('start', { tone: 'danger', text: message(error) })
  }
}

/** Runs once before the first render. */
export function setup(_ctx: PanelContext): void {
  void refresh()
}

function options(label: string, values: string[]) {
  return [{ value: ALL, label }, ...values.map((v) => ({ value: v, label: v }))]
}

function NoteCallout({ id }: { id: string }) {
  const n = read(notes)[id]
  return n ? <Callout tone={n.tone}>{n.text}</Callout> : null
}

function ConnectionForm({ d }: { d: Draft }) {
  const edit = (patch: Partial<Draft>) => update(draft, (x) => (x ? { ...x, ...patch } : x))
  return (
    <Card title={d.id ? 'Edit connection' : 'Add connection'}>
      <Stack gap="sm">
        <Input label="Name" placeholder="Internal, Client A, …" value={d.name} onChange={(name) => edit({ name })} />
        <Input
          label="Organization URL"
          placeholder="https://dev.azure.com/your-org"
          value={d.organizationUrl}
          onChange={(organizationUrl) => edit({ organizationUrl })}
        />
        <Input
          label="Saved query id (optional)"
          placeholder="Leave empty for items assigned to you"
          value={d.savedQueryId}
          onChange={(savedQueryId) => edit({ savedQueryId })}
        />
        <Input
          label="Personal access token"
          type="password"
          placeholder={d.id ? 'Leave empty to keep the saved token' : 'Scope: Work Items (Read)'}
          value={d.token}
          onChange={(token) => edit({ token })}
        />
        <Text muted size="xs">
          The token is kept in Orca's encrypted plugin secrets and only used by this plugin's worker.
        </Text>
        <NoteCallout id="form" />
        <Row gap="xs">
          <Button onPress={saveDraft} disabled={read(busy)}>
            Save
          </Button>
          <Button variant="ghost" onPress={() => set(draft, null)}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </Card>
  )
}

function Connections() {
  const d = read(draft)
  if (d) return <ConnectionForm d={d} />
  const list = read(connections) ?? []
  return (
    <Stack gap="md">
      {list.length === 0 ? <EmptyState icon="plug" title="No connections yet" /> : null}
      {list.map((c) => (
        <Card key={c.id} title={c.name} description={c.organizationUrl}>
          <Stack gap="sm">
            {c.savedQueryId ? <Text size="xs" muted>Saved query {c.savedQueryId}</Text> : null}
            {c.hasToken ? null : <Callout tone="warning">No token saved: edit to add one.</Callout>}
            <Row gap="xs" wrap>
              <Button size="sm" variant="outline" onPress={() => testConnection(c.id)}>
                Test connection
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onPress={() => set(draft, { id: c.id, name: c.name, organizationUrl: c.organizationUrl, savedQueryId: c.savedQueryId ?? '', token: '' })}
              >
                Edit
              </Button>
              <Button size="sm" variant="ghost" tone="danger" onPress={() => remove(c.id)}>
                {read(armedDelete) === c.id ? 'Confirm delete' : 'Delete'}
              </Button>
            </Row>
            <NoteCallout id={c.id} />
          </Stack>
        </Card>
      ))}
      <Row gap="xs">
        <Button icon="add" onPress={() => set(draft, { name: '', organizationUrl: '', savedQueryId: '', token: '' })}>
          Add connection
        </Button>
        <Button variant="ghost" onPress={() => set(view, 'items')}>
          Back to work items
        </Button>
      </Row>
    </Stack>
  )
}

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

// shortcut: tones come from common state names, not the process's state categories; read the
// categories from Azure DevOps if custom states need the right colour.
function stateTone(state: string): Tone {
  if (/^(closed|done|completed|resolved)$/i.test(state)) return 'success'
  if (/^(removed|cut)$/i.test(state)) return 'danger'
  if (/^(new|to do|proposed|approved|design|inactive)$/i.test(state)) return 'neutral'
  return 'accent'
}

function StartWorkspace({ item }: { item: WorkItemDetail }) {
  const form = read(startForm)
  if (!form) return null
  return (
    <Card title="Start workspace">
      {form.projects.length === 0 ? (
        <Text muted>No Git projects in Orca yet. Add the repository to Orca first.</Text>
      ) : (
        <Stack gap="sm">
          <Select
            label="Orca project"
            value={form.projectId}
            options={form.projects.map((p) => ({ value: p.id, label: p.name }))}
            onChange={(projectId) => update(startForm, (f) => (f ? { ...f, projectId } : f))}
          />
          <Text size="xs" muted>
            Starts {form.agent} with #{item.id} in the prompt. Change the agent in Settings → Plugins → Azure Boards.
          </Text>
          <Row gap="xs">
            <Button onPress={startWorkspace} disabled={read(busy)}>
              Create workspace
            </Button>
            <Button variant="ghost" onPress={() => set(startForm, null)}>
              Cancel
            </Button>
          </Row>
        </Stack>
      )}
    </Card>
  )
}

function Discussion({ item }: { item: WorkItemDetail }) {
  const draft = read(commentDraft)
  return (
    <Card title={`Discussion${item.commentCount ? ` (${item.commentCount})` : ''}`}>
      <Stack gap="md">
        <Stack gap="xs">
          <Textarea
            label="Comment"
            labelHidden
            rows={3}
            placeholder="Add a comment"
            value={draft}
            onChange={(text) => set(commentDraft, text)}
          />
          <Row>
            <Button size="sm" disabled={read(busy) || !draft.trim()} onPress={addComment}>
              Comment
            </Button>
          </Row>
          <NoteCallout id="comment" />
        </Stack>
        {item.commentsError ? <Callout tone="warning">Comments could not be loaded: {item.commentsError}</Callout> : null}
        {item.comments.map((c) => (
          <Box key={c.id} border radius="md" padding="sm" gap="xs">
            <Row gap="sm" align="center">
              <Text weight="semibold" size="sm">
                {c.author}
              </Text>
              {Number.isFinite(Date.parse(c.date)) ? <RelativeTime muted at={Date.parse(c.date)} /> : null}
            </Row>
            <Markdown content={c.markdown} />
          </Box>
        ))}
        {item.commentCount > item.comments.length ? (
          <Text size="xs" muted>
            Showing the newest {item.comments.length} of {item.commentCount} comments.
          </Text>
        ) : null}
      </Stack>
    </Card>
  )
}

function Detail() {
  const item = read(detail)
  const back = (
    <Button variant="ghost" size="sm" onPress={closeItem}>
      ← Work items
    </Button>
  )
  if (!item)
    return (
      <Stack gap="md">
        <Row>{back}</Row>
        {read(notes).detail ? <NoteCallout id="detail" /> : <Skeleton lines={8} label="Loading work item" />}
      </Stack>
    )
  const connection = (read(connections) ?? []).find((c) => c.id === item.connectionId)?.name ?? ''
  const changed = Date.parse(item.changedDate)
  const workspaceId = item.workspaceId
  return (
    <Stack gap="md">
      <Row justify="between" align="center" wrap gap="xs">
        {back}
        <Button variant="ghost" size="sm" icon="open-external" onPress={() => shell.openExternal(item.url)}>
          Open in Azure DevOps
        </Button>
      </Row>
      <NoteCallout id="detail" />
      <Stack gap="sm">
        <Row gap="xs" align="center" wrap>
          <Badge tone={item.type === 'Bug' ? 'danger' : 'neutral'}>{item.type}</Badge>
          <Text muted size="sm">
            #{item.id} · {[connection, item.project].filter(Boolean).join(' / ')}
          </Text>
        </Row>
        <Heading level={1}>{item.title}</Heading>
        <Row gap="sm" align="center" wrap>
          <Badge tone={stateTone(item.state)}>{item.state}</Badge>
          {item.reason ? (
            <Text muted size="sm">
              {item.reason}
            </Text>
          ) : null}
          <Text size="sm">{item.assignedTo || 'Unassigned'}</Text>
          {Number.isFinite(changed) ? (
            <Text muted size="sm">
              changed <RelativeTime at={changed} />
            </Text>
          ) : null}
        </Row>
        {item.tags.length ? (
          <Row gap="xs" wrap>
            {item.tags.map((tag) => (
              <Badge key={tag}>{tag}</Badge>
            ))}
          </Row>
        ) : null}
      </Stack>
      <Row gap="xs" wrap>
        {workspaceId ? (
          <Button icon="folder" onPress={() => openWorkspace(workspaceId)}>
            Open workspace
          </Button>
        ) : null}
        {read(startForm) ? null : (
          <Button variant={workspaceId ? 'outline' : 'solid'} icon="play" onPress={() => openStart(item)}>
            {workspaceId ? 'Start another workspace' : 'Start workspace'}
          </Button>
        )}
      </Row>
      <StartWorkspace item={item} />
      <NoteCallout id="start" />
      {item.sections.length === 0 ? (
        <Card title="Description">
          <Text muted>No description.</Text>
        </Card>
      ) : null}
      {item.sections.map((section) => (
        <Card key={section.title} title={section.title}>
          <Markdown content={section.markdown} />
        </Card>
      ))}
      {item.related.length ? (
        <Card title="Related work">
          <List label="Related work">
            {item.related.map((r) => (
              <ListItem
                key={`${r.relation}:${r.id}`}
                icon={r.type === 'Bug' ? 'bug' : 'file-text'}
                title={`#${r.id} ${r.title}`}
                description={`${r.relation} · ${r.type} · ${r.state}`}
                onPress={() => openItem(item.connectionId, r.id)}
              />
            ))}
          </List>
        </Card>
      ) : null}
      {item.links.length ? (
        <Card title="Development and links">
          <Stack gap="xs">
            {item.links.map((link, index) => (
              <Row key={index} gap="sm" align="center">
                <Text muted size="sm">
                  {link.label}
                </Text>
                <Text size="sm" truncate>
                  {link.url ? <Link href={link.url}>{link.text}</Link> : link.text}
                </Text>
              </Row>
            ))}
          </Stack>
        </Card>
      ) : null}
      <Card title="Details">
        <KeyValue
          items={[
            { label: 'Area', value: item.areaPath },
            { label: 'Iteration', value: item.iterationPath },
            ...item.fields
          ]}
        />
      </Card>
      <Discussion item={item} />
    </Stack>
  )
}

function WorkItems() {
  const list = read(connections)
  const all = read(results)
  const f = read(filter)
  if (read(selected)) return <Detail />
  if (list && list.length === 0)
    return (
      <EmptyState icon="plug" title="No connections" description="Add an Azure DevOps organization and a personal access token.">
        <Button icon="add" onPress={() => (set(view, 'connections'), set(draft, { name: '', organizationUrl: '', savedQueryId: '', token: '' }))}>
          Add connection
        </Button>
      </EmptyState>
    )
  if (!all) return <Spinner label="Loading work items" />

  const names = Object.fromEntries(all.map((r) => [r.connectionId, r.name]))
  const shown = all.filter((r) => f.connection === ALL || r.connectionId === f.connection)
  const items = shown.flatMap((r) => r.items)
  const search = f.search.trim().toLowerCase()
  const visible = items
    .filter((i) => f.type === ALL || i.type === f.type)
    .filter((i) => f.state === ALL || i.state === f.state)
    .filter((i) => !search || String(i.id).includes(search) || i.title.toLowerCase().includes(search))
    .sort((a, b) => b.changedDate.localeCompare(a.changedDate))
  const distinct = (key: 'type' | 'state') => [...new Set(items.map((i) => i[key]))].sort()
  const setFilter = (patch: Partial<typeof f>) => update(filter, (x) => ({ ...x, ...patch }))

  return (
    <Stack gap="sm">
      <Input label="Search" labelHidden type="search" placeholder="Search title or id" value={f.search} onChange={(search) => setFilter({ search })} />
      <Row gap="xs" wrap>
        <Select
          label="Connection"
          labelHidden
          value={f.connection}
          options={[{ value: ALL, label: 'All connections' }, ...all.map((r) => ({ value: r.connectionId, label: r.name }))]}
          onChange={(connection) => setFilter({ connection })}
        />
        <Select label="Type" labelHidden value={f.type} options={options('All types', distinct('type'))} onChange={(type) => setFilter({ type })} />
        <Select label="State" labelHidden value={f.state} options={options('All states', distinct('state'))} onChange={(state) => setFilter({ state })} />
      </Row>
      {shown
        .filter((r) => r.error)
        .map((r) => (
          <Callout key={r.connectionId} tone="danger" title={r.name}>
            {r.error}
          </Callout>
        ))}
      {visible.length === 0 ? (
        <EmptyState icon="check" title="No work items" description={items.length ? 'Nothing matches the filters.' : 'Nothing assigned to you is open.'} />
      ) : (
        <List label="Work items">
          {visible.map((i) => (
            <ListItem
              key={`${i.connectionId}:${i.id}`}
              icon={i.workspaceId ? 'link' : i.type === 'Bug' ? 'bug' : 'file-text'}
              title={`#${i.id} ${i.title}`}
              description={`${i.type} · ${i.state} · ${names[i.connectionId] ?? ''}`}
              onPress={() => openItem(i.connectionId, i.id)}
            />
          ))}
        </List>
      )}
      {visible.length ? (
        <Text size="xs" muted>
          {visible.length} of {items.length} items
        </Text>
      ) : null}
    </Stack>
  )
}

export default function Panel() {
  const onConnections = read(view) === 'connections'
  return (
    <Stack gap="md">
      <Row justify="between">
        <Heading>{onConnections ? 'Connections' : 'Azure Boards'}</Heading>
        <Row gap="xs">
          <IconButton icon="refresh" label="Refresh" disabled={read(loading)} onPress={refresh} />
          <IconButton
            icon="settings"
            label={onConnections ? 'Work items' : 'Connections'}
            variant={onConnections ? 'solid' : 'ghost'}
            onPress={() => set(view, onConnections ? 'items' : 'connections')}
          />
        </Row>
      </Row>
      <NoteCallout id="list" />
      {onConnections ? <Connections /> : <WorkItems />}
    </Stack>
  )
}
