/**
 * Seam tests for the Project Notebook host half (ticket 01).
 *
 * The seam is the NotebookService public interface plus the tool `execute`
 * entries; every platform service (storageDomain, sessions, workingDirectory,
 * workspaceRegistry) is faked at the boundary. Plain `node --test`, no deps.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { NotebookError, emptyRow, parseRow, validatePatch } from '../plugin/src/model.js'
import { registerPromptConvention } from '../plugin/src/prompt.js'
import { NOTEBOOK_DOMAIN_SPEC, NotebookService } from '../plugin/src/service.js'
import { notebookGetTool, notebookListTool, notebookUpdateTool } from '../plugin/src/tools.js'

/** Minimal in-memory stand-in for the storage domain table. */
function fakeTable() {
  const store = new Map()
  return {
    store,
    get: (key) => store.get(key),
    entries: () => store.entries(),
    async put(key, value) { store.set(key, value) },
    async delete(key) { return store.delete(key) },
  }
}

/**
 * Faked Cordis context at the service boundary. `services` maps optional
 * service names ('sessions', 'workingDirectory', 'workspaceRegistry') to
 * fakes; omitted services read as unavailable, as ctx.get would report.
 * `workspaces` is a shorthand for a registry fake: array of
 * { id, title?, path?, sessionIds? } — list()/get()/resolveByPath() included.
 */
function fakeCtx({ services = {}, workspaces, openFails, archivedIds } = {}) {
  const emitted = []
  const listeners = {}
  const table = fakeTable()
  const allServices = { ...services }
  if (workspaces !== undefined && allServices.workspaceRegistry === undefined) {
    const list = workspaces.map((workspace) => ({
      title: workspace.title ?? '',
      path: workspace.path ?? '',
      sessionIds: workspace.sessionIds ?? [],
      ...workspace,
    }))
    allServices.workspaceRegistry = {
      list: () => list,
      get: (id) => list.find((workspace) => workspace.id === id),
      resolveByPath: async (path) => list.find((workspace) => workspace.path === path),
      // Registry-global archived set (ticket 07), a plain getter in the real one.
      archivedSessionIds: archivedIds ?? [],
    }
  }
  return {
    emitted,
    listeners,
    table,
    get: (name) => allServices[name],
    emit: (...args) => { emitted.push(args) },
    on: (event, callback) => { (listeners[event] ??= []).push(callback); return () => {} },
    storageDomain: {
      async open(spec) {
        if (openFails) throw new Error('open failed')
        assert.equal(spec, NOTEBOOK_DOMAIN_SPEC, 'service opens its declared domain')
        return { table: () => table, async close() {} }
      },
    },
  }
}

function fakeExec(sessionId) {
  return { agent: { session: { id: sessionId } } }
}

const NOW = '2026-12-03T12:00:00.000Z'
const fixedNow = () => NOW

test('writeRow creates the actor entry lazily with defaults and stamps writer and time', async () => {
  const ctx = fakeCtx()
  const service = new NotebookService(ctx, { now: fixedNow })

  const row = await service.writeRow('s1', { purpose: 'Ship the feature', status: 'active' }, 'agent')

  assert.deepEqual(row, {
    sessionId: 's1',
    projectId: '',
    title: '',
    purpose: 'Ship the feature',
    status: 'active',
    background: '',
    progress: '',
    takeaway: '',
    blockers: '',
    next: '',
    updatedAt: NOW,
    updatedBy: 'agent',
  })
  assert.deepEqual(await service.getRow('s1'), row, 'persisted row is readable through the seam')
})

test('writeRow merges patches and never lets a patch touch identity fields', async () => {
  const ctx = fakeCtx()
  const service = new NotebookService(ctx, { now: fixedNow })
  await service.writeRow('s1', { purpose: 'first' }, 'agent')

  const row = await service.writeRow('s1', { progress: 'halfway' }, 'agent')
  assert.equal(row.purpose, 'first', 'earlier fields survive later patches')
  assert.equal(row.progress, 'halfway')

  await assert.rejects(
    service.writeRow('s1', { sessionId: 's2' }, 'agent'),
    (error) => error instanceof NotebookError && error.code === 'notebook/invalid-patch',
    'sessionId is service-owned; a patch cannot redirect the write to another session',
  )
  assert.equal(await service.getRow('s2'), undefined, 'no cross-session row was created')
})

