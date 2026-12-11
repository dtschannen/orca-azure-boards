// No build step: Orca strips the types and compiles the JSX when the panel loads. The panel has no
// network: every Azure DevOps call goes through the worker (src/worker.ts).
import {
  atom,
  Button,
  Callout,
  Card,
  EmptyState,
  Heading,
  IconButton,
  Input,
  KeyValue,
  List,
  ListItem,
  plugin,
  read,
  Row,
  Select,
  set,
  shell,
  Spinner,
  Stack,
  Text,
  update,
  type PanelContext
} from 'orca'
import type { ConnectionResult, ConnectionView, OrcaProject, WorkItem } from './protocol'

const ALL = '*'

type Draft = { id?: string; name: string; organizationUrl: string; savedQueryId: string; token: string }
type StartForm = { item: WorkItem; projects: OrcaProject[]; projectId: string; agent: string }
type Note = { tone: 'success' | 'danger'; text: string }

const view = atom<'items' | 'connections'>('view', 'items')
const connections = atom<ConnectionView[] | null>(null)
const results = atom<ConnectionResult[] | null>(null)
const loading = atom(false)
const filter = atom('filter', { connection: ALL, type: ALL, state: ALL, search: '' }, { persist: 'plugin' })
const selected = atom<{ connectionId: string; id: number } | null>(null)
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

async function refresh(): Promise<void> {
  set(loading, true)
  note('list', null)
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

function Detail({ item, connectionName }: { item: WorkItem; connectionName: string }) {
  const form = read(startForm)
  const workspaceId = item.workspaceId
  return (
    <Stack gap="md">
      <Row>
        <Button variant="ghost" size="sm" icon="collapse" onPress={() => (set(selected, null), set(startForm, null), note('start', null))}>
          Back
        </Button>
      </Row>
      <Heading level={2}>
        #{item.id} {item.title}
      </Heading>
      <KeyValue
        items={[
          { label: 'Type', value: item.type },
          { label: 'State', value: item.state },
          { label: 'Assigned to', value: item.assignedTo || 'Unassigned' },
          { label: 'Connection', value: connectionName },
          { label: 'Area', value: item.areaPath },
          { label: 'Iteration', value: item.iterationPath }
        ]}
      />
      <Row gap="xs" wrap>
        <Button variant="outline" icon="open-external" onPress={() => shell.openExternal(item.url)}>
          Open in Azure DevOps
        </Button>
        {workspaceId ? (
          <Button icon="folder" onPress={() => openWorkspace(workspaceId)}>
            Open workspace
          </Button>
        ) : null}
        {form ? null : (
          <Button variant={workspaceId ? 'ghost' : 'solid'} icon="play" onPress={() => openStart(item)}>
            {workspaceId ? 'Start another workspace' : 'Start workspace'}
          </Button>
        )}
      </Row>
      {form ? (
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
                Agent: {form.agent} (change it in Settings → Plugins → Azure Boards).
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
      ) : null}
      <NoteCallout id="start" />
      <Text weight="semibold">Description</Text>
      <Text muted={!item.description}>{item.description || 'No description.'}</Text>
    </Stack>
  )
}

function WorkItems() {
  const list = read(connections)
  const all = read(results)
  const f = read(filter)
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
  const sel = read(selected)
  const current = sel && all.flatMap((r) => r.items).find((i) => i.connectionId === sel.connectionId && i.id === sel.id)
  if (current) return <Detail item={current} connectionName={names[current.connectionId] ?? ''} />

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
              onPress={() => set(selected, { connectionId: i.connectionId, id: i.id })}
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
