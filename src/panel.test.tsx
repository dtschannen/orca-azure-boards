// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses. The worker is
// stubbed with mockHost `requests`.
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import type { ConnectionResult, ConnectionView, WorkItem } from './protocol'
import * as panel from './panel'

const conns: ConnectionView[] = [
  { id: 'c1', name: 'Internal', organizationUrl: 'https://dev.azure.com/contoso', hasToken: true },
  { id: 'c2', name: 'Client A', organizationUrl: 'https://dev.azure.com/client-a', hasToken: true }
]

function item(connectionId: string, id: number, extra: Partial<WorkItem> = {}): WorkItem {
  return {
    connectionId, id, title: `Item ${id}`, type: 'Task', state: 'Active', assignedTo: 'Dana', project: 'Web',
    areaPath: 'Web\\Team', iterationPath: 'Web\\Sprint 1', changedDate: `2026-12-0${id}T00:00:00Z`,
    description: `Details of ${id}`, url: `https://dev.azure.com/x/Web/_workitems/edit/${id}`, ...extra
  }
}

let view: TestPanel | undefined
afterEach(() => view?.unmount())

test('no connections: offers to add one, and saves it', async () => {
  let saved: unknown
  const host = mockHost({
    requests: {
      'connections.list': () => ({ connections: saved ? [conns[0]] : [] }),
      'connections.save': (input) => ((saved = input), { connection: conns[0] }),
      'workItems.list': () => ({ results: [{ connectionId: 'c1', name: 'Internal', items: [] }] })
    }
  })
  view = await mount(panel, { host })
  assert.match(view.summary().join(" "), /No connections/)
  await view.press({ text: 'Add connection' })
  await view.type({ label: 'Name' }, 'Internal')
  await view.type({ label: 'Organization URL' }, 'https://dev.azure.com/contoso')
  await view.type({ label: 'Personal access token' }, 'secret-from-user')
  await view.press({ text: 'Save' })
  assert.deepEqual(saved, { name: 'Internal', organizationUrl: 'https://dev.azure.com/contoso', savedQueryId: '', token: 'secret-from-user' })
  assert.equal(view.find({ label: 'Name' }), null)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})

test('lists items across connections, shows a failing one, filters and searches', async () => {
  const results: ConnectionResult[] = [
    { connectionId: 'c1', name: 'Internal', items: [item('c1', 1), item('c1', 2, { type: 'Bug', state: 'New' })] },
    { connectionId: 'c2', name: 'Client A', items: [], error: 'Azure DevOps refused the token (401).' }
  ]
  const host = mockHost({ requests: { 'connections.list': () => ({ connections: conns }), 'workItems.list': () => ({ results }) } })
  view = await mount(panel, { host })
  assert.ok(view.find({ text: /refused the token/ }))
  assert.deepEqual(view.findAll({ type: 'ListItem' }).map((n) => n.props.title), ['#2 Item 2', '#1 Item 1'])

  await view.select({ label: 'Type' }, 'Bug')
  assert.deepEqual(view.findAll({ type: 'ListItem' }).map((n) => n.props.title), ['#2 Item 2'])
  await view.select({ label: 'Type' }, '*')
  await view.type({ label: 'Search' }, 'item 1')
  assert.deepEqual(view.findAll({ type: 'ListItem' }).map((n) => n.props.title), ['#1 Item 1'])
  await view.type({ label: 'Search' }, 'nothing', { replace: true })
  assert.match(view.summary().join(" "), /No work items/)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})

test('detail: opens Azure DevOps, starts a workspace, then offers to open it', async () => {
  const started: unknown[] = []
  const opened: unknown[] = []
  const host = mockHost({
    results: { 'shell.openExternal': { opened: true } },
    requests: {
      'connections.list': () => ({ connections: conns }),
      'workItems.list': () => ({ results: [{ connectionId: 'c1', name: 'Internal', items: [item('c1', 5)] }] }),
      'start.options': () => ({ projects: [{ id: 'p1', name: 'web', hostId: 'local' }, { id: 'p2', name: 'api', hostId: 'local' }], projectId: 'p2', agent: 'claude' }),
      'workspace.start': (input) => (started.push(input), { workspaceId: 'ws-5' }),
      'workspace.open': (input) => (opened.push(input), { opened: true as const })
    }
  })
  view = await mount(panel, { host })
  await view.press({ testId: 'c1:5' })
  assert.ok(view.find({ text: 'Details of 5' }))
  await view.press({ text: 'Open in Azure DevOps' })
  assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: 'https://dev.azure.com/x/Web/_workitems/edit/5' }])

  await view.press({ text: 'Start workspace' })
  assert.equal(view.valueOf({ label: 'Orca project' }), 'p2')
  await view.press({ text: 'Create workspace' })
  assert.deepEqual(started, [{ connectionId: 'c1', workItemId: 5, projectId: 'p2' }])
  await view.press({ text: 'Open workspace' })
  assert.deepEqual(opened, [{ workspaceId: 'ws-5' }])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})

test('connections: test reports identity, delete needs a second press', async () => {
  const deleted: unknown[] = []
  const host = mockHost({
    requests: {
      'connections.list': () => ({ connections: deleted.length ? [conns[1]] : conns }),
      'workItems.list': () => ({ results: [] }),
      'connections.test': ({ id }) => (id === 'c1' ? { ok: true as const, user: 'Dana' } : { ok: false as const, error: 'Not found (404).' }),
      'connections.delete': (input) => (deleted.push(input), { ok: true as const })
    }
  })
  view = await mount(panel, { host })
  await view.press({ label: 'Connections' })
  await view.press({ text: 'Test connection' })
  assert.ok(view.find({ text: 'Signed in as Dana.' }))
  await view.press({ text: 'Delete' })
  assert.deepEqual(deleted, [])
  await view.press({ text: 'Confirm delete' })
  assert.deepEqual(deleted, [{ id: 'c1' }])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})