test('writeRow resolves the owning project through session →?cwd →?workspace', async () => {
  const session = { header: { cwd: 'D:/proj' } }
  const ctx = fakeCtx({
    services: {
      sessions: { get: (id) => (id === 's1' ? session : undefined) },
      workingDirectory: { get: (s) => (s === session ? 'D:/proj' : undefined) },
      workspaceRegistry: { resolveByPath: async (path) => (path === 'D:/proj' ? { id: 'ws-1' } : undefined) },
    },
  })
  const service = new NotebookService(ctx, { now: fixedNow })

  const row = await service.writeRow('s1', { purpose: 'x' }, 'agent')
  assert.equal(row.projectId, 'ws-1')
})

test('writeRow emits notebook/changed after the durable write', async () => {
  const ctx = fakeCtx()
  const service = new NotebookService(ctx, { now: fixedNow })

  await service.writeRow('s1', { purpose: 'x' }, 'agent')

  assert.deepEqual(ctx.emitted, [['notebook/changed', { projectId: undefined, sessionId: 's1' }]])
})

test('writeRow rejects empty actor ids, unknown writers and bad patches', async () => {
  const ctx = fakeCtx()
  const service = new NotebookService(ctx, { now: fixedNow })

  await assert.rejects(service.writeRow('', { purpose: 'x' }, 'agent'), /session id/)
  await assert.rejects(service.writeRow('s1', { purpose: 'x' }, 'robot'), /writer/)
  await assert.rejects(service.writeRow('s1', {}, 'agent'), /empty/)
  await assert.rejects(service.writeRow('s1', { status: 'running' }, 'agent'), /status/)
  await assert.rejects(service.writeRow('s1', { purpose: 42 }, 'agent'), /string/)
})

test('remote get returns the row, or null for a session that never wrote', async () => {
  const ctx = fakeCtx()
  const service = new NotebookService(ctx, { now: fixedNow })
  await service.writeRow('s1', { purpose: 'x' }, 'agent')

  assert.deepEqual(await service.get('s1'), { row: (await service.getRow('s1')), inheritedFrom: null })
  assert.deepEqual(
    await service.get('s9'),
    { row: null, inheritedFrom: null },
    'null, not undefined, crosses the wire for absent entries',
  )
})

test('remote markers sit on the prototype in the v1 shape the gateway scans', () => {
  const markers = NotebookService.prototype['@deepseek-ai/dsh-typert-protocol/remote-methods']
  assert.equal(markers.version, 1)
  assert.deepEqual(
    markers.methods.map(({ method, exportName, invocation, mode }) => [method, exportName, invocation.kind, mode ?? null]),
    [
      ['get', 'get', 'direct', null],
      ['projects', 'projects', 'direct', null],
      ['default_project', 'default_project', 'direct', null],
      ['view', 'view', 'direct', null],
      ['update', 'update', 'direct', null],
      ['watch', 'watch', 'direct', 'stream'],
    ],
  )
  const service = new NotebookService(fakeCtx(), { now: fixedNow })
  assert.equal(service.typertRemote.service, service)
  assert.equal(service.typertRemote.serviceKey, 'notebook')
  assert.equal(service.typertRemote.namespace, 'notebook')
})

test('tool notebook_update writes the caller entry only, through exec.agent.session.id', async () => {
  const ctx = fakeCtx()
  const service = new NotebookService(ctx, { now: fixedNow })
  const tool = notebookUpdateTool(service)

  const text = await tool.execute({ purpose: 'mine', status: 'active' }, fakeExec('s1'))
  assert.match(text, /Notebook entry updated/)

  const row = await service.getRow('s1')
  assert.equal(row.purpose, 'mine')
  assert.equal(row.updatedBy, 'agent')

  const targetParam = Object.keys(tool.parameters).find((name) => /session|target/i.test(name))
  assert.equal(targetParam, undefined, 'the tool exposes no target parameter, so cross-session writes are inexpressible')
})

test('tool notebook_get reads the caller entry and reports null before the first write', async () => {
  const ctx = fakeCtx()
  const service = new NotebookService(ctx, { now: fixedNow })
  const get = notebookGetTool(service)
  const update = notebookUpdateTool(service)

  assert.equal(await get.execute({}, fakeExec('s1')), null)
  await update.execute({ next: 'write tests' }, fakeExec('s1'))
  assert.equal((await get.execute({}, fakeExec('s1')))?.next, 'write tests')
})

test('tools fail with a notebook error when there is no caller session', async () => {
  const service = new NotebookService(fakeCtx(), { now: fixedNow })
  await assert.rejects(
    notebookUpdateTool(service).execute({ purpose: 'x' }, {}),
    (error) => error instanceof NotebookError && error.code === 'notebook/session-required',
  )
  await assert.rejects(notebookGetTool(service).execute({}, {}), /no caller session/)
})

