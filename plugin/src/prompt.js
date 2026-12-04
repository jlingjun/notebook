/**
 * Project Notebook — system prompt convention (ticket 09).
 *
 * The update protocol is agent behavior, and the strongest behavior channel
 * is the system prompt itself: this section lands in every session's
 * assembly through ctx.systemPrompt.section() and disappears with the
 * plugin. Tool descriptions stay the reference; this text is the trigger.
 */

export const PROMPT_SECTION_NAME = 'notebook:convention'

/** After the built-in tool sections (1000–2900), before MCP servers (3100). */
export const PROMPT_SECTION_ORDER = 2950

export const PROMPT_SECTION_TEXT =
  'Project Notebook: this session has a persistent notebook entry the project owner watches in the Notebook panel. ' +
  'Update it with notebook_update whenever the entry no longer represents the conversation\'s current state — ' +
  'a conclusion or decision, a changed direction, a milestone, a blocker, or wrapping up. ' +
  'Field protocol: before writing a new progress, fold the still-relevant content of the old progress into background and pass both together; ' +
  'progress holds only the latest increment; takeaway records important findings; update title when the conversation\'s focus evolves.'

/**
 * Register the convention section in the system prompt. The section API
 * already returns the cordis effect disposer, so this is one effect.
 */
export function registerPromptConvention(ctx) {
  return ctx.effect(
    () =>
      ctx.systemPrompt.section({
        name: PROMPT_SECTION_NAME,
        order: PROMPT_SECTION_ORDER,
        text: PROMPT_SECTION_TEXT,
      }),
    'notebook: prompt convention',
  )
}
