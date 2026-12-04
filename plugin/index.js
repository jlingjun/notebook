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
import { registerPromptConvention } from './src/prompt.js'
import { notebookGetTool, notebookListTool, notebookUpdateTool } from './src/tools.js'

export const inject = ['storageDomain', 'tools', 'sessions', 'systemPrompt']

export function apply(ctx) {
  const service = new NotebookService(ctx)
  // ticket 07: session lifecycle events also wake the watch stream — sessions
  // join, end, get deleted, archived or unarchived without any notebook write.
  service.attachLifecycle()

  ctx.effect(() => ctx.reflect.provide('notebook', service), 'notebook: provide service')
  ctx.effect(() => async () => {
    await service.close()
  }, 'notebook: close storage domain')

  ctx.tools.register(notebookGetTool(service))
  ctx.tools.register(notebookUpdateTool(service))
  ctx.tools.register(notebookListTool(service))

  // ticket 09: the update convention belongs in every session's system
  // prompt — tool descriptions alone proved too weak a channel.
  registerPromptConvention(ctx)
}