test('parseRow fills defaults for legacy or partial records and rejects garbage', () => {
  const parsed = parseRow({ sessionId: 's1' })
  assert.deepEqual(parsed, emptyRow('s1', '', 'agent', ''))

  const full = parseRow({ sessionId: 's1', status: 'done', updatedBy: 'user', purpose: 'p' })
  assert.equal(full.status, 'done')
  assert.equal(full.updatedBy, 'user')

  assert.throws(() => parseRow(null), /plain object/)
  assert.throws(() => parseRow({}), /sessionId/)
  assert.throws(() => parseRow({ sessionId: 's1', status: 'weird' }), /unknown status/)
})

test('validatePatch accepts every patchable field and nothing else', () => {
  const clean = validatePatch({ title: 't', purpose: 'p', status: 'idle', background: 'bg', progress: 'g', takeaway: 'tk', blockers: 'b', next: 'n' })
  assert.deepEqual(Object.keys(clean).sort(), ['background', 'blockers', 'next', 'progress', 'purpose', 'status', 'takeaway', 'title'])
  assert.throws(() => validatePatch({ projectId: 'ws' }), /projectId/)
})

/** A workspace fake with two sessions; session s2 has a live cwd mapping. */
function twoProjectCtx() {
  const alpha = { id: 'alpha', title: 'Alpha', path: 'D:/alpha', sessionIds: ['s1'] }
  const beta = { id: 'beta', title: 'Beta', path: 'D:/beta', sessionIds: ['s2'] }
  return fakeCtx({
    workspaces: [alpha, beta],
    services: {
      sessions: { get: (id) => (id === 's2' ? { header: { cwd: 'D:/beta' } } : undefined) },
      workingDirectory: { get: (session) => session.header?.cwd },
    },
  })
}

test('projectView lists every workspace session in order, entries or null placeholders', async () => {
  const ctx = twoProjectCtx()
  const service = new NotebookService(ctx, { now: fixedNow })
  await service.writeRow('s1', { title: 'Alpha work' }, 'agent')
  await service.writeRow('s2', { title: 'Beta work' }, 'agent')

  const viewA = await service.projectView('alpha')
  assert.deepEqual(viewA.items, [{ sessionId: 's1', entry: (await service.getRow('s1')), inheritedFrom: null, orphan: false, archived: false }])

  const viewB = await service.projectView('beta')
  assert.deepEqual(viewB.items, [{ sessionId: 's2', entry: (await service.getRow('s2')), inheritedFrom: null, orphan: false, archived: false }],
    'each project view contains only its own sessions (动态判定)')
})

test('projectView keeps unwritten sessions as null placeholders', async () => {
  const ctx = fakeCtx({ workspaces: [{ id: 'alpha', title: 'Alpha', path: 'D:/alpha', sessionIds: ['s1', 's2'] }] })
  const service = new NotebookService(ctx, { now: fixedNow })
  await service.writeRow('s2', { title: 'written' }, 'agent')

  const view = await service.projectView('alpha')
  assert.deepEqual(
    view.items.map((item) => [item.sessionId, item.entry === null]),
    [['s1', true], ['s2', false]],
    'workspace order is preserved; missing entries read as null',
  )
})

test('dynamic resolution beats the cached projectId on the row', async () => {
  const ctx = twoProjectCtx()
  const service = new NotebookService(ctx, { now: fixedNow })

  // s2 lives in beta (its cwd resolves there) but its row was written while
  // the workspace account was stale, caching projectId 'alpha'.
  await service.writeRow('s2', { title: 'moved' }, 'agent')
  await ctx.table.put('s2', { ...(await service.getRow('s2')), projectId: 'alpha' })

  const viewA = await service.projectView('alpha')
  assert.deepEqual(viewA.items, [{ sessionId: 's1', entry: null, inheritedFrom: null, orphan: false, archived: false }],
    'alpha keeps only its own unwritten s1 placeholder; the moved entry does not leak back')

  const viewB = await service.projectView('beta')
  // s2 is in beta.sessionIds in this fake, so the placeholder path covers it;
  // the union branch is exercised below by removing it from the account.
  ctx.get('workspaceRegistry').get('beta').sessionIds = []
  const viewB2 = await service.projectView('beta')
  assert.deepEqual(viewB2.items.map((item) => item.sessionId), ['s2'],
    'a row whose live session resolves to the project joins the view even when the account lags')
})

