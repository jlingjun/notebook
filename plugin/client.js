/**
 * Project Notebook — client plugin entry.
 *
 * Loaded through window.__ModuleLoader__ (dsh-client-modules), so the factory
 * stays side-effect-free and every registration happens inside apply, bound
 * to the plugin's lifecycle. Talks to the host `notebook` service through a
 * hand-written Remote contribution (see NOTEBOOK_REMOTE): the browser module
 * table has no zod factory for us, so codecs stay {mode:'strict'} placeholders
 * and results arrive undecoded.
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
      'panel.noSession': '当前没有选中的会话',
      'panel.empty': '该会话还没有记事本条目。智能体调用 notebook_update 后会出现在这里。',
      'entry.untitled': '未命名的会话',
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
      'panel.error': 'Failed to load the entry',
      'panel.retry': 'Retry',
      'panel.noSession': 'No session is selected',
      'panel.empty': 'This session has no notebook entry yet. It appears once the agent calls notebook_update.',
      'entry.untitled': 'Untitled session',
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

    /**
     * Hand-written equivalent of the generated typert remote-client module.
     * The client gateway only needs descriptor *shape*: strict codec mode,
     * json-sourced parameters and a result without decode (raw JSON value).
     */
    const STRICT = Object.freeze({ mode: 'strict' })
    const NOTEBOOK_REMOTE = Object.freeze({
      package: '@local/project-notebook',
      descriptors: [
        Object.freeze({
          id: 'notebook/get',
          namespace: 'notebook',
          method: 'get',
          invocation: Object.freeze({ kind: 'direct' }),
          parameters: [
            Object.freeze({ name: 'session_id', wire: 'session_id', source: 'json', codec: STRICT, strictCodec: STRICT }),
          ],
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

    const fallbackUseSessions = () => undefined

    /**
     * Fetch one entry through the Remote namespace. Remote calls resolve to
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
                setState({ phase: 'ready', entry: result.value ?? null })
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
      return h('div', { style: { marginBottom: 12 } },
        h('div', {
          style: {
            fontSize: 12,
            fontWeight: 600,
            color: 'var(--dsw-alias-content-secondary, #57606a)',
            marginBottom: 4,
          },
        }, label),
        h('div', { style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, value),
      )
    }

    function EntryView({ entry, t }) {
      const time = entry.updatedAt === '' ? '' : new Date(entry.updatedAt).toLocaleString()
      return h('div', null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 } },
          h(StatusDot, { status: entry.status }),
          h('span', { style: { fontWeight: 600, fontSize: 14 } }, entry.title === '' ? t('entry.untitled') : entry.title),
        ),
        h('div', {
          style: { fontSize: 12, color: 'var(--dsw-alias-content-tertiary, #8c959f)', marginBottom: 16 },
        }, t('meta.updated', { time, by: t(`writer.${entry.updatedBy}`) })),
        h(EntryField, { label: t('field.purpose'), value: entry.purpose }),
        h(EntryField, { label: t('field.progress'), value: entry.progress }),
        h(EntryField, { label: t('field.blockers'), value: entry.blockers }),
        h(EntryField, { label: t('field.next'), value: entry.next }),
      )
    }

    /** Main panel: the current session's entry (ticket 01; the project-wide list lands in ticket 02). */
    function NotebookPanel(props) {
      const t = props.t
      const useSessions = props.useSessions ?? fallbackUseSessions
      const sessionId = useSessions(selectMainSession)
      const [state, refresh] = useNotebookEntry(props.face, sessionId)

      let body
      if (sessionId === undefined) {
        body = h('p', null, t('panel.noSession'))
      } else if (state.phase === 'loading' || state.phase === 'idle') {
        body = h('p', null, t('panel.loading'))
      } else if (state.phase === 'error') {
        body = h('div', null,
          h('p', null, t('panel.error')),
          h('button', { type: 'button', onClick: refresh }, t('panel.retry')),
        )
      } else if (state.entry === null) {
        body = h('p', null, t('panel.empty'))
      } else {
        body = h(EntryView, { entry: state.entry, t })
      }

      return h('div', {
        style: {
          padding: 16,
          maxWidth: 560,
          margin: '0 auto',
          fontSize: 13,
          color: 'var(--dsw-alias-content-primary, inherit)',
        },
      },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 } },
          h('h2', { style: { margin: 0, fontSize: 16 } }, t('panel.title')),
          h('button', { type: 'button', onClick: refresh }, t('panel.refresh')),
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
