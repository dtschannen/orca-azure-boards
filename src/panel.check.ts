// `orca plugin check` renders the panel once per scenario, with the worker on a fresh host.
// Scenarios with items stub the worker's network-backed requests, so check never calls Azure DevOps.
import { defineCheck } from 'orca/testing'
import type { ConnectionResult, WorkItem, WorkItemDetail } from './protocol'

const connections = [
  { id: 'c1', name: 'Internal', organizationUrl: 'https://dev.azure.com/contoso', hasToken: true },
  { id: 'c2', name: 'Client A', organizationUrl: 'https://dev.azure.com/client-a', hasToken: true }
]

function item(connectionId: string, id: number, title: string, type: string, state: string): WorkItem {
  return {
    connectionId, id, title, type, state, assignedTo: 'Dana', project: 'Web', areaPath: 'Web', iterationPath: 'Web\\Sprint 4',
    changedDate: `2026-12-${10 - (id % 9)}T09:00:00Z`, url: `https://dev.azure.com/contoso/Web/_workitems/edit/${id}`
  }
}

const both: ConnectionResult[] = [
  { connectionId: 'c1', name: 'Internal', items: [item('c1', 1201, 'Sign-in page times out on slow networks', 'Bug', 'Active'), item('c1', 1188, 'Export invoices as CSV', 'User Story', 'New')] },
  { connectionId: 'c2', name: 'Client A', items: [item('c2', 87, 'Update the onboarding checklist', 'Task', 'Active')] }
]

const detail: WorkItemDetail = {
  ...both[0].items[0],
  reason: 'Approved',
  tags: ['sign-in', 'customer'],
  fields: [
    { label: 'Priority', value: '2' },
    { label: 'Severity', value: '2 - High' },
    { label: 'Created By', value: 'Sam Keller' }
  ],
  sections: [
    {
      title: 'Repro Steps',
      markdown: 'On a **slow network** the sign-in page never finishes.\n\n1. Throttle the network to 3G.\n2. Open `/login`.\n    - The spinner stays.\n\nSee the [runbook](<https://example.com/runbook>).'
    },
    { title: 'Acceptance Criteria', markdown: '| Network | Result |\n| --- | --- |\n| 3G | Page loads in 10 s |' }
  ],
  related: [{ relation: 'Parent', id: 1100, title: 'Sign-in reliability', type: 'Feature', state: 'Active' }],
  links: [
    { label: 'Pull request', text: '!431', url: 'https://dev.azure.com/contoso/Web/_git/web/pullrequest/431' },
    { label: 'Attachment', text: 'har-capture.zip' }
  ],
  comments: [
    { id: 2, author: 'Sam Keller', date: '2026-12-09T15:00:00Z', markdown: 'Reproduced on staging. The **token refresh** call times out.' },
    { id: 1, author: 'Dana', date: '2026-12-08T09:30:00Z', markdown: 'Can you attach a HAR file?' }
  ],
  commentCount: 2
}

export default defineCheck({
  noConnections: {},
  twoConnections: {
    requests: { 'connections.list': () => ({ connections }), 'workItems.list': () => ({ results: both }) }
  },
  oneFailing: {
    requests: {
      'connections.list': () => ({ connections }),
      'workItems.list': () => ({
        results: [both[0], { connectionId: 'c2', name: 'Client A', items: [], error: 'Azure DevOps refused the token (401). Check that the PAT is valid and not expired.' }]
      })
    }
  },
  detail: {
    persisted: { plugin: { selected: { connectionId: 'c1', id: 1201 } } },
    requests: {
      'connections.list': () => ({ connections }),
      'workItems.list': () => ({ results: both }),
      'workItems.get': () => ({ item: detail })
    }
  },
  empty: {
    requests: {
      'connections.list': () => ({ connections: [connections[0]] }),
      'workItems.list': () => ({ results: [{ connectionId: 'c1', name: 'Internal', items: [] }] })
    }
  }
})