test('projectView rejects unknown or empty project ids', async () => {
  const service = new NotebookService(twoProjectCtx(), { now: fixedNow })
  await assert.rejects(service.projectView(''), /project id/)
  await assert.rejects(
    service.projectView('ghost'),
    (error) => error instanceof NotebookError && error.code === 'notebook/project-unknown',
  )
})

test('listProjects exposes the registry list in durable order', async () => {
  const service = new NotebookService(twoProjectCtx(), { now: fixedNow })
  assert.deepEqual(await service.listProjects(), [
    { id: 'alpha', title: 'Alpha', path: 'D:/alpha' },
    { id: 'beta', title: 'Beta', path: 'D:/beta' },
  ])
  const bare = new NotebookService(fakeCtx(), { now: fixedNow })
  assert.deepEqual(await bare.listProjects(), [], 'no registry, no projects')
})

test('tool notebook_list defaults to the caller project and returns entries latest-first', async () => {
  const ctx = twoProjectCtx()
  let tick = 0
  const tickingNow = () => `2026-12-03T12:00:0${tick++}.000Z`
  const service = new NotebookService(ctx, { now: tickingNow })
  await service.writeRow('s1', { title: 'Alpha work' }, 'agent')
  await service.writeRow('s2', { title: 'Beta work' }, 'agent')
  await service.writeRow('s2', { progress: 'halfway' }, 'agent')

  const tool = notebookListTool(service)
  const result = await tool.execute({}, fakeExec('s2'))
  assert.equal(result.projectId, 'beta')
  assert.deepEqual(result.entries.map((entry) => entry.sessionId), ['s2'],
    'only the caller project entries, placeholders excluded')
  assert.equal(result.entries[0].progress, 'halfway')

  const cross = await tool.execute({ project_id: 'alpha' }, fakeExec('s2'))
  assert.equal(cross.projectId, 'alpha')
  assert.deepEqual(cross.entries.map((entry) => entry.title), ['Alpha work'])

  await assert.rejects(
    notebookListTool(service).execute({}, fakeExec('s9')),
    (error) => error instanceof NotebookError && error.code === 'notebook/project-unknown',
    'a caller outside any workspace gets a clear failure, not an empty list',
  )
})

test('tool notebook_list sorts several entries latest write first', async () => {
  const ctx = fakeCtx({ workspaces: [{ id: 'alpha', title: 'Alpha', path: 'D:/alpha', sessionIds: ['s1', 's2'] }] })
  let tick = 0
  const service = new NotebookService(ctx, { now: () => `2026-12-03T12:00:0${tick++}.000Z` })
  await service.writeRow('s1', { title: 'older' }, 'agent')
  await service.writeRow('s2', { title: 'newer' }, 'agent')

  const result = await notebookListTool(service).execute({ project_id: 'alpha' }, fakeExec('s1'))
  assert.deepEqual(result.entries.map((entry) => entry.title), ['newer', 'older'])
})

test('background and takeaway round-trip through update and get (ticket 08)', async () => {
  const service = new NotebookService(fakeCtx(), { now: fixedNow })
  const update = notebookUpdateTool(service)
  const get = notebookGetTool(service)

  await update.execute(
    { background: 'started from ticket 01', progress: 'storage done', takeaway: 'cordis inject is required-only' },
    fakeExec('s1'),
  )
  const row = await get.execute({}, fakeExec('s1'))
  assert.equal(row.background, 'started from ticket 01')
  assert.equal(row.progress, 'storage done')
  assert.equal(row.takeaway, 'cordis inject is required-only')
})

test('legacy rows parse with empty background and takeaway (ticket 08)', () => {
  const parsed = parseRow({ sessionId: 's1', progress: 'old' })
  assert.equal(parsed.background, '')
  assert.equal(parsed.takeaway, '')
  assert.equal(parsed.progress, 'old')
})

test('replacing a non-empty progress without background appends a fusion reminder (ticket 08)', async () => {
  const service = new NotebookService(fakeCtx(), { now: fixedNow })
  const update = notebookUpdateTool(service)

  const first = await update.execute({ progress: 'v1' }, fakeExec('s1'))
  assert.ok(!first.includes('Reminder'), 'first write stays quiet — nothing was replaced')

  const fused = await update.execute({ background: 'v1 folded in', progress: 'v2' }, fakeExec('s1'))
  assert.ok(!fused.includes('Reminder'), 'no reminder when background travels with the new progress')

  const dropped = await update.execute({ progress: 'v3' }, fakeExec('s1'))
  assert.match(dropped, /Reminder:.*background/s, 'replacing a non-empty progress without background must nag')

  const untouched = await update.execute({ status: 'done' }, fakeExec('s1'))
  assert.ok(!untouched.includes('Reminder'), 'updates that leave progress alone stay quiet')
})

