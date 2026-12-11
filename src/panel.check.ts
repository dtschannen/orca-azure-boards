// `orca plugin check` renders the panel once per scenario, with the worker on a fresh host.
// Scenarios with items stub the worker's network-backed requests, so check never calls Azure DevOps.
import { defineCheck } from 'orca/testing'
import type { ConnectionResult, WorkItem } from './protocol'

const connections = [
  { id: 'c1', name: 'Internal', organizationUrl: 'https://dev.azure.com/contoso', hasToken: true },
  { id: 'c2', name: 'Client A', organizationUrl: 'https://dev.azure.com/client-a', hasToken: true }
]

function item(connectionId: string, id: number, title: string, type: string, state: string): WorkItem {
  return {
    connectionId, id, title, type, state, assignedTo: 'Dana', project: 'Web', areaPath: 'Web', iterationPath: 'Web\\Sprint 4',
    changedDate: `2026-12-${10 - (id % 9)}T09:00:00Z`, description: '', url: `https://dev.azure.com/contoso/Web/_workitems/edit/${id}`
  }
}

const both: ConnectionResult[] = [
  { connectionId: 'c1', name: 'Internal', items: [item('c1', 1201, 'Sign-in page times out on slow networks', 'Bug', 'Active'), item('c1', 1188, 'Export invoices as CSV', 'User Story', 'New')] },
  { connectionId: 'c2', name: 'Client A', items: [item('c2', 87, 'Update the onboarding checklist', 'Task', 'Active')] }
]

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
  empty: {
    requests: {
      'connections.list': () => ({ connections: [connections[0]] }),
      'workItems.list': () => ({ results: [{ connectionId: 'c1', name: 'Internal', items: [] }] })
    }
  }
})
