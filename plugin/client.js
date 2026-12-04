/**
 * Project Notebook — client plugin entry.
 *
 * Loaded through window.__ModuleLoader__ (dsh-client-modules), so the factory
 * stays side-effect-free and every registration happens inside apply, bound
 * to the plugin's lifecycle. Talks to the host `notebook` service through a
 * hand-written Remote contribution (see NOTEBOOK_REMOTE): the browser module
 * table has no zod factory for us, so codecs stay {mode:'strict'} placeholders
 * and results arrive undecoded.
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
      'action.cancel': '取消',
      'panel.saveError': '保存失败',
      'entry.untitled': '未命名的会话',
      'entry.placeholder': '暂无总结',
      'entry.inherited': '继承自父会话',
      'entry.orphan': '已删除',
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
      'dot.aria': '记事本状态：{status}',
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
      'action.cancel': 'Cancel',
      'panel.saveError': 'Save failed',
      'entry.untitled': 'Untitled session',
      'entry.placeholder': 'No summary yet',
      'entry.inherited': 'Inherited from parent',
      'entry.orphan': 'Deleted',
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
      'dot.aria': 'Notebook status: {status}',
    }

    const STATUS_COLORS = {
      active: 'var(--dsw-alias-status-success, #2da44e)',
      blocked: 'var(--dsw-alias-status-danger, #cf222e)',
      done: 'var(--dsw-alias-status-info, #8250df)',
      idle: 'var(--dsw-alias-content-tertiary, #8c959f)',
    }

    const COLORS = {
      secondary: 'var(--dsw-alias-content-secondary, #57606a)',
      tertiary: 'var(--dsw-alias-content-tertiary, #8c959f)',
      border: 'var(--dsw-alias-border-muted, #d0d7de)',
    }

    /**
     * Hand-written equivalent of the generated typert remote-client module.
     * The client gateway only needs descriptor *shape*: strict codec mode,
     * json-sourced parameters and a result without decode (raw JSON value).
     * `watch` is a stream method: calls resolve to a stream handle whose
     * async iteration yields project view frames.
     */
    const STRICT = Object.freeze({ mode: 'strict' })
    const jsonParam = (name) =>
      Object.freeze({ name, wire: name, source: 'json', codec: STRICT, strictCodec: STRICT })
    const NOTEBOOK_REMOTE = Object.freeze({
      package: '@local/project-notebook',
      descriptors: [
        Object.freeze({
          id: 'notebook/get',
          namespace: 'notebook',
          method: 'get',
          invocation: Object.freeze({ kind: 'direct' }),
          parameters: [jsonParam('session_id')],
          result: Object.freeze({ mode: 'strict' }),
        }),
        Object.freeze({
          id: 'notebook/projects',
          namespace: 'notebook',
          method: 'projects',
          invocation: Object.freeze({ kind: 'direct' }),
          parameters: [],
          result: Object.freeze({ mode: 'strict' }),
        }),
        Object.freeze({
          id: 'notebook/default_project',
          namespace: 'notebook',
          method: 'default_project',
          invocation: Object.freeze({ kind: 'direct' }),
          parameters: [jsonParam('session_id')],
          result: Object.freeze({ mode: 'strict' }),
        }),
        Object.freeze({
          id: 'notebook/view',
          namespace: 'notebook',
          method: 'view',
          invocation: Object.freeze({ kind: 'direct' }),
          parameters: [jsonParam('project_id')],
          result: Object.freeze({ mode: 'strict' }),
        }),
        Object.freeze({
          id: 'notebook/update',
          namespace: 'notebook',
          method: 'update',
          invocation: Object.freeze({ kind: 'direct' }),
          parameters: [jsonParam('session_id'), jsonParam('patch')],
          result: Object.freeze({ mode: 'strict' }),
        }),
        Object.freeze({
          id: 'notebook/watch',
          namespace: 'notebook',
          method: 'watch',
          mode: 'stream',
          invocation: Object.freeze({ kind: 'direct' }),
          parameters: [jsonParam('project_id')],
          result: Object.freeze({ mode: 'strict' }),
        }),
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

    /** Expanded entry detail: meta line plus the four content fields. */
    function EntryDetail({ entry, t }) {
      const time = entry.updatedAt === '' ? '' : new Date(entry.updatedAt).toLocaleString()
      return h('div', { style: { padding: '2px 4px 12px 20px' } },
        h('div', { style: { fontSize: 12, color: COLORS.tertiary, marginBottom: 10 } },
          t('meta.updated', { time, by: t(`writer.${entry.updatedBy}`) })),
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
    function EntryForm({ initial, t, onSave, onCancel, saving, error }) {
      const [fields, setFields] = React.useState(initial)
      const set = (key) => (event) => setFields({ ...fields, [key]: event.target.value })
      const inputStyle = {
        width: '100%',
        boxSizing: 'border-box',
        font: 'inherit',
        fontSize: 13,
        padding: '4px 6px',
        border: `1px solid ${COLORS.border}`,
        borderRadius: 6,
        background: 'var(--dsw-alias-bg-primary, transparent)',
        color: 'inherit',
      }
      return h('div', { style: { padding: '2px 4px 12px 20px' } },
        h('div', { style: { marginBottom: 10 } },
          h('div', { style: { fontSize: 12, fontWeight: 600, color: COLORS.secondary, marginBottom: 4 } },
            t('field.status')),
          h('select', { value: fields.status, onChange: set('status'), style: { ...inputStyle, width: 'auto' } },
            ['active', 'blocked', 'done', 'idle'].map((status) =>
              h('option', { key: status, value: status }, t(`status.${status}`))),
          ),
        ),
        FORM_FIELDS.map(([key, kind]) =>
          h('div', { key, style: { marginBottom: 10 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, color: COLORS.secondary, marginBottom: 4 } },
              t(EDITABLE_FIELD_KEYS[key])),
            kind === 'input'
              ? h('input', { type: 'text', value: fields[key], onChange: set(key), style: inputStyle })
              : h('textarea', { value: fields[key], onChange: set(key), rows: 2, style: { ...inputStyle, resize: 'vertical' } }),
          )),
        error === null
          ? null
          : h('p', { style: { color: STATUS_COLORS.blocked, margin: '0 0 8px' } },
              `${t('panel.saveError')}: ${error}`),
        h('div', { style: { display: 'flex', gap: 8 } },
          h('button', { type: 'button', disabled: saving, onClick: () => onSave(fields) }, t('action.save')),
          h('button', { type: 'button', disabled: saving, onClick: onCancel }, t('action.cancel')),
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

      return h('div', { style: { borderBottom: `1px solid ${COLORS.border}` } },
        h('button', {
          type: 'button',
          onClick: () => onToggle(),
          'aria-expanded': expanded,
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            width: '100%',
            padding: '10px 4px',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            textAlign: 'left',
            color: 'inherit',
            font: 'inherit',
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
                  border: `1px solid ${COLORS.border}`,
                  color: COLORS.secondary,
                  flexShrink: 0,
                },
              }, t('entry.inherited'))
            : null,
          // ticket 05 (Q7): orphan entries — the owning session was deleted —
          // keep their content, marked「已删除」.
          orphan
            ? h('span', {
                style: {
                  fontSize: 11,
                  padding: '0 6px',
                  borderRadius: 10,
                  border: `1px solid ${COLORS.border}`,
                  color: COLORS.tertiary,
                  flexShrink: 0,
                },
              }, t('entry.orphan'))
            : null,
          entry === null
            ? h('span', { style: { fontSize: 12, color: COLORS.tertiary } }, t('entry.placeholder'))
            : h('span', { style: { fontSize: 12, color: COLORS.tertiary } }, time),
          h('span', { 'aria-hidden': true, style: { fontSize: 12, color: COLORS.tertiary } },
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
                onSave: save,
                onCancel: () => setEditing(false),
              })
            : h('div', null,
                entry === null
                  ? h('p', { style: { padding: '0 4px 0 20px', margin: '0 0 8px', color: COLORS.tertiary } },
                      t('entry.placeholder'))
                  : h(EntryDetail, { entry, t }),
                h('div', { style: { padding: '0 4px 12px 20px' } },
                  h('button', { type: 'button', onClick: startEdit },
                    entry === null ? t('action.write') : t('action.edit'))),
              )
          : null,
      )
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
      // workspace, falling back to the first project.
      React.useEffect(() => {
        let alive = true
        setProjectsState({ phase: 'loading', projects: [] })
        const run = async () => {
          const result = await face.projects()
          if (!alive) return
          if (result === undefined || result === null || result.ok !== true) {
            setProjectsState({ phase: 'error', projects: [] })
            return
          }
          const projects = result.value ?? []
          let chosen
          if (sessionId !== undefined) {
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
        Promise.resolve(run()).catch(() => {
          if (alive) setProjectsState({ phase: 'error', projects: [] })
        })
        const disposeReset = face.onReset(() => setTick((value) => value + 1))
        return () => {
          alive = false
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
        setView({ phase: 'loading', items: [] })
        const run = async () => {
          try {
            handle = await face.watch(projectId)
            for await (const frame of handle) {
              if (!alive) return
              setView({ phase: 'ready', items: frame?.items ?? [] })
            }
            if (alive) setView({ phase: 'error', items: [] })
          } catch {
            if (alive) setView({ phase: 'error', items: [] })
          }
        }
        Promise.resolve(run()).catch(() => {
          if (alive) setView({ phase: 'error', items: [] })
        })
        return () => {
          alive = false
          handle?.dispose?.()
        }
      }, [face, projectId, tick])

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
        body = h('p', null, t('panel.loading'))
      } else if (projectsState.phase === 'error') {
        body = h('div', null,
          h('p', null, t('panel.error')),
          h('button', { type: 'button', onClick: refresh }, t('panel.retry')),
        )
      } else if (projectsState.projects.length === 0) {
        body = h('p', null, t('panel.noProjects'))
      } else if (view.phase === 'loading' || view.phase === 'none') {
        body = h('p', null, t('panel.loading'))
      } else if (view.phase === 'error') {
        body = h('div', null,
          h('p', null, t('panel.error')),
          h('button', { type: 'button', onClick: refresh }, t('panel.retry')),
        )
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

      return h('div', {
        style: {
          padding: 16,
          maxWidth: 640,
          margin: '0 auto',
          fontSize: 13,
          color: 'var(--dsw-alias-content-primary, inherit)',
        },
      },
        h('div', {
          style: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 },
        },
          h('h2', { style: { margin: 0, fontSize: 16, flexShrink: 0 } }, t('panel.title')),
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
                  style: { flex: 1, minWidth: 0, font: 'inherit' },
                },
                  projectsState.projects.map((project) =>
                    h('option', { key: project.id, value: project.id },
                      project.title === '' ? project.id : project.title))),
              )
            : null,
          h('button', { type: 'button', onClick: refresh, style: { flexShrink: 0 } }, t('panel.refresh')),
        ),
        body,
      )
    }

    /** Status dot injected into the session row's leading seat; click opens the notebook panel. */
    function NotebookDot(props) {
      const [state] = useNotebookEntry(props.face, props.sessionId)
      if (state.phase !== 'ready' || state.entry === null) return null
      const status = state.entry.status
      return h('span', {
        role: 'button',
        title: props.t('dot.aria', { status: props.t(`status.${status}`) }),
        onClick: (event) => {
          event.stopPropagation()
          props.face.openPanel()
        },
        style: {
          display: 'inline-block',
          width: 8,
          height: 8,
          borderRadius: '50%',
          flexShrink: 0,
          cursor: 'pointer',
          background: STATUS_COLORS[status] ?? STATUS_COLORS.idle,
        },
      })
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

        // A narrow face keeps components independent from the raw context and
        // names exactly which host capabilities this plugin uses.
        const face = {
          load: (sessionId) => ctx.remote.notebook.get(sessionId),
          projects: () => ctx.remote.notebook.projects(),
          defaultProject: (sessionId) => ctx.remote.notebook.default_project(sessionId),
          view: (projectId) => ctx.remote.notebook.view(projectId),
          update: (sessionId, patch) => ctx.remote.notebook.update(sessionId, patch),
          watch: (projectId) => ctx.remote.notebook.watch(projectId),
          onReset: (listener) => ctx.on('connection/reset', listener),
          openPanel: () => ctx.layout.selectPanel(PANEL_ID),
        }

        ctx.effect(async () => {
          const unmount = await ctx.remote.$mount(NOTEBOOK_REMOTE)
          const disposers = [
            ctx.slots.inject('main', () =>
              ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS, inject: () => ({ face }) }, NotebookPanel)),
            ctx.slots.inject('sidebar.panellist', () =>
              ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 40, locale: NS, label: () => t('panel') }, NotebookIcon)),
            ctx.slots.inject('sidebar.session.row.leading', () =>
              ctx.slots.register({ name: 'sidebar.session.row.leading', id: 'notebook-dot', order: 10, locale: NS, inject: () => ({ face }) }, NotebookDot)),
          ]
          return () => {
            for (const dispose of disposers) dispose()
            if (typeof unmount === 'function') unmount()
          }
        }, 'project-notebook: remote namespace and slots')
      },
    }
  },
})