test('notebook_list carries takeaway but keeps background in notebook_get (ticket 08)', async () => {
  const ctx = fakeCtx({ workspaces: [{ id: 'alpha', title: 'Alpha', path: 'D:/alpha', sessionIds: ['s1'] }] })
  const service = new NotebookService(ctx, { now: fixedNow })
  await service.writeRow('s1', { background: 'long story', takeaway: 'one liner' }, 'agent')

  const list = await notebookListTool(service).execute({ project_id: 'alpha' }, fakeExec('s1'))
  assert.equal(list.entries[0].takeaway, 'one liner')
  assert.equal('background' in list.entries[0], false, 'background stays out of the browse-sized list')
})

/**
 * Ticket-04 fork fixture: every session lives in workspace 'ws-1' at the
 * same path; session entries may carry header.parentSession. Returns the
 * service plus the underlying ctx for direct table inspection.
 */
function makeService({ sessions, cwdOf }) {
  const byId = new Map(sessions.map((session) => [session.id, session]))
  const ctx = fakeCtx({
    workspaces: [{ id: 'ws-1', title: 'Repo', path: '/repo', sessionIds: sessions.map((session) => session.id) }],
    services: {
      sessions: { get: (id) => byId.get(id) },
      workingDirectory: { get: cwdOf },
    },
  })
  return { ctx, service: new NotebookService(ctx, { now: fixedNow }) }
}

/** [get, update, list] tool definitions bound to the service. */
function makeTools(service) {
  return [notebookGetTool(service), notebookUpdateTool(service), notebookListTool(service)]
}

function agentOf(sessionId) {
  return fakeExec(sessionId).agent
}

/**
 * Ticket-05 orphan fixture: sessions s-live (live + persisted) and s4 start
 * out fully present; deleteSession() removes s4 from the live store, the
 * persistence layer and the workspace account, mimicking session deletion.
 */
function orphanCtx() {
  const live = new Map([
    ['s-live', { id: 's-live', header: { cwd: '/repo' } }],
    ['s4', { id: 's4', header: { cwd: '/repo' } }],
  ])
  const persisted = new Set(['s-live', 's4'])
  const workspace = { id: 'ws-1', title: 'Repo', path: '/repo', sessionIds: ['s-live', 's4'] }
  const ctx = fakeCtx({
    workspaces: [workspace],
    services: {
      sessions: { get: (id) => live.get(id) },
      workingDirectory: { get: (session) => session.header.cwd },
      sessionPersistence: {
        stat: async (id) => (persisted.has(id) ? { header: { id } } : undefined),
      },
    },
  })
  return { ctx, live, persisted, workspace }
}

function deleteSession(fixture, sessionId) {
  fixture.live.delete(sessionId)
  fixture.persisted.delete(sessionId)
  fixture.workspace.sessionIds = fixture.workspace.sessionIds.filter((id) => id !== sessionId)
}

test('unwritten fork reads the parent entry, marked as inherited', async () => {
  const { service } = makeService({
    sessions: [
      { id: 's-parent', header: { cwd: '/repo' } },
      { id: 's-fork', header: { cwd: '/repo', parentSession: 's-parent' } },
    ],
    cwdOf: () => '/repo',
  })
  await service.writeRow('s-parent', { purpose: 'parent goal', status: 'active' }, 'agent')

  const resolved = await service.resolveRow('s-fork')
  assert.equal(resolved?.row.purpose, 'parent goal')
  assert.equal(resolved?.inheritedFrom, 's-parent')
  // notebook_get of the fork returns the parent's content; the row's own
  // sessionId (the parent's) is what signals the inheritance to the agent.
  const tools = makeTools(service)
  const fromFork = await tools[0].execute({}, { agent: agentOf('s-fork') })
  assert.equal(fromFork.sessionId, 's-parent')
  // No twin row was created on the read path.
  assert.equal(await service.getRow('s-fork'), undefined)
})

