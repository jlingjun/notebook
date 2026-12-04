/**
 * Project Notebook — host service (the seam).
 *
 * Plain dependency-free class: no Cordis or DSH imports, so the seam tests
 * drive it with a faked context. The host gateway discovers its Remote
 * methods through the source fallback (dsh-api-gateway resolveSrcDescriptor):
 * a `typertRemote` binding on the instance plus v1 remote-method markers on
 * the prototype replace the generated typert host module. Remote method
 * parameters must stay plain unique identifiers (the gateway parses
 * Function.prototype.toString); a trailing `signal` receives the invocation's
 * AbortSignal.
 *
 * Permission model (DESIGN.md §3): agent tools may write only their own
 * session's entry (the tool carries no target parameter, so a cross-session
 * write is structurally impossible); the project owner may edit any entry
 * through the UI write path with `by: 'user'`.
 */

import { NotebookError, applyPatch, emptyRow, parseRow, validatePatch } from './model.js'

/**
 * Storage domain spec in the exact shape `defineDomain` returns. Hand-built so
 * the plugin needs no '@deepseek-ai/dsh-storage-domain' import; the runtime
 * only reads `name`, `version`, `tables` and `valueSchema.parse`.
 */
export const NOTEBOOK_DOMAIN_SPEC = {
  name: 'notebook',
  version: 1,
  tables: {
    rows: { valueSchema: { parse: parseRow } },
  },
}

/** Wire event emitted after every persisted write; payload mirrors DESIGN.md §7. */
export const CHANGED_EVENT = 'notebook/changed'

export class NotebookService {
  /**
   * @param ctx - Cordis Context (host) or a test fake exposing the same faces:
   *   `storageDomain.open`, `get('sessions' | 'workingDirectory' | 'workspaceRegistry')`,
   *   `emit`, optional `logger.warn`.
   * @param options - test seams: `now` (ISO timestamp factory).
   */
  constructor(ctx, options = {}) {
    this.ctx = ctx
    this.now = options.now ?? (() => new Date().toISOString())
    // The gateway's source-mode binding check: binding.service must be this
    // exact instance, with the service key it is provided under.
    this.typertRemote = Object.freeze({ service: this, serviceKey: 'notebook', namespace: 'notebook' })
    this.domain = undefined
    this.watchers = new Set()
    this.revision = 0
    this.ready = this.openDomain()
  }

  async openDomain() {
    this.domain = await this.ctx.storageDomain.open(NOTEBOOK_DOMAIN_SPEC)
  }

  /** Close the storage domain; safe to call once from the plugin's disposal effect. */
  async close() {
    await this.ready.catch(() => {})
    if (this.domain !== undefined) await this.domain.close()
  }

  async rows() {
    await this.ready
    if (this.domain === undefined) throw new NotebookError('notebook/not-ready', 'notebook storage domain is not open')
    return this.domain.table('rows')
  }

