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
import { NOTEBOOK_DOMAIN_SPEC, NotebookService } from '../plugin/src/service.js'
import { notebookGetTool, notebookUpdateTool } from '../plugin/src/tools.js'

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
 */
function fakeCtx({ services = {}, openFails } = {}) {
  const emitted = []
  const table = fakeTable()
  return {
    emitted,
    table,
    get: (name) => services[name],
    emit: (...args) => { emitted.push(args) },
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
    progress: '',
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

test('writeRow resolves the owning project through session â†?cwd â†?workspace', async () => {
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

  assert.equal((await service.get('s1'))?.sessionId, 's1')
  assert.equal(await service.get('s9'), null, 'null, not undefined, crosses the wire for absent entries')
})

test('remote markers sit on the prototype in the v1 shape the gateway scans', () => {
  const markers = NotebookService.prototype['@deepseek-ai/dsh-typert-protocol/remote-methods']
  assert.equal(markers.version, 1)
  assert.deepEqual(
    markers.methods.map(({ method, exportName, invocation }) => [method, exportName, invocation.kind]),
    [['get', 'get', 'direct']],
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
  const clean = validatePatch({ title: 't', purpose: 'p', status: 'idle', progress: 'g', blockers: 'b', next: 'n' })
  assert.deepEqual(Object.keys(clean).sort(), ['blockers', 'next', 'progress', 'purpose', 'status', 'title'])
  assert.throws(() => validatePatch({ projectId: 'ws' }), /projectId/)
})