test('a fork first write creates its own row and stops inheriting; the parent stays untouched', async () => {
  const { service } = makeService({
    sessions: [
      { id: 's-parent', header: { cwd: '/repo' } },
      { id: 's-fork', header: { cwd: '/repo', parentSession: 's-parent' } },
    ],
    cwdOf: () => '/repo',
  })
  await service.writeRow('s-parent', { purpose: 'parent goal' }, 'agent')
  const tools = makeTools(service)
  await tools[1].execute({ title: 'fork work' }, { agent: agentOf('s-fork') })

  const forkRow = await service.getRow('s-fork')
  assert.equal(forkRow.title, 'fork work')
  // The fork write started independent: it did not copy the parent's purpose.
  assert.equal(forkRow.purpose, '')
  // The fork now reads its own row, not the parent's.
  assert.deepEqual(await service.resolveRow('s-fork'), { row: forkRow, inheritedFrom: undefined })
  // The parent entry is unpolluted by the fork's write.
  assert.equal((await service.getRow('s-parent')).title, '')
})

test('only one level inherits: a grandchild of an unwritten middle fork sees nothing', async () => {
  const { service } = makeService({
    sessions: [
      { id: 's-a', header: { cwd: '/repo' } },
      { id: 's-b', header: { cwd: '/repo', parentSession: 's-a' } },
      { id: 's-c', header: { cwd: '/repo', parentSession: 's-b' } },
    ],
    cwdOf: () => '/repo',
  })
  await service.writeRow('s-a', { purpose: 'grandparent goal' }, 'agent')

  // s-b inherits from s-a...
  assert.equal((await service.resolveRow('s-b'))?.row.purpose, 'grandparent goal')
  // ...but s-c does NOT see through the unwritten s-b (multi-level is out of scope).
  assert.equal(await service.resolveRow('s-c'), undefined)
  const tools = makeTools(service)
  assert.equal(await tools[0].execute({}, { agent: agentOf('s-c') }), null)
})

test('the project view marks inherited entries so the panel can distinguish them', async () => {
  const { service } = makeService({
    sessions: [
      { id: 's-parent', header: { cwd: '/repo' } },
      { id: 's-fork', header: { cwd: '/repo', parentSession: 's-parent' } },
    ],
    cwdOf: () => '/repo',
  })
  await service.writeRow('s-parent', { purpose: 'parent goal' }, 'agent')
  const view = await service.projectView('ws-1')

  const parent = view.items.find((item) => item.sessionId === 's-parent')
  const fork = view.items.find((item) => item.sessionId === 's-fork')
  assert.equal(parent.inheritedFrom, null)
  assert.equal(fork.entry.sessionId, 's-parent')
  assert.equal(fork.inheritedFrom, 's-parent')
  // notebook_list reports own entries only — the parent once, not duplicated
  // under the fork id.
  const tools = makeTools(service)
  const listed = await tools[2].execute({}, { agent: agentOf('s-fork') })
  assert.deepEqual(listed.entries.map((entry) => entry.sessionId), ['s-parent'])
})

test('a deleted session keeps its entry, flagged orphan in the view and the list', async () => {
  // ticket 05 (Q7): s4 wrote an entry, then its session was deleted — gone
  // from the live store, from persistence, and from the workspace account.
  const fixture = orphanCtx()
  const service = new NotebookService(fixture.ctx, { now: fixedNow })
  await service.writeRow('s4', { title: 'gone', progress: 'finished half' }, 'agent')

  deleteSession(fixture, 's4')

  // The row itself is never deleted (no cascade, no notebook_delete).
  assert.equal((await service.getRow('s4'))?.title, 'gone')

  const view = await service.projectView('ws-1')
  const orphanItem = view.items.find((item) => item.sessionId === 's4')
  assert.equal(orphanItem?.entry?.title, 'gone', 'the orphan entry stays in the project view')
  assert.equal(orphanItem?.orphan, true, 'flagged as deleted for the grey「已删除」treatment')
  assert.equal(
    view.items.find((item) => item.sessionId === 's-live')?.orphan,
    false,
    'live sessions are never orphans',
  )

  // notebook_list keeps orphan entries readable, carrying the deletion flag.
  const listed = await notebookListTool(service).execute({ project_id: 'ws-1' }, fakeExec('s-live'))
  const orphanEntry = listed.entries.find((entry) => entry.sessionId === 's4')
  assert.equal(orphanEntry?.orphan, true)
  assert.equal(orphanEntry?.progress, 'finished half', 'history is not lost')
})

test('an orphan entry stays editable through the UI write path (ADR-0001 consistency)', async () => {
  const fixture = orphanCtx()
  const service = new NotebookService(fixture.ctx, { now: fixedNow })
  await service.writeRow('s4', { title: 'gone' }, 'agent')
  deleteSession(fixture, 's4')

  const row = await service.update('s4', { status: 'done', next: '' })
  assert.equal(row.status, 'done')
  assert.equal(row.updatedBy, 'user')
  // The write did not resurrect the session; the entry stays an orphan.
  const view = await service.projectView('ws-1')
  assert.equal(view.items.find((item) => item.sessionId === 's4')?.orphan, true)
})

