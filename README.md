# Azure Boards for Orca

An [Orca](https://github.com/stablyai/orca) plugin that brings Azure DevOps Boards work items
(User Stories, Tasks, Bugs, …) into Orca, so you can start a workspace and an agent from a work
item instead of copying ids and titles from the browser.

It is built for people who work across **several Azure DevOps organizations and tenants**: an
internal board plus boards on client tenants, each with its own login.

> Status: v0.1 in development. Connections with a PAT, work items from several organizations,
> a detail view and "Start workspace" work; not released yet (install from Git, see below).

## Why a plugin and not the Tasks page

Orca's Tasks page lists only its built-in trackers (GitHub, GitLab, Linear, Jira). Plugins cannot
add a task source yet: `contributes.taskSources` is reserved
([stablyai/orca#26281](https://github.com/stablyai/orca/issues/26281)). Until it ships, this plugin
shows work items in its own right-sidebar panel. When task sources land, listing, detail and
"start workspace" move to the Tasks page.

Related upstream work: [#11125](https://github.com/stablyai/orca/issues/11125),
[#13333](https://github.com/stablyai/orca/issues/13333) and the native implementation in
[#36252](https://github.com/stablyai/orca/pull/36252).

## Features

**v0.1**

- Connections: any number of `{ name, organization URL, saved query }` entries (for example
  "Internal", "Client A"), on dev.azure.com or Azure DevOps Server 2022 and later. Add, edit,
  delete and "Test connection" (shows who the token signs in as, or the error).
- Auth: a personal access token (PAT) per organization, with *Work Items (Read)* scope at least;
  *Work Items (Read & write)* to add comments.
  It is kept in Orca's encrypted plugin secrets (`secrets:own`), never in settings or storage,
  and only the worker reads it.
- Panel: work items from all connections, or one: open items assigned to you (state not Closed
  or Removed, newest change first), or a saved query per connection. Filter by connection, type
  and state, and search by title or id. A connection that fails shows its error above the list
  and does not hide the others.
- Detail view: type, state, reason, assignee and tags; description, repro steps, acceptance
  criteria and other rich text with its formatting (headings, lists, tables, links, code); related
  work items (press one to open it); pull requests, commits, branches, builds, links and
  attachments; every other field, custom ones included; and "Open in Azure DevOps". Images in a
  description show as a note, since a panel cannot load Azure DevOps attachments.
- Discussion: the newest 50 comments, and a box to add one.
- Start workspace: pick an Orca project (remembered per Azure DevOps project); the plugin creates
  a workspace named `ab-<id>-<title>` and starts the agent from Settings with the work item in
  the prompt, marked as untrusted task data. It keeps its own work item ↔ workspace link list
  (Orca links workspaces only to its built-in trackers) and shows "Open workspace" for linked
  items.

**Later**

- Entra ID sign-in through the Azure CLI (`az account get-access-token`), with a separate
  `AZURE_CONFIG_DIR` per connection so internal and client tenants never mix. For tenants that
  block PATs.
- More writes: change state, edit fields, link the pull request.
- Move to the Tasks page once `contributes.taskSources` exists.

## Setup

1. Install: `orca plugin install dtschannen/orca-azure-boards --json` (or `orca plugin dev watch .`
   from a clone) and approve the access it asks for.
2. In Azure DevOps, create a personal access token (User settings → Personal access tokens) with
   the scope **Work Items (Read)**, or **Work Items (Read & write)** if you want to add comments
   from Orca. For several organizations, create one per organization, or
   one for "All accessible organizations" in the same tenant.
3. Open the **Azure Boards** panel in Orca's right sidebar → *Add connection*: a name, the
   organization URL (`https://dev.azure.com/<org>`, or `https://<server>/<collection>` for Azure
   DevOps Server) and the token. Optionally a saved query id (the GUID in the query's URL) to
   list that query instead of your assigned items. Press *Test connection*.
4. Settings → Plugins → Azure Boards → **Agent**: the agent "Start workspace" launches
   (default `claude`).

Screenshots will follow.

## How it works

- `src/worker.ts`: the plugin's Node worker (`trusted-worker`). It holds the connections, reads
  tokens from plugin secrets and calls the Azure DevOps REST API. Panels never see a token.
- `src/panel.tsx`: a components panel; it asks the worker with `plugin.request`.
- `src/protocol.ts`: the typed panel ↔ worker contract.

No build step: Orca transpiles `.ts`/`.tsx` when it loads them.

## Develop

Needs Orca ≥ 1.4.259 with plugins turned on (Settings → Plugins).

```sh
orca plugin types .            # writes .orca/types (git-ignored) for the editor and tsc
orca plugin validate . --json
orca plugin test . --json      # src/*.test.ts(x) with orca/testing
orca plugin check . --json     # renders the panel with the worker in each src/panel.check.ts scenario
orca plugin dev watch . --check --json   # loads this folder into Orca; save to reload, Ctrl-C to unload
npx tsc -p .                   # type-check (transpiling never does)
```

The first load asks for approval of the plugin's access; Orca prints what it would grant.

## Release checklist

Orca has no publish command; a release is a Git tag. The repository owner becomes the publisher,
so it installs as `dtschannen.azure-boards`.

1. `orca plugin validate .` exits 0; `orca plugin inspect . --json` shows only the access needed.
2. Raise `engines.orca` to the newest `Since` of any manifest field or host method used
   (`workspace:create` needs `>=1.4.259`).
3. Set `version` in `orca-plugin.json`, commit, then
   `git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z`.
4. To list it in Orca's plugin directory: `gh repo edit dtschannen/orca-azure-boards --add-topic orca-plugin`,
   then check https://www.onorca.dev/plugins/dtschannen/orca-azure-boards.
5. Optional for the plugin page: `icon` (square PNG/WEBP ≥128 px), `cover`, `screenshots` in the manifest.

Install from Git meanwhile: `orca plugin install dtschannen/orca-azure-boards --json`.

## License

MIT
