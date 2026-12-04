/**
 * Project Notebook — agent tool definitions.
 *
 * Plain ToolDefinition objects, hand-built instead of `defineTool` from
 * '@deepseek-ai/dsh-tools': a locally linked bundle resolves bare imports
 * from its real path outside the profile, where no @deepseek-ai scope exists.
 * The tools registry accepts plain definitions (it checks name, the output
 * {schema, render} pair and timeoutMs only), so arg validation lives inline
 * in execute — for updates that is exactly model.js's validatePatch.
 *
 * Permission model: both tools act on the *caller's own* entry only. Neither
 * takes a target parameter, so a cross-session write is structurally
 * impossible from the agent side (DESIGN.md §3); the project owner's wider
 * edits go through the UI, not through these tools.
 */

import { NotebookError, NOTEBOOK_STATUSES, PATCHABLE_FIELDS } from './model.js'

const FIELD_LIST = PATCHABLE_FIELDS.join(', ')

function actorSessionIdOf(exec) {
  const id = exec?.agent?.session?.id
  if (typeof id !== 'string' || id === '') {
    throw new NotebookError(
      'notebook/session-required',
      'notebook tools require a running agent session; there is no caller session to write to',
    )
  }
  return id
}

const ROW_PROPERTIES = {
  sessionId: { type: 'string' },
  projectId: { type: 'string' },
  title: { type: 'string' },
  purpose: { type: 'string' },
  status: { type: 'string', enum: NOTEBOOK_STATUSES },
  progress: { type: 'string' },
  blockers: { type: 'string' },
  next: { type: 'string' },
  updatedAt: { type: 'string' },
  updatedBy: { type: 'string', enum: ['agent', 'user'] },
}

export function notebookGetTool(service) {
  return {
    name: 'notebook_get',
    description:
      'Read your own Project Notebook entry: the persistent record of your goal, status, progress, blockers and next step that the project owner sees in the Notebook panel. Returns null when you have never written one.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: {
        oneOf: [
          { type: 'null' },
          { type: 'object', properties: ROW_PROPERTIES, additionalProperties: false },
        ],
      },
      render: (_args, value) => [{ type: 'text', text: value === null ? 'null' : JSON.stringify(value) }],
    },
    async execute(_args, exec) {
      // Fork inheritance (ticket 04): an unwritten fork reads its parent's
      // entry; the row's sessionId differing from the caller's signals it.
      return (await service.resolveRow(actorSessionIdOf(exec)))?.row ?? null
    },
  }
}

export function notebookUpdateTool(service) {  const properties = {}
  for (const field of PATCHABLE_FIELDS) {
    properties[field] = field === 'status'
      ? { type: 'string', enum: NOTEBOOK_STATUSES, description: "Lifecycle state: 'active' while working, 'blocked' when waiting on something, 'done' when finished, 'idle' otherwise." }
      : { type: 'string' }
  }
  properties.title.description = 'Short human-readable label for this session, a few words.'
  properties.purpose.description = 'What this session is trying to achieve — the goal in one or two sentences.'
  properties.progress.description = 'What has been accomplished so far; keep it current.'
  properties.blockers.description = "What is blocking progress, if anything. Clear it by writing ''."
  properties.next.description = 'The very next step you plan to take.'

  return {
    name: 'notebook_update',
    description:
      `Update your own Project Notebook entry, the status card the project owner watches in the Notebook panel. ` +
      `Pass only the fields you want to change: ${FIELD_LIST}. ` +
      `Write when your goal changes, when you make meaningful progress, when you get blocked, and when you finish. ` +
      `This tool always writes the entry of the session that calls it; you cannot write another session's entry.`,
    parameters: { type: 'object', properties, required: [], additionalProperties: false },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      // validatePatch (inside writeRow) is the arg validation: it rejects
      // unknown keys, non-strings and bad status values with NotebookError.
      const row = await service.writeRow(actorSessionIdOf(exec), args, 'agent')
      return `Notebook entry updated (${row.updatedAt}): status=${row.status}` +
        (row.title === '' ? '' : ` title=${JSON.stringify(row.title)}`)
    },
  }
}

export function notebookListTool(service) {
  return {
    name: 'notebook_list',
    description:
      'List every Project Notebook entry in your project (the workspace of your current working directory), ' +
      'latest write first. Each entry carries its session id and title so you can match a session by name. ' +
      'Sessions that never wrote an entry are not included. Entries of deleted sessions stay included, ' +
      'flagged orphan: true; archived sessions are flagged archived: true. Read-only.',
    parameters: {
      type: 'object',
      properties: {
        project_id: {
          type: 'string',
          description: 'Workspace id to read instead of your own project. Rarely needed; omit for the default.',
        },
      },
      required: [],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          entries: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                ...ROW_PROPERTIES,
                // ticket 05: entries of deleted sessions stay readable,
                // flagged so the agent knows the owning session is gone.
                orphan: { type: 'boolean' },
                // ticket 07: archived sessions keep their entries too.
                archived: { type: 'boolean' },
              },
              additionalProperties: false,
            },
          },
        },
        required: ['projectId', 'entries'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      const actor = actorSessionIdOf(exec)
      const projectId = typeof args?.project_id === 'string' && args.project_id !== ''
        ? args.project_id
        : await service.projectOf(actor)
      if (projectId === undefined) {
        throw new NotebookError(
          'notebook/project-unknown',
          'this session does not belong to a workspace, so there is no project to list',
        )
      }
      const view = await service.projectView(projectId)
      const entries = view.items
        .filter((item) => item.entry !== null && item.inheritedFrom === null)
        .map((item) => ({ ...item.entry, orphan: item.orphan === true, archived: item.archived === true }))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      return { projectId, entries }
    },
  }
}