test('watch yields the baseline view, then a fresh snapshot after each write', async () => {
  const ctx = fakeCtx({ workspaces: [{ id: 'alpha', title: 'Alpha', path: 'D:/alpha', sessionIds: ['s1'] }] })
  const service = new NotebookService(ctx, { now: fixedNow })

  const stream = service.watch('alpha')
  const baseline = await stream.next()
  assert.equal(baseline.done, false)
  assert.deepEqual(baseline.value.items, [{ sessionId: 's1', entry: null, inheritedFrom: null, orphan: false, archived: false }])

  await service.writeRow('s1', { title: 'live' }, 'agent')
  const updated = await stream.next()
  assert.equal(updated.value.items[0].entry.title, 'live', 'the write wakes the watcher with a fresh view')

  await stream.return()
  assert.equal(service.watchers.size, 0, 'disposing the stream unregisters the watcher')
})

test('session lifecycle events wake the watch stream without any notebook write (ticket 07)', async () => {
  const ctx = fakeCtx({ workspaces: [{ id: 'alpha', title: 'Alpha', path: 'D:/alpha', sessionIds: ['s1'] }] })
  const service = new NotebookService(ctx, { now: fixedNow })
  service.attachLifecycle()

  const stream = service.watch('alpha')
  const baseline = await stream.next()
  assert.equal(baseline.done, false)
  const revisionAfterBaseline = service.revision

  // A new session joining the project raises session/created, not a write.
  for (const callback of ctx.listeners['session/created'] ?? []) callback({ id: 's-new' })
  const afterJoin = await stream.next()
  assert.equal(afterJoin.done, false, 'session/created pushed a fresh frame')
  assert.ok(service.revision > revisionAfterBaseline, 'the revision moved without a write')

  // Archive, unarchive and disposal wake the stream the same way.
  for (const callback of ctx.listeners['workspace/session-archived'] ?? []) callback({ sessionId: 's1' })
  assert.equal((await stream.next()).done, false)
  for (const callback of ctx.listeners['workspace/session-unarchiving'] ?? []) callback({ sessionId: 's1' })
  assert.equal((await stream.next()).done, false)
  for (const callback of ctx.listeners['session/disposed'] ?? []) callback({ id: 's1' })
  assert.equal((await stream.next()).done, false)

  // The host-internal event carries the session id for host-side listeners.
  const last = ctx.emitted.at(-1)
  assert.equal(last[0], 'notebook/changed')
  assert.equal(last[1].sessionId, 's1')

  await stream.return()
  assert.equal(service.watchers.size, 0)
})

test('archived sessions are flagged in the view and the list tool, independent of orphan (ticket 07)', async () => {
  const sessions = {
    s1: { id: 's1', header: { cwd: 'D:/alpha' } },
    s2: { id: 's2', header: { cwd: 'D:/alpha' } },
  }
  const ctx = fakeCtx({
    archivedIds: ['s1'],
    workspaces: [{ id: 'alpha', title: 'Alpha', path: 'D:/alpha', sessionIds: ['s1', 's2'] }],
    services: {
      sessions: { get: (id) => sessions[id] },
      workingDirectory: { get: (session) => session.header.cwd },
    },
  })
  const service = new NotebookService(ctx, { now: fixedNow })
  await service.writeRow('s1', { title: 'archived one' }, 'agent')

  const view = await service.projectView('alpha')
  const archivedItem = view.items.find((item) => item.sessionId === 's1')
  assert.equal(archivedItem?.archived, true)
  assert.equal(archivedItem?.orphan, false, 'archived is not orphan: the session is still live')
  assert.equal(view.items.find((item) => item.sessionId === 's2')?.archived, false)

  const listed = await notebookListTool(service).execute({}, fakeExec('s1'))
  assert.equal(listed.entries[0].archived, true)
  assert.equal(listed.entries[0].orphan, false)

  // An archived session that is then deleted carries both flags.
  const fixture = orphanCtx()
  fixture.ctx.get('workspaceRegistry').archivedSessionIds = ['s4']
  const orphanService = new NotebookService(fixture.ctx, { now: fixedNow })
  await orphanService.writeRow('s4', { title: 'gone' }, 'agent')
  deleteSession(fixture, 's4')
  const orphanView = await orphanService.projectView('ws-1')
  const gone = orphanView.items.find((item) => item.sessionId === 's4')
  assert.equal(gone?.orphan, true)
  assert.equal(gone?.archived, true, 'archived-then-deleted keeps both flags')
})

