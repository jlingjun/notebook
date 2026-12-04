/**
 * Project Notebook — client plugin entry.
 *
 * Loaded through window.__ModuleLoader__ (dsh-client-modules), so the factory
 * stays side-effect-free and every registration happens inside apply, bound
 * to the plugin's lifecycle. Talks to the host `notebook` service through a
 * hand-written Remote contribution (see NOTEBOOK_REMOTE): descriptors satisfy
 * the typert registry's validateInvocation (service key, strict codecs with
 * typeSymbol + create) and the client gateway's shape checks; results carry
 * no decode, so values arrive as raw JSON.
 *
 * Live refresh uses the `notebook/watch` typert stream: the gateway's
 * forwarded-event allowlist is closed to plugins, while stream Remote methods
 * are first-class. One subscription per selected project; the host re-yields
 * the full project view after every persisted write.
 */

window.__ModuleLoader__.load({
  id: '@local/project-notebook',
  factory(require) {
    const React = require('react')
    const { z } = require('zod')
    const h = React.createElement

    const NS = 'project-notebook'
    const PANEL_ID = 'notebook'

    const zh = {
      panel: '记事本',
      'panel.title': '项目记事本',
      'panel.refresh': '刷新',
      'panel.loading': '加载中…',
      'panel.error': '读取失败',
      'panel.retry': '重试',
      'panel.project': '项目',
      'panel.noProjects': '当前没有可用的项目。',
      'panel.noSession': '当前没有选中的会话',
      'action.edit': '编辑',
      'action.write': '写一条',
      'action.save': '保存',
      'action.saving': '保存中…',
      'action.cancel': '取消',
      'panel.saveError': '保存失败',
      'panel.empty': '此项目还没有会话记录。',
      'entry.untitled': '未命名的会话',
      'entry.placeholder': '暂无总结',
      'entry.inherited': '继承自父会话',
      'entry.inheritedNotice': '保存后将成为本会话自己的记录，不影响父会话。',
      'entry.orphan': '已删除',
      'entry.orphanHint': '所属会话已被删除，条目按设计保留。',
      'field.title': '标题',
      'field.status': '状态',
      'field.purpose': '目标',
      'field.progress': '进展',
      'field.blockers': '阻塞',
      'field.next': '下一步',
      'status.active': '进行中',
      'status.blocked': '已阻塞',
      'status.done': '已完成',
      'status.idle': '空闲',
      'writer.agent': '智能体',
      'writer.user': '用户',
      'meta.updated': '更新于 {time} · 写者：{by}',
      'meta.by': '写者：{by}',
      'dot.aria': '记事本状态：{status}',
      'menu.open': '打开项目记事本',
    }

    const en = {
      panel: 'Notebook',
      'panel.title': 'Project notebook',
      'panel.refresh': 'Refresh',
      'panel.loading': 'Loading…',
      'panel.error': 'Failed to load the notebook',
      'panel.retry': 'Retry',
      'panel.project': 'Project',
      'panel.noProjects': 'No projects available.',
      'panel.noSession': 'No session is selected',
      'action.edit': 'Edit',
      'action.write': 'Write one',
      'action.save': 'Save',
      'action.saving': 'Saving…',
      'action.cancel': 'Cancel',
      'panel.saveError': 'Save failed',
      'panel.empty': 'No session entries in this project yet.',
      'entry.untitled': 'Untitled session',
      'entry.placeholder': 'No summary yet',
      'entry.inherited': 'Inherited from parent',
      'entry.inheritedNotice': 'Saving creates this session’s own entry; the parent is untouched.',
      'entry.orphan': 'Deleted',
      'entry.orphanHint': 'The owning session was deleted; the entry is kept by design.',
      'field.title': 'Title',
      'field.status': 'Status',
      'field.purpose': 'Purpose',
      'field.progress': 'Progress',
      'field.blockers': 'Blockers',
      'field.next': 'Next',
      'status.active': 'Active',
      'status.blocked': 'Blocked',
      'status.done': 'Done',
      'status.idle': 'Idle',
      'writer.agent': 'Agent',
      'writer.user': 'User',
      'meta.updated': 'Updated {time} · by {by}',
      'meta.by': 'Written by {by}',
      'dot.aria': 'Notebook status: {status}',
      'menu.open': 'Open project notebook',
    }

    // Real theme tokens only (dsh-client-ui-theme design-platform.css):
    // success = green, done = violet, error = red, tertiary label = grey.
    const STATUS_COLORS = {
      active: 'var(--dsw-alias-state-success-primary)',
      blocked: 'var(--dsw-alias-state-error-primary)',
      done: 'var(--dsw-alias-state-done-primary)',
      idle: 'var(--dsw-alias-label-tertiary)',
    }

    // Deep-link requests: the session context menu asks the panel to open
    // pre-selected to one project. Factory scope because the menu item and
    // the panel are separate slot occurrences sharing this module; a request
    // made before the panel mounts is consumed by its projects effect.
    let pendingProjectId = null
    const projectRequestListeners = new Set()
    const requestProject = (id) => {
      pendingProjectId = id
      for (const listener of [...projectRequestListeners]) {
        try {
          listener(id)
        } catch {
          // A listener's failure must not break the others.
        }
      }
    }
    const consumePendingProject = () => {
      const id = pendingProjectId
      pendingProjectId = null
      return id
    }

    const COLORS = {
      secondary: 'var(--dsw-alias-label-secondary)',
      tertiary: 'var(--dsw-alias-label-tertiary)',
      border: 'var(--dsw-alias-border-l3)',
      accent: 'var(--dsw-alias-state-business-primary)',
      error: 'var(--dsw-alias-state-error-primary)',
    }

    /**
     * Inline styles cannot express :hover/:focus-visible, so interactive
     * elements track both states and merge them in. This is the plugin-legal
     * substitute for the builtins' CSS modules (no foreign imports allowed).
     */
    function useInteractive() {
      const [hovered, setHovered] = React.useState(false)
      const [focused, setFocused] = React.useState(false)
      return {
        hovered,
        focused,
        handlers: {
          onMouseEnter: () => setHovered(true),
          onMouseLeave: () => setHovered(false),
          onFocus: () => setFocused(true),
          onBlur: () => setFocused(false),
        },
      }
    }

    const FOCUS_OUTLINE =
      '2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary))'

    /** Secondary capsule button in the builtins' scale (0.5px hairline border). */
    function GhostButton({ label, onClick, disabled, stopPropagation }) {
      const { hovered, focused, handlers } = useInteractive()
      return h('button', {
        type: 'button',
        disabled: disabled === true,
        onClick: (event) => {
          if (stopPropagation === true) event.stopPropagation()
          onClick(event)
        },
        ...handlers,
        style: {
          height: 28,
          fontSize: 12,
          padding: '0 12px',
          borderRadius: 14,
          border: `0.5px solid ${COLORS.border}`,
          background: hovered && disabled !== true ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent',
          color: 'var(--dsw-alias-label-primary)',
          cursor: disabled === true ? 'default' : 'pointer',
          outline: focused ? FOCUS_OUTLINE : 'none',
          outlineOffset: 2,
          flexShrink: 0,
        },
      }, label)
    }

    /** Centered tertiary empty/loading line, matching the builtins' .empty pattern. */
    function EmptyState({ text }) {
      return h('p', {
        style: { textAlign: 'center', padding: '48px 20px', margin: 0, fontSize: 14, color: COLORS.tertiary },
      }, text)
    }

    /** Error notice box, matching the builtins' .notice pattern. */
    function NoticeBox({ children }) {
      return h('div', {
        style: {
          padding: '12px 14px',
          borderRadius: 10,
          background: 'var(--dsw-alias-bg-layer-1)',
          fontSize: 13,
          lineHeight: '20px',
        },
      }, children)
    }

    /**
     * Hand-written equivalent of the generated typert remote-client module.
     * Both consumers are satisfied: the client gateway checks codec.mode is
     * 'strict' and skips decoding when result.decode is absent (raw JSON),
     * while typert.remotes.register runs validateInvocation, which requires a
     * service key and strict codecs carrying typeSymbol + create. `watch` is
     * a stream method: calls resolve to a stream handle whose async iteration
     * yields project view frames.
     */
    const STRING_CODEC = Object.freeze({ mode: 'strict', typeSymbol: 'string', create: () => z.string() })
    const UNKNOWN_CODEC = Object.freeze({ mode: 'strict', typeSymbol: 'unknown', create: () => z.unknown() })
    const jsonParam = (name, codec = STRING_CODEC) =>
      Object.freeze({ name, wire: name, source: 'json', codec, strictCodec: codec })
    const descriptor = (method, parameters, extra) =>
      Object.freeze({
        id: `notebook/${method}`,
        service: 'notebook',
        namespace: 'notebook',
        method,
        invocation: Object.freeze({ kind: 'direct' }),
        parameters,
        result: UNKNOWN_CODEC,
        ...extra,
      })
    const NOTEBOOK_REMOTE = Object.freeze({
      package: '@local/project-notebook',
      descriptors: [
        descriptor('get', [jsonParam('session_id')]),
        descriptor('projects', []),
        descriptor('default_project', [jsonParam('session_id')]),
        descriptor('view', [jsonParam('project_id')]),
        descriptor('update', [jsonParam('session_id'), jsonParam('patch', UNKNOWN_CODEC)]),
        descriptor('watch', [jsonParam('project_id')], { mode: 'stream' }),
      ],
    })

    /** The session currently shown in the conversation's main view. */
    function selectMainSession(state) {
      if (state === undefined || state.byId === undefined) return undefined
      for (const id of state.ids) {
        const row = state.byId[id]
        if (row !== undefined && row.retainedBy !== undefined && (row.retainedBy.mainView ?? 0) > 0) return id
      }
      return undefined
    }

    const selectSummaries = (state) => state?.byId
    const fallbackUseSessions = () => undefined

    /**
     * One entry fetch (the status dot). Remote calls resolve to
     * {ok, value} | {ok, error} instead of throwing, so both shapes land in
     * the same state machine. `refresh` re-runs the fetch.
     */
    function useNotebookEntry(face, sessionId) {
      const [state, setState] = React.useState({ phase: 'idle', entry: null })
      const [tick, setTick] = React.useState(0)
      React.useEffect(() => {
        if (sessionId === undefined) {
          setState({ phase: 'none', entry: null })
          return undefined
        }
        let alive = true
        setState({ phase: 'loading', entry: null })
        const load = () => {
          Promise.resolve(face.load(sessionId)).then(
            (result) => {
              if (!alive) return
              if (result !== undefined && result !== null && result.ok === true) {
                // ticket 04: get resolves to { row, inheritedFrom } — the dot
                // shows the inherited parent's status when the session is an
                // unwritten fork.
                setState({ phase: 'ready', entry: result.value?.row ?? null })
              } else {
                setState({ phase: 'error', entry: null })
              }
            },
            () => {
              if (alive) setState({ phase: 'error', entry: null })
            },
          )
        }
        load()
        const dispose = face.onReset(load)
        return () => {
          alive = false
          dispose()
        }
      }, [face, sessionId, tick])
      const refresh = React.useCallback(() => setTick((value) => value + 1), [])
      return [state, refresh]
    }

    function StatusDot({ status }) {
      return h('span', {
        style: {
          display: 'inline-block',
          width: 8,
          height: 8,
          borderRadius: '50%',
          flexShrink: 0,
          background: STATUS_COLORS[status] ?? STATUS_COLORS.idle,
        },
      })
    }

    function EntryField({ label, value }) {
      if (value === '') return null
      return h('div', { style: { marginBottom: 10 } },
        h('div', {
          style: { fontSize: 12, fontWeight: 600, color: COLORS.secondary, marginBottom: 4 },
        }, label),
        h('div', { style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, value),
      )
    }

    /** Expanded entry detail: writer line plus the four content fields. */
    function EntryDetail({ entry, t }) {
      return h('div', { style: { padding: '2px 4px 12px 20px' } },
        h('div', { style: { fontSize: 12, color: COLORS.tertiary, marginBottom: 10 } },
          t('meta.by', { by: t(`writer.${entry.updatedBy}`) })),
        h(EntryField, { label: t('field.purpose'), value: entry.purpose }),
        h(EntryField, { label: t('field.progress'), value: entry.progress }),
        h(EntryField, { label: t('field.blockers'), value: entry.blockers }),
        h(EntryField, { label: t('field.next'), value: entry.next }),
      )
    }

    const FORM_FIELDS = [
      ['title', 'input'],
      ['purpose', 'textarea'],
      ['progress', 'textarea'],
      ['blockers', 'textarea'],
      ['next', 'textarea'],
    ]

    const EDITABLE_FIELD_KEYS = {
      title: 'field.title',
      purpose: 'field.purpose',
      progress: 'field.progress',
      blockers: 'field.blockers',
      next: 'field.next',
    }

    /**
     * Inline edit form (ticket 03): the project owner edits any entry. Saves
     * every field (including '' to clear); the host re-validates the patch
     * and stamps updatedBy 'user' itself.
     */
    function FormField({ label, children }) {
      return h('div', { style: { marginBottom: 10 } },
        h('div', { style: { fontSize: 12, fontWeight: 600, color: COLORS.secondary, marginBottom: 4 } }, label),
        children,
      )
    }

    /** Text input/textarea with hover and focus border states. */
    function FormInput({ kind, value, onChange }) {
      const { hovered, focused, handlers } = useInteractive()
      const style = {
        width: '100%',
        boxSizing: 'border-box',
        font: 'inherit',
        fontSize: 13,
        padding: '6px 10px',
        border: `0.5px solid ${focused ? COLORS.accent : hovered ? 'var(--dsw-alias-border-l2)' : COLORS.border}`,
        borderRadius: 12,
        background: 'var(--dsw-alias-bg-base)',
        color: 'inherit',
        outline: 'none',
        ...(kind === 'textarea' ? { resize: 'vertical' } : {}),
      }
      return kind === 'input'
        ? h('input', { type: 'text', value, onChange, ...handlers, style })
        : h('textarea', { value, onChange, rows: 2, ...handlers, style })
    }

    function EntryForm({ initial, t, onSave, onCancel, saving, error, inherited }) {
      const [fields, setFields] = React.useState(initial)
      const set = (key) => (event) => setFields({ ...fields, [key]: event.target.value })
      return h('div', { style: { padding: '2px 4px 12px 20px' } },
        // ticket 04: editing an inherited entry forks it into the child
        // session — say so before the owner hits save.
        inherited === true
          ? h('p', { style: { fontSize: 12, color: COLORS.secondary, margin: '0 0 10px' } },
              t('entry.inheritedNotice'))
          : null,
        h(FormField, { label: t('field.status') },
          h('select', {
            value: fields.status,
            onChange: set('status'),
            style: {
              font: 'inherit',
              fontSize: 13,
              padding: '6px 10px',
              border: `0.5px solid ${COLORS.border}`,
              borderRadius: 12,
              background: 'var(--dsw-alias-bg-base)',
              color: 'inherit',
            },
          },
            ['active', 'blocked', 'done', 'idle'].map((status) =>
              h('option', { key: status, value: status }, t(`status.${status}`))),
          ),
        ),
        FORM_FIELDS.map(([key, kind]) =>
          h(FormField, { key, label: t(EDITABLE_FIELD_KEYS[key]) },
            h(FormInput, { kind, value: fields[key], onChange: set(key) }),
          )),
        error === null
          ? null
          : h('p', { style: { color: COLORS.error, margin: '0 0 8px' } },
              `${t('panel.saveError')}: ${error}`),
        h('div', { style: { display: 'flex', gap: 8 } },
          h('button', {
            type: 'button',
            disabled: saving,
            onClick: () => onSave(fields),
            style: {
              height: 28,
              fontSize: 12,
              padding: '0 12px',
              border: 'none',
              borderRadius: 14,
              background: COLORS.accent,
              color: 'var(--dsw-alias-label-on-color)',
              cursor: saving ? 'default' : 'pointer',
              opacity: saving ? 0.6 : 1,
              flexShrink: 0,
            },
          }, saving ? t('action.saving') : t('action.save')),
          h(GhostButton, { label: t('action.cancel'), onClick: onCancel, disabled: saving }),
        ),
      )
    }

    /**
     * One project session: collapsible row with status dot, title, update meta.
     * Sessions that never wrote an entry collapse to the placeholder text.
     * Every row offers the owner an inline edit form (ticket 03).
     */
    function EntryRow({ item, summary, inheritedFromTitle, t, face, expanded, onToggle }) {
      const entry = item.entry
      const orphan = item.orphan === true
      const [editing, setEditing] = React.useState(false)
      const [saving, setSaving] = React.useState(false)
      const [saveError, setSaveError] = React.useState(null)
      const displayTitle =
        entry !== null && entry.title !== ''
          ? entry.title
          : summary !== undefined && summary.displayTitle !== ''
            ? summary.displayTitle
            : t('entry.untitled')
      const time =
        entry === null || entry.updatedAt === '' ? '' : new Date(entry.updatedAt).toLocaleString()

      const startEdit = (event) => {
        event.stopPropagation()
        setSaveError(null)
        setEditing(true)
        onToggle(true)
      }
      const save = async (fields) => {
        setSaving(true)
        setSaveError(null)
        try {
          const result = await face.update(item.sessionId, fields)
          if (result !== undefined && result !== null && result.ok === true) {
            setEditing(false)
          } else {
            setSaveError(result?.error?.message ?? String(result?.error ?? 'unknown'))
          }
        } catch (error) {
          setSaveError(error?.message ?? String(error))
        } finally {
          setSaving(false)
        }
      }

      const rowHover = useInteractive()
      // Empty rows have nothing to expand: one click goes straight to the
      // write form (no chevron, no duplicated placeholder).
      const onRowClick = entry === null ? startEdit : () => onToggle()

      return h('div', { style: { borderBottom: `0.5px solid ${COLORS.border}` } },
        h('button', {
          type: 'button',
          onClick: onRowClick,
          'aria-expanded': expanded,
          ...rowHover.handlers,
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            width: '100%',
            padding: '10px 8px',
            background: rowHover.hovered ? 'var(--dsw-alias-interactive-bg-hover)' : 'none',
            border: 'none',
            borderRadius: 12,
            cursor: 'pointer',
            textAlign: 'left',
            color: 'inherit',
            font: 'inherit',
            outline: rowHover.focused ? FOCUS_OUTLINE : 'none',
            outlineOffset: -2,
            // ticket 05: orphan rows (deleted sessions) read greyed-out; the
            // entry is still readable and editable underneath.
            opacity: orphan ? 0.55 : 1,
          },
        },
          h(StatusDot, { status: orphan ? 'idle' : entry?.status ?? 'idle' }),
          h('span', {
            style: {
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontWeight: entry === null ? 400 : 600,
              color: entry === null ? COLORS.secondary : 'inherit',
            },
          }, displayTitle),
          // ticket 04: an inherited parent entry is marked so it reads
          // differently from the session's own entry.
          item.inheritedFrom != null
            ? h('span', {
                title: inheritedFromTitle ?? item.inheritedFrom,
                style: {
                  fontSize: 11,
                  padding: '0 6px',
                  borderRadius: 10,
                  border: `0.5px solid ${COLORS.border}`,
                  color: COLORS.secondary,
                  flexShrink: 0,
                },
              }, t('entry.inherited'))
            : null,
          // ticket 05 (Q7): orphan entries — the owning session was deleted —
          // keep their content, marked「已删除」.
          orphan
            ? h('span', {
                title: t('entry.orphanHint'),
                style: {
                  fontSize: 11,
                  padding: '0 6px',
                  borderRadius: 10,
                  border: `0.5px solid ${COLORS.border}`,
                  color: COLORS.tertiary,
                  flexShrink: 0,
                },
              }, t('entry.orphan'))
            : null,
          entry === null
            ? null
            : h('span', { style: { fontSize: 12, color: COLORS.tertiary, flexShrink: 0 } }, time),
          entry === null
            ? null
            : h('span', { 'aria-hidden': true, style: { fontSize: 12, color: COLORS.tertiary, flexShrink: 0 } },
                expanded ? '▾' : '▸'),
        ),
        expanded
          ? editing
            ? h(EntryForm, {
                initial: {
                  title: entry?.title ?? '',
                  status: entry?.status ?? 'idle',
                  purpose: entry?.purpose ?? '',
                  progress: entry?.progress ?? '',
                  blockers: entry?.blockers ?? '',
                  next: entry?.next ?? '',
                },
                t,
                saving,
                error: saveError,
                inherited: item.inheritedFrom != null,
                onSave: save,
                onCancel: () => setEditing(false),
              })
            : h('div', { style: orphan ? { opacity: 0.55 } : undefined },
                entry === null
                  ? h('p', { style: { padding: '0 4px 0 20px', margin: '0 0 8px', color: COLORS.tertiary } },
                      t('entry.placeholder'))
                  : h(EntryDetail, { entry, t }),
                h('div', { style: { padding: '0 4px 12px 20px' } },
                  h(GhostButton, {
                    label: entry === null ? t('action.write') : t('action.edit'),
                    onClick: startEdit,
                    stopPropagation: true,
                  })),
              )
          : null,
      )
    }

    /** Flatten a RemoteResult error (or thrown value) into a readable line. */
    function describeError(error) {
      if (error === undefined || error === null) return ''
      const parts = [error.code ?? error.name, error.message].filter(
        (part) => typeof part === 'string' && part !== '')
      return parts.length === 0 ? String(error) : parts.join(': ')
    }

    /**
     * Main panel (project level): picker + the project's sessions with their
     * entries, kept live by the notebook/watch stream.
     */
    function NotebookPanel(props) {
      const t = props.t
      const face = props.face
      const useSessions = props.useSessions ?? fallbackUseSessions
      const sessionId = useSessions(selectMainSession)
      const summaries = useSessions(selectSummaries) ?? {}

      const [tick, setTick] = React.useState(0)
      const [projectsState, setProjectsState] = React.useState({ phase: 'loading', projects: [] })
      const [projectId, setProjectId] = React.useState(undefined)
      const [view, setView] = React.useState({ phase: 'loading', items: [] })
      const [expanded, setExpanded] = React.useState(() => new Set())

      // Load the project list; default the picker to the active session's
      // workspace, falling back to the first project. A namespace that is
      // still mounting (no captured mount failure) retried a few times on
      // its own; a real mount failure surfaces immediately.
      const autoRetries = React.useRef(0)
      React.useEffect(() => {
        let alive = true
        let retryTimer
        setProjectsState({ phase: 'loading', projects: [] })
        const run = async () => {
          const result = await face.projects()
          if (!alive) return
          if (result === undefined || result === null || result.ok !== true) {
            setProjectsState({ phase: 'error', projects: [], detail: describeError(result?.error) })
            if (result?.error?.code === 'notebook/namespace-missing' && autoRetries.current < 20) {
              autoRetries.current += 1
              retryTimer = setTimeout(() => {
                if (alive) setTick((value) => value + 1)
              }, 1000)
            }
            return
          }
          autoRetries.current = 0
          const projects = result.value ?? []
          let chosen
          // A deep link (session context menu) outranks the default rule.
          const pending = consumePendingProject()
          if (pending !== null && projects.some((project) => project.id === pending)) {
            chosen = pending
          } else if (sessionId !== undefined) {
            const owned = await face.defaultProject(sessionId)
            if (!alive) return
            if (owned !== undefined && owned !== null && owned.ok === true && typeof owned.value === 'string') {
              chosen = owned.value
            }
          }
          if (chosen === undefined || !projects.some((project) => project.id === chosen)) {
            chosen = projects.length === 0 ? undefined : projects[0].id
          }
          setProjectsState({ phase: 'ready', projects })
          setProjectId((current) =>
            current !== undefined && projects.some((project) => project.id === current) ? current : chosen)
        }
        Promise.resolve(run()).catch((error) => {
          if (alive) setProjectsState({ phase: 'error', projects: [], detail: describeError(error) })
        })
        const disposeReset = face.onReset(() => setTick((value) => value + 1))
        return () => {
          alive = false
          if (retryTimer !== undefined) clearTimeout(retryTimer)
          disposeReset()
        }
      }, [face, sessionId, tick])

      // Subscribe to the selected project's live view.
      React.useEffect(() => {
        if (projectId === undefined) {
          setView({ phase: 'none', items: [] })
          return undefined
        }
        let alive = true
        let handle
        let timer
        setView({ phase: 'loading', items: [] })
        // Reconnect loop: transient drops retry with capped backoff so the
        // panel recovers on its own instead of dying at the first hiccup.
        const run = async () => {
          let attempt = 0
          let lastError
          while (alive) {
            try {
              handle = await face.watch(projectId)
              attempt = 0
              lastError = undefined
              for await (const frame of handle) {
                if (!alive) return
                setView({ phase: 'ready', items: frame?.items ?? [] })
              }
            } catch (error) {
              handle = undefined
              lastError = error
            }
            if (!alive) return
            setView({ phase: 'error', items: [], detail: describeError(lastError) })
            const delay = Math.min(1000 * 2 ** attempt, 15000)
            attempt += 1
            await new Promise((resolve) => {
              timer = setTimeout(resolve, delay)
            })
          }
        }
        Promise.resolve(run()).catch((error) => {
          if (alive) setView({ phase: 'error', items: [], detail: describeError(error) })
        })
        return () => {
          alive = false
          if (timer !== undefined) clearTimeout(timer)
          handle?.dispose?.()
        }
      }, [face, projectId, tick])

      // Deep links that arrive while the panel is already open switch the
      // selection live; ones that arrive earlier are consumed above.
      React.useEffect(() => {
        const listener = (id) => {
          consumePendingProject()
          setProjectId(id)
        }
        projectRequestListeners.add(listener)
        return () => {
          projectRequestListeners.delete(listener)
        }
      }, [])

      const refresh = React.useCallback(() => setTick((value) => value + 1), [])
      const toggle = React.useCallback((id, forceOpen) => {
        setExpanded((current) => {
          const next = new Set(current)
          if (forceOpen === true) next.add(id)
          else if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }, [])

      let body
      if (projectsState.phase === 'loading') {
        body = h(EmptyState, { text: t('panel.loading') })
      } else if (projectsState.phase === 'error') {
        body = h(NoticeBox, null,
          h('p', { style: { margin: '0 0 8px' } }, t('panel.error')),
          projectsState.detail
            ? h('p', { style: { margin: '0 0 8px', fontSize: 12, color: 'var(--dsw-alias-label-tertiary)', wordBreak: 'break-all' } }, projectsState.detail)
            : null,
          h(GhostButton, { label: t('panel.retry'), onClick: refresh }),
        )
      } else if (projectsState.projects.length === 0) {
        body = h(EmptyState, { text: t('panel.noProjects') })
      } else if (view.phase === 'loading' || view.phase === 'none') {
        body = h(EmptyState, { text: t('panel.loading') })
      } else if (view.phase === 'error') {
        body = h(NoticeBox, null,
          h('p', { style: { margin: '0 0 8px' } }, t('panel.error')),
          view.detail
            ? h('p', { style: { margin: '0 0 8px', fontSize: 12, color: 'var(--dsw-alias-label-tertiary)', wordBreak: 'break-all' } }, view.detail)
            : null,
          h(GhostButton, { label: t('panel.retry'), onClick: refresh }),
        )
      } else if (view.items.length === 0) {
        body = h(EmptyState, { text: t('panel.empty') })
      } else {
        body = h('div', null,
          view.items.map((item) =>
            h(EntryRow, {
              key: item.sessionId,
              item,
              summary: summaries[item.sessionId],
              // ticket 04: name the entry source — the parent session's own
              // title, its sidebar display title, or finally its id.
              inheritedFromTitle: item.inheritedFrom == null
                ? null
                : view.items.find((candidate) => candidate.sessionId === item.inheritedFrom)?.entry?.title
                  ?? summaries[item.inheritedFrom]?.displayTitle
                  ?? item.inheritedFrom,
              t,
              face,
              expanded: expanded.has(item.sessionId),
              onToggle: (forceOpen) => toggle(item.sessionId, forceOpen),
            })),
        )
      }

      // The notebook belongs to a project, so the project's own name is the
      // headline; the generic panel title is only the fallback.
      const currentProject = projectsState.projects.find((project) => project.id === projectId)
      const headerTitle =
        currentProject !== undefined && currentProject.title !== ''
          ? currentProject.title
          : t('panel.title')

      return h('div', {
        style: {
          padding: '0 16px 24px',
          maxWidth: 640,
          margin: '0 auto',
          fontSize: 14,
          lineHeight: 1.6,
          color: 'var(--dsw-alias-label-primary)',
          background: 'var(--dsw-alias-bg-base)',
          minHeight: '100%',
          boxSizing: 'border-box',
        },
      },
        h('div', {
          style: { display: 'flex', alignItems: 'center', gap: 12, paddingTop: 28, marginBottom: 24 },
        },
          h('h2', {
            style: {
              margin: 0,
              fontSize: 20,
              lineHeight: '28px',
              fontWeight: 500,
              flexShrink: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            },
            title: headerTitle,
          }, headerTitle),
          projectsState.phase === 'ready' && projectsState.projects.length > 0
            ? h('label', {
                style: { display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0, fontSize: 12, color: COLORS.secondary },
              },
                t('panel.project'),
                h('select', {
                  value: projectId ?? '',
                  onChange: (event) => {
                    const value = event.target.value
                    setProjectId(value === '' ? undefined : value)
                  },
                  style: {
                    flex: 1,
                    minWidth: 0,
                    font: 'inherit',
                    fontSize: 12,
                    height: 28,
                    padding: '0 8px',
                    border: `0.5px solid ${COLORS.border}`,
                    borderRadius: 8,
                    background: 'var(--dsw-alias-bg-base)',
                    color: 'inherit',
                  },
                },
                  projectsState.projects.map((project) =>
                    h('option', { key: project.id, value: project.id },
                      project.title === '' ? project.id : project.title))),
              )
            : null,
          h(GhostButton, { label: t('panel.refresh'), onClick: refresh }),
        ),
        body,
      )
    }

    /**
     * Session context-menu entry: "open this session's project notebook".
     * Follows the slot's documented contract: a role="menuitem" button that
     * dismisses the shared menu through useMenuOpenState; the menu container
     * styles menuitem buttons, so no inline styles here.
     */
    function NotebookMenuItem(props) {
      const [, setMenuOpen] = props.useMenuOpenState()
      return h('button', {
        type: 'button',
        role: 'menuitem',
        onClick: () => {
          setMenuOpen(false)
          props.face.openPanelForProject(props.sessionId)
        },
      }, props.t('menu.open'))
    }

    /** Status dot injected into the session row's leading seat; click opens the notebook panel. */
    function NotebookDot(props) {
      const [state] = useNotebookEntry(props.face, props.sessionId)
      const dotHover = useInteractive()
      if (state.phase !== 'ready' || state.entry === null) return null
      const status = state.entry.status
      const open = (event) => {
        event.stopPropagation()
        props.face.openPanel()
      }
      // 20px padded hit area around the 8px glyph; Enter/Space work too.
      return h('span', {
        role: 'button',
        tabIndex: 0,
        title: props.t('dot.aria', { status: props.t(`status.${status}`) }),
        onClick: open,
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            open(event)
          }
        },
        ...dotHover.handlers,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 20,
          height: 20,
          flexShrink: 0,
          cursor: 'pointer',
          borderRadius: '50%',
          outline: dotHover.focused ? FOCUS_OUTLINE : 'none',
          outlineOffset: 1,
        },
      },
        h('span', {
          style: {
            display: 'inline-block',
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: STATUS_COLORS[status] ?? STATUS_COLORS.idle,
          },
        }),
      )
    }

    function NotebookIcon({ size }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 3.5, y: 2.5, width: 13, height: 15, rx: 2, stroke: 'currentColor', strokeWidth: 1.5 }),
        h('line', { x1: 7, y1: 6.5, x2: 13, y2: 6.5, stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('line', { x1: 7, y1: 10, x2: 13, y2: 10, stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('line', { x1: 7, y1: 13.5, x2: 11, y2: 13.5, stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
      )
    }

    return {
      inject: ['slots', 'locale', 'remote', 'layout'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'project-notebook: locale')
        const t = ctx.locale.bind(NS)

        // The remote namespace may be absent briefly (mount in flight) or
        // permanently (mount failed): face calls degrade to a typed failure
        // so the panel can show WHY instead of a bare "read failed".
        // Three access paths are tried because the property mechanism behind
        // ctx.remote.notebook has proven unreliable through the dynamic-guard
        // proxy even after the namespace appears in the namespaces map; the
        // map handle and the direct service lookup reach the same service.
        // TEMPORARY DIAGNOSTIC: log which access path wins (once per path)
        // so we know which d369c64 mechanism actually fixed the panel.
        const resolvedPaths = new Set()
        const notePath = (path) => {
          if (resolvedPaths.has(path)) return
          resolvedPaths.add(path)
          try {
            console.info('[project-notebook] namespace resolved via ' + path)
          } catch {
            // Console is best-effort only.
          }
        }
        const namespace = () => {
          try {
            const viaProp = ctx.remote?.notebook
            if (typeof viaProp === 'object' && viaProp !== null) {
              notePath('prop')
              return viaProp
            }
          } catch {
            // Fall through to the map handle.
          }
          try {
            const viaMap = ctx.remote?.namespaces?.get?.('notebook')?.service
            if (typeof viaMap === 'object' && viaMap !== null) {
              notePath('map')
              return viaMap
            }
          } catch {
            // Fall through to the direct service lookup.
          }
          try {
            const viaGet = ctx.get?.('remote.notebook')
            if (typeof viaGet === 'object' && viaGet !== null) {
              notePath('get')
              return viaGet
            }
          } catch {
            // All paths failed.
          }
          return undefined
        }
        // Captured $mount failure, surfaced through face failures so the
        // panel shows the real reason instead of a bare "namespace missing".
        let mountError
        // TEMPORARY DIAGNOSTIC: snapshot the remote service's mount state so
        // the panel error detail shows exactly which link is broken.
        const gatherRemoteDiag = async () => {
          const parts = []
          try {
            const remote = ctx.remote
            parts.push('remote:' + typeof remote)
            try {
              parts.push('ns:[' + [...(remote?.namespaces?.keys?.() ?? [])].join('|') + ']')
            } catch {
              parts.push('ns:?')
            }
            try {
              parts.push('viaProp:' + typeof remote?.notebook)
            } catch {
              parts.push('viaProp:throw')
            }
            try {
              parts.push('viaMap:' + typeof remote?.namespaces?.get?.('notebook')?.service)
            } catch {
              parts.push('viaMap:throw')
            }
            try {
              parts.push('viaGet:' + typeof ctx.get?.('remote.notebook'))
            } catch {
              parts.push('viaGet:throw')
            }
            try {
              parts.push('registered:' + String(ctx.typert?.remotes?.has?.('notebook/get')))
            } catch {
              parts.push('registered:?')
            }
            try {
              parts.push(
                await Promise.race([
                  Promise.resolve(remote?.mutations).then(
                    () => 'chain:ok',
                    () => 'chain:rejected',
                  ),
                  new Promise((resolve) => setTimeout(() => resolve('chain:STUCK'), 400)),
                ]),
              )
            } catch {
              parts.push('chain:?')
            }
          } catch (error) {
            parts.push('diag-failed:' + String(error))
          }
          return parts.join(' ')
        }
        const missingNamespace = async () => {
          const diag = await gatherRemoteDiag()
          try {
            console.warn('[project-notebook] namespace missing; remote state:', diag, mountError ?? '')
          } catch {
            // Console is best-effort only.
          }
          return {
            ok: false,
            error: mountError
              ? {
                  code: 'notebook/mount-failed',
                  message: String(mountError?.stack ?? mountError).slice(0, 300) + ' [' + diag + ']',
                }
              : {
                  code: 'notebook/namespace-missing',
                  message: 'remote.notebook namespace is not mounted [' + diag + ']',
                },
          }
        }

        // A narrow face keeps components independent from the raw context and
        // names exactly which host capabilities this plugin uses.
        const face = {
          load: (sessionId) => namespace()?.get(sessionId) ?? missingNamespace(),
          projects: () => namespace()?.projects() ?? missingNamespace(),
          defaultProject: (sessionId) => namespace()?.default_project(sessionId) ?? missingNamespace(),
          view: (projectId) => namespace()?.view(projectId) ?? missingNamespace(),
          update: (sessionId, patch) => namespace()?.update(sessionId, patch) ?? missingNamespace(),
          watch: (projectId) => {
            const handle = namespace()?.watch(projectId)
            return handle === undefined
              ? Promise.reject(
                  new Error(
                    mountError ? String(mountError) : 'remote.notebook namespace is not mounted',
                  ),
                )
              : handle
          },
          onReset: (listener) => ctx.on('connection/reset', listener),
          openPanel: () => ctx.layout.selectPanel(PANEL_ID),
          // Deep link used by the session context menu: resolve the session's
          // project, pre-select it in the panel, then open the panel.
          openPanelForProject: (sessionId) => {
            void Promise.resolve(face.defaultProject(sessionId)).then((result) => {
              if (result?.ok === true && typeof result.value === 'string') {
                requestProject(result.value)
              }
              ctx.layout.selectPanel(PANEL_ID)
            })
          },
        }

        // Slots register synchronously: the panel icon must never depend on
        // the remote mount succeeding (a $mount failure once hid the icon).
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS, inject: () => ({ face }) }, NotebookPanel))
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 40, locale: NS, label: () => t('panel') }, NotebookIcon))
        ctx.slots.inject('sidebar.session.row.leading', () =>
          ctx.slots.register({ name: 'sidebar.session.row.leading', id: 'notebook-dot', order: 10, locale: NS, inject: () => ({ face }) }, NotebookDot))
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () =>
          ctx.slots.register({ name: 'sidebar.workspaces.session.menu.item', id: 'notebook-open', order: 100, locale: NS, inject: () => ({ face }) }, NotebookMenuItem))

        ctx.effect(async () => {
          try {
            // TEMPORARY DIAGNOSTIC: trace the mount pipeline internals so the
            // browser console shows the exact await that never settles.
            const remote = ctx.remote
            for (const name of ['mountContribution', 'installNamespace', 'createNamespace']) {
              const original = remote?.[name]
              if (typeof original === 'function' && !original.__notebookTraced) {
                const traced = function (...args) {
                  let argLabel = '?'
                  try {
                    argLabel =
                      name === 'mountContribution'
                        ? String(args[0]?.package)
                        : typeof args[0] === 'string'
                          ? args[0]
                          : '?'
                    console.log('[project-notebook] trace enter', name, argLabel)
                  } catch {}
                  const result = original.apply(this, args)
                  if (result instanceof Promise) {
                    result.then(
                      () => {
                        try {
                          console.log('[project-notebook] trace exit', name, argLabel)
                        } catch {}
                      },
                      (error) => {
                        try {
                          console.log('[project-notebook] trace throw', name, argLabel, String(error))
                        } catch {}
                      },
                    )
                  } else {
                    try {
                      console.log('[project-notebook] trace exit-sync', name, argLabel)
                    } catch {}
                  }
                  return result
                }
                traced.__notebookTraced = true
                try {
                  remote[name] = traced
                } catch {
                  // Tracing is best-effort; never break the mount over it.
                }
              }
            }
            const unmount = await ctx.remote.$mount(NOTEBOOK_REMOTE)
            mountError = undefined
            return () => { if (typeof unmount === 'function') void unmount() }
          } catch (error) {
            mountError = error
            try {
              console.error('[project-notebook] remote $mount failed', error)
            } catch {
              // Console is best-effort only.
            }
            return undefined
          }
        }, 'project-notebook: remote namespace')
      },
    }
  },
})
