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

  emitChanged(row) {
    try {
      this.ctx.emit(CHANGED_EVENT, { projectId: row.projectId === '' ? undefined : row.projectId, sessionId: row.sessionId })
    } catch (error) {
      this.ctx.logger?.warn?.('notebook/changed listener threw', error)
    }
  }

  /* ------------------------------------------------------------------ *
   * Remote surface (client panel). Parameters stay plain identifiers;   *
   * `signal` is bound by the gateway, never sent by the client.         *
   * ------------------------------------------------------------------ */

  /**
   * Read one entry for the panel. `null` (not undefined) crosses the wire for
   * a session that never wrote, keeping the result JSON-shaped.
   */
  async get(session_id, signal) {
    void signal
    return (await this.getRow(session_id)) ?? null
  }
}

// Remote method markers in the hand-written equivalent of the generated
// typert host module: the gateway reads this prototype key when no strict
// registry entry covers the endpoint. Keep in sync with the methods above.
const REMOTE_METHODS = Object.freeze({
  version: 1,
  methods: [
    Object.freeze({ method: 'get', exportName: 'get', invocation: Object.freeze({ kind: 'direct' }) }),
  ],
})
Object.defineProperty(NotebookService.prototype, '@deepseek-ai/dsh-typert-protocol/remote-methods', {
  value: REMOTE_METHODS,
})