test('watch ends when its signal aborts', async () => {
  const ctx = fakeCtx({ workspaces: [{ id: 'alpha', title: 'Alpha', path: 'D:/alpha', sessionIds: ['s1'] }] })
  const service = new NotebookService(ctx, { now: fixedNow })
  const controller = new AbortController()

  const stream = service.watch('alpha', controller.signal)
  await stream.next()
  controller.abort()
  const end = await stream.next()
  assert.equal(end.done, true)
  assert.equal(service.watchers.size, 0)
})

test('remote default_project resolves the session project or null', async () => {
  const ctx = twoProjectCtx()
  const service = new NotebookService(ctx, { now: fixedNow })
  assert.equal(await service.default_project('s2'), 'beta')
  assert.equal(await service.default_project('s9'), null, 'ended sessions report no project')
})

test('remote update (UI write path) stamps user and keeps entry ownership', async () => {
  const ctx = twoProjectCtx()
  const service = new NotebookService(ctx, { now: fixedNow })
  await service.writeRow('s1', { title: 'agent wrote this', purpose: 'original' }, 'agent')

  const row = await service.update('s1', { purpose: 'human override', status: 'done' })
  assert.equal(row.updatedBy, 'user', 'the UI path stamps the human writer')
  assert.equal(row.sessionId, 's1', 'ownership never moves: the entry still belongs to s1')
  assert.equal(row.title, 'agent wrote this', 'untouched fields survive the human edit')
  assert.equal(row.status, 'done')
  assert.equal(row.updatedAt, NOW)

  // The placeholder path: the owner can write the first entry for a session
  // that never wrote one (「写一条」).
  const created = await service.update('s2', { purpose: 'written by the owner' })
  assert.equal(created.sessionId, 's2')
  assert.equal(created.updatedBy, 'user')
  assert.equal(created.projectId, 'beta', 'project resolves dynamically even on the UI path')
})

test('remote update rejects forged identity fields and malformed patches', async () => {
  const service = new NotebookService(fakeCtx(), { now: fixedNow })

  for (const forged of [
    { updatedBy: 'agent' },   // impersonating the agent writer
    { sessionId: 's9' },      // redirecting the write to another session
    { projectId: 'alpha' },   // overriding the resolved project
    { updatedAt: NOW },       // faking the timestamp
    { status: 'running' },    // outside the enum
    { purpose: 42 },          // non-string field
  ]) {
    await assert.rejects(
      service.update('s1', forged),
      (error) => error instanceof NotebookError && error.code === 'notebook/invalid-patch',
      `forged patch rejected: ${JSON.stringify(forged)}`,
    )
  }
  await assert.rejects(service.update('', { purpose: 'x' }), /session id/)
  assert.equal(await service.getRow('s1'), undefined, 'no forged write landed')
})

test('the owning agent reads human edits back through notebook_get', async () => {
  const ctx = fakeCtx()
  const service = new NotebookService(ctx, { now: fixedNow })
  await service.update('s1', { purpose: 'human override', next: 'verify with the owner' })

  const read = await notebookGetTool(service).execute({}, fakeExec('s1'))
  assert.equal(read.purpose, 'human override')
  assert.equal(read.next, 'verify with the owner')
  assert.equal(read.updatedBy, 'user', 'the agent sees the entry was human-written')
})

test('the update convention registers as a system prompt section, disposed with the plugin (ticket 09)', () => {
  const registered = []
  const disposers = []
  const ctx = {
    effect: (execute, _label) => {
      const dispose = execute()
      disposers.push(dispose)
      return dispose
    },
    systemPrompt: {
      section: (section) => {
        registered.push(section)
        return () => registered.splice(registered.indexOf(section), 1)
      },
    },
  }

  registerPromptConvention(ctx)

  assert.equal(registered.length, 1, 'exactly one section lands in the system prompt')
  assert.equal(registered[0].name, 'notebook:convention')
  assert.match(registered[0].text, /no longer represents the conversation/, 'staleness trigger is stated')
  assert.match(registered[0].text, /fold the still-relevant content of the old progress into background/, 'fusion protocol is stated')
  assert.ok(Number.isFinite(registered[0].order), 'order must be finite (the service throws otherwise)')

  disposers[0]()
  assert.equal(registered.length, 0, 'the section disappears when the plugin unloads')
})
