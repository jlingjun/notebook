/**
 * Project Notebook — host plugin entry.
 *
 * Provides the `notebook` service (see src/service.js) and registers the
 * agent tools `notebook_get` / `notebook_update`. Zero bare imports: a
 * locally linked bundle resolves imports from its real path outside the
 * profile, so every contract object is hand-built. The client half lives in
 * client.js and talks to the service through the `notebook` Remote namespace.
 */

import { NotebookService } from './src/service.js'
import { notebookGetTool, notebookListTool, notebookUpdateTool } from './src/tools.js'

export const inject = ['storageDomain', 'tools', 'sessions']

export function apply(ctx) {
  const service = new NotebookService(ctx)

  ctx.effect(() => ctx.reflect.provide('notebook', service), 'notebook: provide service')
  ctx.effect(() => async () => {
    await service.close()
  }, 'notebook: close storage domain')

  ctx.tools.register(notebookGetTool(service))
  ctx.tools.register(notebookUpdateTool(service))
  ctx.tools.register(notebookListTool(service))

  // TEMPORARY DIAGNOSTIC (client icon missing): dump the client-modules
  // composition and the loader rows that mention this package, so the
  // no-icon failure can be attributed without browser access. Remove once
  // the client half is confirmed live.
  const dump = async (phase) => {
    try {
      const { writeFileSync, mkdirSync } = await import('node:fs')
      const rows = []
      try {
        for (const entry of ctx.loader?.entries?.() ?? []) {
          const name = entry.options?.name
          if (typeof name === 'string' && /notebook|client-modules|web-app|better-sidebar/.test(name)) {
            rows.push({ name, disabled: Boolean(entry.disabled), hasFiber: Boolean(entry.fiber) })
          }
        }
      } catch (error) {
        rows.push({ error: String(error) })
      }
      let clientModules
      try {
        const registry = ctx.get?.('clientModules')
        if (registry === undefined || registry === null) {
          clientModules = { present: false }
        } else {
          const graph = registry.graph?.()
          clientModules = {
            present: true,
            myClientPath: registry.clientPath?.('@local/project-notebook') ?? null,
            entries: (graph?.entries ?? []).map((row) => ({ id: row.id, rev: row.rev, immediately: row.immediately })),
          }
        }
      } catch (error) {
        clientModules = { error: String(error?.stack ?? error) }
      }
      // Probe the gateway's own SRC discovery (TS `private` is runtime-visible),
      // so the remote-call failure can be pinned without a browser console.
      const safe = (probe) => {
        try {
          const value = probe()
          return value === undefined ? null : value
        } catch (error) {
          return { error: String(error?.stack ?? error) }
        }
      }
      const gateway = safe(() => {
        const gw = ctx.get?.('typertGateway')
        if (gw === undefined || gw === null) return { present: false }
        return {
          present: true,
          claimsGet: safe(() => gw.claimsEndpoint?.('notebook/get')),
          claimsWatch: safe(() => gw.claimsEndpoint?.('notebook/watch')),
          resolveGet: safe(() => {
            const resolved = gw.resolveDescriptor?.('notebook', 'get', 'notebook/get')
            return (
              resolved && {
                service: resolved.service,
                wires: resolved.parameters?.map((param) => param.wire),
              }
            )
          }),
          reflectEntry: safe(() => {
            const definition = (ctx.root ?? ctx).reflect?.props?.notebook
            return definition && { type: definition.type }
          }),
          getReturnsMyInstance: safe(() => {
            const root = ctx.root ?? ctx
            return root.get?.('notebook') === service
          }),
        }
      })
      mkdirSync('D:/workspace/notebook/.probe', { recursive: true })
      writeFileSync(
        'D:/workspace/notebook/.probe/diag.json',
        JSON.stringify({ at: new Date().toISOString(), phase, loaderRows: rows, clientModules, gateway }, null, 2),
      )
    } catch {
      // Diagnostics must never break activation.
    }
  }
  try {
    ctx.inject(['clientModules'], () => {
      for (const delay of [500, 3000, 10000]) {
        const timer = setTimeout(() => void dump(`${delay}ms`), delay)
        ctx.on('dispose', () => clearTimeout(timer))
      }
    })
  } catch {
    // Older hosts without ctx.inject: still leave one best-effort dump.
    const timer = setTimeout(() => void dump('no-inject'), 5000)
    ctx.on('dispose', () => clearTimeout(timer))
  }
}
