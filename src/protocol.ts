// The panel <-> worker contract, declared once: src/panel.ts and src/worker.ts both read it.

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

/** How Azure DevOps draws an item, from the project's process; absent when it cannot be read. */
export type Look = {
  /** Six hex digits, without `#`. */
  typeColor?: string
  /** Key into the `icons` a response carries. */
  typeIcon?: string
  stateColor?: string
}

export type WorkItem = Look & {
  connectionId: string
  id: number
  title: string
  type: string
  state: string
  assignedTo: string
  /** Address of the person's picture in the organization; the panel loads it with `image.get`. */
  assignedToAvatar?: string
  project: string
  areaPath: string
  iterationPath: string
  /** ISO date of the last change. */
  changedDate: string
  url: string
  /** The Orca workspace started from this item, if any. */
  workspaceId?: string
}

export type Comment = { id: number; author: string; avatar?: string; date: string; markdown: string }

/** A pull request, commit, branch, build, hyperlink or attachment on a work item. */
export type WorkItemLink = { label: string; text: string; url?: string }

/** Everything the detail view shows; rich text arrives as Markdown. */
export type WorkItemDetail = WorkItem & {
  reason: string
  tags: string[]
  /** Every other field with a short value, custom fields included. */
  fields: { label: string; value: string }[]
  /** Description, repro steps, acceptance criteria and other long text fields. */
  sections: { title: string; markdown: string }[]
  related: (Look & { relation: string; id: number; title: string; type: string; state: string })[]
  links: WorkItemLink[]
  /** Newest first, at most 50. */
  comments: Comment[]
  commentCount: number
  commentsError?: string
}

/** One connection's answer: its items, or why it failed. */
export type ConnectionResult = {
  connectionId: string
  name: string
  items: WorkItem[]
  error?: string
}

/** Work item type icons as `data:image/svg+xml` URLs, by `Look.typeIcon`. */
export type Icons = Record<string, string>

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
    'workItems.list': {
      input: { connectionId?: string }
      output: { results: ConnectionResult[]; icons: Icons }
    }
    'workItems.get': {
      input: { connectionId: string; id: number }
      output: { item: WorkItemDetail; icons: Icons }
    }
    /** Posts a comment to the work item's discussion; needs a token with Work Items (Read & write). */
    'comments.add': {
      input: { connectionId: string; id: number; text: string }
      output: { comment: Comment }
    }
    /** An attachment picture or a person's picture from the connection's organization, as a
     *  `data:` URL: the panel has no network. Empty when it is not a picture, too large, or not
     *  the organization's. */
    'image.get': { input: { connectionId: string; url: string }; output: { src?: string } }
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