  /**
   * Read one session's entry.
   * @param sessionId - owning session.
   * @returns the stored row, or undefined when the session never wrote one.
   */
  async getRow(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') {
      throw new NotebookError('notebook/session-required', 'notebook reads require a session id')
    }
    return (await this.rows()).get(sessionId)
  }

  /**
   * The fork's parent session id (one level only, ADR-0002), from the live
   * session header. Undefined when the session is not a fork or has ended.
   */
  parentOf(sessionId) {
    const parent = this.ctx.get('sessions')?.get(sessionId)?.header?.parentSession
    return typeof parent === 'string' && parent !== '' ? parent : undefined
  }

  /**
   * Read-side fork inheritance (ticket 04, ADR-0002): a fork that never wrote
   * its own entry resolves to its direct parent's entry instead, marked with
   * `inheritedFrom`. One level only — a grandparent's entry is NOT visible
   * through an unwritten middle generation. Writes never consult this: they
   * merge onto the own row, so a fork's first write starts independent and
   * the parent entry is never polluted.
   * @returns { row, inheritedFrom: string | undefined } | undefined
   */
  async resolveRow(sessionId) {
    const table = await this.rows()
    const own = table.get(sessionId)
    if (own !== undefined) return { row: own, inheritedFrom: undefined }
    if (typeof sessionId !== 'string' || sessionId === '') {
      throw new NotebookError('notebook/session-required', 'notebook reads require a session id')
    }
    const parentId = this.parentOf(sessionId)
    if (parentId === undefined) return undefined
    const parent = table.get(parentId)
    if (parent === undefined) return undefined
    return { row: parent, inheritedFrom: parentId }
  }

  /**
   * The one write path for every caller (DESIGN.md §5): merge a validated
   * patch into the actor's own entry, lazily creating it, then stamp writer
   * and time and emit `notebook/changed` after the durable write.
   * @param actorSessionId - the entry's owning session; always the caller's own
   *   for agent writes, an explicit target for the owner's UI edits.
   * @param patch - partial fields; see model.js validatePatch.
   * @param by - 'agent' | 'user'.
   */
  async writeRow(actorSessionId, patch, by) {
    if (typeof actorSessionId !== 'string' || actorSessionId === '') {
      throw new NotebookError('notebook/session-required', 'notebook writes require an actor session id')
    }
    if (by !== 'agent' && by !== 'user') {
      throw new NotebookError('notebook/invalid-writer', `notebook writer must be 'agent' or 'user', got "${String(by)}"`)
    }
    const clean = validatePatch(patch)
    const table = await this.rows()
    const existing = table.get(actorSessionId)
    const projectId = (await this.projectOf(actorSessionId)) ?? existing?.projectId ?? ''
    const base = existing ?? emptyRow(actorSessionId, projectId, by, this.now())
    const next = { ...applyPatch(base, clean, by, this.now()), projectId }
    await table.put(actorSessionId, next)
    this.emitChanged(next)
    return next
  }

  /**
   * Resolve the owning project of a session at read/write time (DESIGN.md §8,
   * Q8): live session → working directory → workspace registry. Returns
   * undefined for ended sessions or sessions outside any workspace.
   */
  async projectOf(sessionId) {
    const sessions = this.ctx.get('sessions')
    const session = sessions?.get(sessionId)
    if (session === undefined) return undefined
    let cwd
    const workingDirectory = this.ctx.get('workingDirectory')
    if (workingDirectory !== undefined) {
      try { cwd = workingDirectory.get(session) } catch { cwd = undefined }
    }
    cwd = cwd ?? session.header?.cwd
    if (typeof cwd !== 'string' || cwd === '') return undefined
    const registry = this.ctx.get('workspaceRegistry')
    if (registry === undefined) return undefined
    const workspace = await registry.resolveByPath(cwd).catch(() => undefined)
    return workspace?.id ?? workspace?.workspaceId
  }

  /**
   * Orphan detection (ticket 05, Q7): an entry becomes an orphan when its
   * owning session ceases to exist — not live in `sessions` AND no durable
   * record in `sessionPersistence`. A live session is never an orphan; a
   * persisted-but-ended session is not one either (archived/ended sessions
   * keep their storage). Without a persistence service the distinction is
   * unknowable, so the answer stays conservative: not an orphan.
   */
  async orphanOf(sessionId) {
    if (this.ctx.get('sessions')?.get(sessionId) !== undefined) return false
    const persistence = this.ctx.get('sessionPersistence')
    if (persistence === undefined) return false
    const snapshot = await persistence.stat(sessionId).catch(() => undefined)
    return snapshot === undefined
  }

  /**
   * Archive flag (ticket 07): the workspace registry keeps a registry-global
   * archived set. Independent of orphan — an archived session keeps its
   * storage and may still be live; a deleted session is an orphan whether or
   * not it was archived first.
   */
  archivedOf(sessionId) {
    try {
      return this.ctx.get('workspaceRegistry')?.archivedSessionIds?.includes(sessionId) ?? false
    } catch {
      return false
    }
  }

  /**
   * Lifecycle refresh (ticket 07): notebook writes are not the only thing that
   * changes the panel — sessions join the project, end, get deleted, archived
   * or unarchived without any write. Each such event re-wakes the watchers so
   * the view is recomputed (orphan/archived/membership all resolve at read
   * time). Session events are scoped, so they need `{ global: true }` to fire
   * outside the session's own carrier (pattern from dsh-api-session-controller).
   * Registered through ctx.on, so cordis disposes the listeners on unload.
   */
  attachLifecycle() {
    const wake = (sessionId) => this.emitChanged({ sessionId })
    this.ctx.on?.('session/created', (session) => wake(session?.id), { global: true })
    this.ctx.on?.('session/disposed', (session) => wake(session?.id), { global: true })
    this.ctx.on?.('workspace/session-archived', (request) => wake(request?.sessionId))
    this.ctx.on?.('workspace/session-unarchiving', (request) => wake(request?.sessionId))
  }

  /**
   * @param info - `{ sessionId?, projectId? }`; writeRow passes the stored row,
   *   lifecycle wakes pass just the session id.
   */
  emitChanged(info = {}) {
    this.revision += 1
    try {
      this.ctx.emit(CHANGED_EVENT, {
        projectId: typeof info.projectId === 'string' && info.projectId !== '' ? info.projectId : undefined,
        sessionId: info.sessionId,
      })
    } catch (error) {
      this.ctx.logger?.warn?.('notebook/changed listener threw', error)
    }
    // Project membership is resolved dynamically, so a single change can affect
    // any watched project (a session can even move between projects). Wake all.
    for (const watcher of this.watchers) watcher.wake?.()
  }

  /**
   * Projects the picker can show, in durable registry order.
   * @returns Array<{id, title, path}> — live workspaces from the registry.
   */
  async listProjects() {
    const registry = this.ctx.get('workspaceRegistry')
    if (registry === undefined) return []
    return registry.list().map((workspace) => ({ id: workspace.id, title: workspace.title, path: workspace.path }))
  }

  /**
   * Project-wide read view (ticket 02): every session of the project in
   * workspace order, each paired with its entry or `null` (placeholder), plus
   * stored entries whose session resolves to this project but is not (yet) in
   * the workspace account — dynamic resolution beats the row's cached
   * projectId (Q8, spec: 动态判定优先).
   * @param projectId - workspace id.
   * @returns { projectId, items: Array<{ sessionId, entry: NotebookRow | null }> }
   */
  async projectView(projectId) {
    if (typeof projectId !== 'string' || projectId === '') {
      throw new NotebookError('notebook/project-required', 'notebook views require a project id')
    }
    const registry = this.ctx.get('workspaceRegistry')
    const workspace = registry?.get(projectId)
    if (workspace === undefined) {
      throw new NotebookError('notebook/project-unknown', `unknown project "${projectId}"`)
    }
    const table = await this.rows()
    const items = []
    const seen = new Set()
    for (const sessionId of workspace.sessionIds) {
      seen.add(sessionId)
      const resolved = await this.resolveRow(sessionId)
      // A session can linger in the workspace account after deletion: flag it
      // so the panel greys the row instead of presenting a live placeholder.
      const orphan = await this.orphanOf(sessionId)
      const archived = this.archivedOf(sessionId)
      items.push({ sessionId, entry: resolved?.row ?? null, inheritedFrom: resolved?.inheritedFrom ?? null, orphan, archived })
    }
    // Rows whose owning session is absent from the workspace account join the
    // view when live resolution still places them here (dynamic wins, Q8) —
    // or, with no live resolution left, when the row is an ORPHAN (deleted
    // session, ticket 05): its cached projectId is all that remains, and the
    // entry stays visible, marked deleted, instead of vanishing.
    for (const [sessionId, row] of table.entries()) {
      if (seen.has(sessionId)) continue
      const live = await this.projectOf(sessionId)
      if (live === projectId) {
        items.push({ sessionId, entry: row, inheritedFrom: null, orphan: false, archived: this.archivedOf(sessionId) })
      } else if (live === undefined && row.projectId === projectId && (await this.orphanOf(sessionId))) {
        items.push({ sessionId, entry: row, inheritedFrom: null, orphan: true, archived: this.archivedOf(sessionId) })
      }
    }
    return { projectId, items }
  }

  /* ------------------------------------------------------------------ *
   * Remote surface (client panel). Parameters stay plain identifiers;   *
   * `signal` is bound by the gateway, never sent by the client.         *
   * ------------------------------------------------------------------ */

  /**
   * Read one entry for the panel and the status dot. Fork inheritance applies
   * (ticket 04): the result tells the caller's own row from an inherited
   * parent row. `row: null` (not undefined) crosses the wire for a session
   * that never wrote, keeping the result JSON-shaped.
   */
  async get(session_id, signal) {
    void signal
    const resolved = await this.resolveRow(session_id)
    return { row: resolved?.row ?? null, inheritedFrom: resolved?.inheritedFrom ?? null }
  }

  /** Projects for the panel picker. */
  async projects(signal) {
    void signal
    return this.listProjects()
  }

  /** Which project owns a session; `null` when none (ended session, no workspace). */
  async default_project(session_id, signal) {
    void signal
    return (await this.projectOf(session_id)) ?? null
  }

  /** One project view snapshot for the panel. */
  async view(project_id, signal) {
    void signal
    return this.projectView(project_id)
  }

  /**
   * UI write path (ticket 03): the project owner edits any entry. The patch
   * carries ONLY form fields — identity fields (sessionId, projectId,
   * updatedAt, updatedBy) are absent by construction, and validatePatch
   * rejects them if a client forges them anyway. The host stamps
   * updatedBy 'user' itself; a `by` parameter does not exist here, so a
   * client cannot impersonate the agent writer. Returns the stored row.
   */
  async update(session_id, patch, signal) {
    void signal
    if (typeof session_id !== 'string' || session_id === '') {
      throw new NotebookError('notebook/session-required', 'update requires the owning session id')
    }
    return this.writeRow(session_id, patch, 'user')
  }

  /**
   * Live project view for the panel (stream): yields the baseline view, then a
   * fresh snapshot after every persisted write. Replaces the client event push
   * DESIGN.md planned — the gateway's forwarded-event allowlist is closed to
   * plugins, while stream Remote methods are first-class. Ends when the client
   * disposes the handle or the peer disconnects (the gateway aborts `signal`).
   */
  async *watch(project_id, signal) {
    const watcher = { wake: null }
    this.watchers.add(watcher)
    try {
      const aborted = signal === undefined
        ? new Promise(() => {})
        : new Promise((resolve) => {
            if (signal.aborted) resolve()
            else signal.addEventListener('abort', resolve, { once: true })
          })
      // Revision-gated loop: a write that lands while the consumer has not
      // asked for the next frame still counts (the revision moved), so no
      // change is missed between yields; bursts coalesce into one frame.
      let seen = -1
      while (true) {
        if (signal?.aborted) return
        if (seen === this.revision) {
          const changed = new Promise((resolve) => { watcher.wake = resolve })
          await Promise.race([changed, aborted])
          watcher.wake = null
          continue
        }
        seen = this.revision
        yield await this.projectView(project_id)
      }
    } finally {
      this.watchers.delete(watcher)
    }
  }
}

// Remote method markers in the hand-written equivalent of the generated
// typert host module: the gateway reads this prototype key when no strict
// registry entry covers the endpoint. Keep in sync with the methods above.
const REMOTE_METHODS = Object.freeze({
  version: 1,
  methods: [
    Object.freeze({ method: 'get', exportName: 'get', invocation: Object.freeze({ kind: 'direct' }) }),
    Object.freeze({ method: 'projects', exportName: 'projects', invocation: Object.freeze({ kind: 'direct' }) }),
    Object.freeze({ method: 'default_project', exportName: 'default_project', invocation: Object.freeze({ kind: 'direct' }) }),
    Object.freeze({ method: 'view', exportName: 'view', invocation: Object.freeze({ kind: 'direct' }) }),
    Object.freeze({ method: 'update', exportName: 'update', invocation: Object.freeze({ kind: 'direct' }) }),
    Object.freeze({ method: 'watch', exportName: 'watch', mode: 'stream', invocation: Object.freeze({ kind: 'direct' }) }),
  ],
})
Object.defineProperty(NotebookService.prototype, '@deepseek-ai/dsh-typert-protocol/remote-methods', {
  value: REMOTE_METHODS,
})
