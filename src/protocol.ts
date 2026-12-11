// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.

/** One Azure DevOps organization (dev.azure.com or Azure DevOps Server collection). Its PAT is
 *  kept apart, in plugin secrets; an `auth: 'pat' | 'azureCli'` field can be added later. */
export type Connection = {
  id: string
  name: string
  organizationUrl: string
  /** A saved query to run instead of "assigned to me". */
  savedQueryId?: string
}

export type ConnectionView = Connection & { hasToken: boolean }

export type WorkItem = {
  connectionId: string
  id: number
  title: string
  type: string
  state: string
  assignedTo: string
  project: string
  areaPath: string
  iterationPath: string
  /** ISO date of the last change. */
  changedDate: string
  /** Plain text, from the HTML description (or a bug's repro steps). */
  description: string
  url: string
  /** The Orca workspace started from this item, if any. */
  workspaceId?: string
}

/** One connection's answer: its items, or why it failed. */
export type ConnectionResult = {
  connectionId: string
  name: string
  items: WorkItem[]
  error?: string
}

export type OrcaProject = { id: string; name: string; hostId: string | null }

declare module 'orca' {
  interface PluginRequests {
    'connections.list': { output: { connections: ConnectionView[] } }
    /** Creates (no `id`) or updates a connection; an empty `token` keeps the stored one. */
    'connections.save': {
      input: {
        id?: string
        name: string
        organizationUrl: string
        savedQueryId?: string
        token?: string
      }
      output: { connection: ConnectionView }
    }
    'connections.delete': { input: { id: string }; output: { ok: true } }
    /** Signs in with the stored PAT and runs a one-item query. */
    'connections.test': {
      input: { id: string }
      output: { ok: true; user: string } | { ok: false; error: string }
    }
    /** All connections, or one; a failing connection reports its error beside the others. */
    'workItems.list': { input: { connectionId?: string }; output: { results: ConnectionResult[] } }
    /** Orca projects to start a workspace in, the one used last for this Azure DevOps project,
     *  and the agent from Settings. */
    'start.options': {
      input: { connectionId: string; project: string }
      output: { projects: OrcaProject[]; projectId?: string; agent: string }
    }
    'workspace.start': {
      input: { connectionId: string; workItemId: number; projectId: string }
      output: { workspaceId: string }
    }
    'workspace.open': { input: { workspaceId: string }; output: { opened: true } }
  }
}
