/**
 * Project Notebook — pure row model.
 *
 * This module is dependency-free on purpose: the seam tests run it under a
 * plain Node runtime with no DSH packages installed. Anything that needs a
 * Cordis Context lives in service.js; anything that needs the host module
 * graph lives in index.js.
 *
 * A NotebookRow is the single persisted record per session (DESIGN.md §4).
 * All text fields default to '' so storage never holds undefined; `projectId`
 * is a cache of the owning project resolved at write time, never an authority.
 */

export const NOTEBOOK_STATUSES = ['active', 'blocked', 'done', 'idle']

export const WRITERS = ['agent', 'user']

/**
 * Fields a patch may touch. `sessionId`/`updatedAt`/`updatedBy` are service-owned.
 * Order matters: `background` precedes `progress` so the parameter list itself
 * teaches the fusion protocol (fold old progress into background first).
 */
export const PATCHABLE_FIELDS = ['title', 'purpose', 'status', 'background', 'progress', 'takeaway', 'blockers', 'next']

/** Stable machine-readable failure for callers across the Remote/tool boundary. */
export class NotebookError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'NotebookError'
    this.code = code
  }
}

export function emptyRow(sessionId, projectId, updatedBy, updatedAt) {
  return {
    sessionId,
    projectId: projectId ?? '',
    title: '',
    purpose: '',
    status: 'idle',
    background: '',
    progress: '',
    takeaway: '',
    blockers: '',
    next: '',
    updatedAt,
    updatedBy,
  }
}

function isPlainObject(value) {
  if (typeof value !== 'object' || value === null) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * Validate one patch and return a clean copy holding only patchable fields.
 * Rejects unknown keys outright: a typo'd field name must fail loudly for the
 * calling agent instead of being silently dropped.
 */
export function validatePatch(patch) {
  if (!isPlainObject(patch)) {
    throw new NotebookError('notebook/invalid-patch', 'notebook patch must be a plain object')
  }
  const keys = Object.keys(patch)
  if (keys.length === 0) {
    throw new NotebookError(
      'notebook/invalid-patch',
      `notebook patch is empty; pass at least one of: ${PATCHABLE_FIELDS.join(', ')}`,
    )
  }
  const clean = {}
  for (const key of keys) {
    if (!PATCHABLE_FIELDS.includes(key)) {
      throw new NotebookError(
        'notebook/invalid-patch',
        `notebook patch field "${key}" is not writable; writable fields: ${PATCHABLE_FIELDS.join(', ')}`,
      )
    }
    const value = patch[key]
    if (typeof value !== 'string') {
      throw new NotebookError('notebook/invalid-patch', `notebook patch field "${key}" must be a string`)
    }
    if (key === 'status' && !NOTEBOOK_STATUSES.includes(value)) {
      throw new NotebookError(
        'notebook/invalid-patch',
        `notebook status "${value}" is not one of: ${NOTEBOOK_STATUSES.join(', ')}`,
      )
    }
    clean[key] = value
  }
  return clean
}

/**
 * Apply a validated patch to a row, stamping writer and time. The row's
 * identity fields (sessionId, projectId) are never touched by a patch.
 */
export function applyPatch(row, cleanPatch, by, updatedAt) {
  return { ...row, ...cleanPatch, updatedAt, updatedBy: by }
}

/**
 * Load-time record gate used as the storage domain's value schema. The domain
 * runtime only calls `.parse`, so a hand-rolled validator replaces a zod
 * dependency that plugin code cannot reliably resolve. Missing text fields
 * fall back to their defaults so older records stay readable.
 */
export function parseRow(value) {
  if (!isPlainObject(value)) {
    throw new NotebookError('notebook/invalid-row', 'notebook row must be a plain object')
  }
  if (typeof value.sessionId !== 'string' || value.sessionId === '') {
    throw new NotebookError('notebook/invalid-row', 'notebook row requires a non-empty sessionId')
  }
  const status = value.status ?? 'idle'
  if (!NOTEBOOK_STATUSES.includes(status)) {
    throw new NotebookError('notebook/invalid-row', `notebook row has unknown status "${String(value.status)}"`)
  }
  const updatedBy = value.updatedBy === 'user' ? 'user' : 'agent'
  const text = (field) => (typeof value[field] === 'string' ? value[field] : '')
  return {
    sessionId: value.sessionId,
    projectId: text('projectId'),
    title: text('title'),
    purpose: text('purpose'),
    status,
    background: text('background'),
    progress: text('progress'),
    takeaway: text('takeaway'),
    blockers: text('blockers'),
    next: text('next'),
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '',
    updatedBy,
  }
}
