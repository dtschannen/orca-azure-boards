// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses. The worker is
// stubbed with mockHost `requests`.
import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import type { Comment, ConnectionResult, ConnectionView, WorkItem, WorkItemDetail } from './protocol'
import * as panel from './panel'

const conns: ConnectionView[] = [
  { id: 'c1', name: 'Internal', organizationUrl: 'https://dev.azure.com/contoso', hasToken: true },
  { id: 'c2', name: 'Client A', organizationUrl: 'https://dev.azure.com/client-a', hasToken: true }
]

function item(connectionId: string, id: number, extra: Partial<WorkItem> = {}): WorkItem {
  return {
    connectionId, id, title: `Item ${id}`, type: 'Task', state: 'Active', assignedTo: 'Dana', project: 'Web',
    areaPath: 'Web\\Team', iterationPath: 'Web\\Sprint 1', changedDate: `2026-12-0${id}T00:00:00Z`,
    url: `https://dev.azure.com/x/Web/_workitems/edit/${id}`, ...extra
  }
}

function detailOf(base: WorkItem, extra: Partial<WorkItemDetail> = {}): WorkItemDetail {
  return {
    ...base, reason: 'Approved', tags: ['crm'], fields: [{ label: 'Priority', value: '2' }],
    sections: [{ title: 'Description', markdown: `Details of **${base.id}**` }], related: [], links: [], comments: [], commentCount: 0, ...extra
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

test('detail: shows every part, opens Azure DevOps, starts a workspace, then offers to open it', async () => {
  const started: unknown[] = []
  const opened: unknown[] = []
  const host = mockHost({
    results: { 'shell.openExternal': { opened: true } },
    requests: {
      'connections.list': () => ({ connections: conns }),
      'workItems.list': () => ({ results: [{ connectionId: 'c1', name: 'Internal', items: [item('c1', 5)] }] }),
      'workItems.get': ({ id }) => ({
        item: detailOf(item('c1', id), {
          related: id === 5 ? [{ relation: 'Parent', id: 3, title: 'Epic', type: 'Epic', state: 'New' }] : [],
          links: [{ label: 'Pull request', text: '!12', url: 'https://dev.azure.com/x/p/_git/r/pullrequest/12' }]
        })
      }),
      'start.options': () => ({ projects: [{ id: 'p1', name: 'web', hostId: 'local' }, { id: 'p2', name: 'api', hostId: 'local' }], projectId: 'p2', agent: 'claude' }),
      'workspace.start': (input) => (started.push(input), { workspaceId: 'ws-5' }),
      'workspace.open': (input) => (opened.push(input), { opened: true as const })
    }
  })
  view = await mount(panel, { host })
  await view.press({ testId: 'c1:5' })
  assert.deepEqual(view.findAll({ type: 'Markdown' }).map((n) => n.props.content), ['Details of **5**'])
  assert.deepEqual(view.findAll({ type: 'Card' }).map((n) => n.props.title), ['Description', 'Related work', 'Development and links', 'Details', 'Discussion'])
  assert.deepEqual(view.find({ type: 'KeyValue' })?.props.items, [
    { label: 'Area', value: 'Web\\Team' },
    { label: 'Iteration', value: 'Web\\Sprint 1' },
    { label: 'Priority', value: '2' }
  ])
  await view.press({ text: 'Open in Azure DevOps' })
  assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: 'https://dev.azure.com/x/Web/_workitems/edit/5' }])

  await view.press({ text: 'Start workspace' })
  assert.equal(view.valueOf({ label: 'Orca project' }), 'p2')
  await view.press({ text: 'Create workspace' })
  assert.deepEqual(started, [{ connectionId: 'c1', workItemId: 5, projectId: 'p2' }])
  await view.press({ text: 'Open workspace' })
  assert.deepEqual(opened, [{ workspaceId: 'ws-5' }])

  // A related item opens in the same view; back returns to the list.
  await view.press({ testId: 'Parent:3' })
  assert.ok(view.find({ type: 'Heading', text: 'Item 3' }))
  await view.press({ text: '← Work items' })
  assert.ok(view.find({ type: 'List', label: 'Work items' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.deepEqual(view.refusals, [])
})

test('discussion: lists comments and adds one; a refused comment keeps the draft', async () => {
  const sent: unknown[] = []
  let refuse = true
  const first: Comment = { id: 1, author: 'Sam', date: '2026-12-01T00:00:00Z', markdown: 'Looks **good**' }
  const host = mockHost({
    requests: {
      'connections.list': () => ({ connections: conns }),
      'workItems.list': () => ({ results: [{ connectionId: 'c1', name: 'Internal', items: [item('c1', 5)] }] }),
      'workItems.get': () => ({ item: detailOf(item('c1', 5), { comments: [first], commentCount: 1 }) }),
      'comments.add': (input) => {
        if (refuse) throw new Error('The token needs the Work Items (Read & write) scope.')
        sent.push(input)
        return { comment: { id: 2, author: 'Dana', date: '2026-12-02T00:00:00Z', markdown: input.text } }
      }
    }
  })
  view = await mount(panel, { host })
  await view.press({ testId: 'c1:5' })
  assert.ok(view.findAll({ type: 'Card' }).some((n) => n.props.title === 'Discussion (1)'))
  assert.equal(view.find({ text: 'Comment' })?.props.disabled, true)
  await view.type({ label: 'Comment' }, 'On it')
  await view.press({ text: 'Comment' })
  assert.ok(view.find({ text: /Read & write/ }))
  assert.equal(view.valueOf({ label: 'Comment' }), 'On it')

  refuse = false
  await view.press({ text: 'Comment' })
  assert.deepEqual(sent, [{ connectionId: 'c1', id: 5, text: 'On it' }])
  assert.deepEqual(view.findAll({ type: 'Markdown' }).map((n) => n.props.content), ['Details of **5**', 'On it', 'Looks **good**'])
  assert.equal(view.valueOf({ label: 'Comment' }), '')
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
