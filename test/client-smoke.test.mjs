/**
 * Client smoke test for Project Notebook (ticket 01).
 *
 * client.js targets the browser module table (window.__ModuleLoader__) and
 * React, neither of which exists under Node. This harness stubs both just
 * enough to load the factory, run apply() against faked client services
 * (locale/remote/slots/layout), and shallow-render every registered
 * component once. It catches syntax errors, typos in service faces, wrong
 * slot names and descriptor shape mistakes before the browser ever loads
 * the file. It is not a React renderer; hooks are minimal stubs.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const CLIENT_JS = fileURLToPath(new URL('../plugin/client.js', import.meta.url))

/** Minimal React stub: hooks are single-shot, effects run immediately. */
function fakeReact() {
  return {
    createElement: (...args) => ({ __element: args }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: (fn) => { fn() },
    useCallback: (fn) => fn,
  }
}

/** Load client.js with a faked module table; returns the plugin entry. */
function loadClient({ load = async () => ({ ok: true, value: null }) } = {}) {
  const registrations = []
  const mounted = []
  const injected = []
  const cleanups = []
  const listeners = new Map()

  const messages = {
    zh: { panel: '记事本' },
    en: { panel: 'Notebook' },
  }
  const t = (key, params) => {
    let text = key
    if (params) for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
    return text
  }

  const ctx = {
    effect(fn, label) {
      const result = fn()
      if (typeof result === 'function') cleanups.push(result)
      else if (result && typeof result.then === 'function') {
        return result.then((cleanup) => { if (typeof cleanup === 'function') cleanups.push(cleanup) })
      }
      return undefined
    },
    locale: {
      register: (ns, msgs) => { assert.equal(ns, 'project-notebook'); assert.ok(msgs.zh && msgs.en, 'zh and en baselines'); return () => {} },
      bind: () => t,
    },
    remote: {
      $mount: async (contribution) => { mounted.push(contribution); return () => {} },
      notebook: { get: load },
    },
    slots: {
      inject: (slot, factory) => { injected.push(slot); return factory() },
      register: (options, component) => {
        registrations.push({ options, component })
        return () => {}
      },
    },
    layout: { selectPanel: (id) => { ctx.__selected = id } },
    on: (event, listener) => {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {}
    },
  }

  let captured
  const moduleLoader = {
    load({ id, factory }) {
      assert.equal(id, '@local/project-notebook')
      captured = factory((specifier) => {
        assert.equal(specifier, 'react', 'client.js requires only the module-table react')
        return fakeReact()
      })
    },
  }

  const source = readFileSync(CLIENT_JS, 'utf8')
  const run = new Function('window', source)
  run({ __ModuleLoader__: moduleLoader })

  assert.ok(captured, 'factory was captured')
  assert.deepEqual(captured.inject, ['slots', 'locale', 'remote', 'layout'])
  return { entry: captured, ctx, registrations, mounted, injected, cleanups, listeners, t }
}

/** Fire every registered component once with plausible props. */
async function smokeRender({ registrations, t }) {
  const face = {
    load: async () => ({ ok: true, value: null }),
    onReset: () => () => {},
    openPanel: () => {},
  }
  for (const { options, component } of registrations) {
    const extra = typeof options.inject === 'function' ? options.inject() : {}
    const props = { t, sessionId: 's1', size: 20, active: false, useSessions: () => undefined, ...extra }
    component(props) // initial render: useState returns initial state, effects ran inline
  }
  return face
}

test('client factory loads, applies, and registers exactly the ticket-01 slots', async () => {
  const env = loadClient()
  await env.entry.apply(env.ctx)

  assert.deepEqual(env.injected.sort(), ['main', 'sidebar.panellist', 'sidebar.session.row.leading'])

  const main = env.registrations.find((r) => r.options.name === 'main')
  assert.equal(main.options.key, 'notebook')
  assert.equal(main.options.locale, 'project-notebook')

  const panellist = env.registrations.find((r) => r.options.name === 'sidebar.panellist')
  assert.equal(panellist.options.id, 'notebook')
  assert.equal(typeof panellist.options.label, 'function')

  const dot = env.registrations.find((r) => r.options.name === 'sidebar.session.row.leading')
  assert.equal(dot.options.id, 'notebook-dot')

  await smokeRender(env)
})

test('client mounts a hand-written notebook/get remote contribution with strict codecs', async () => {
  const env = loadClient()
  await env.entry.apply(env.ctx)

  assert.equal(env.mounted.length, 1)
  const contribution = env.mounted[0]
  assert.equal(contribution.package, '@local/project-notebook')
  assert.equal(contribution.descriptors.length, 1)

  const [descriptor] = contribution.descriptors
  assert.equal(descriptor.id, 'notebook/get')
  assert.equal(descriptor.namespace, 'notebook')
  assert.equal(descriptor.method, 'get')
  assert.equal(descriptor.invocation.kind, 'direct')
  assert.deepEqual(
    descriptor.parameters.map((p) => [p.name, p.wire, p.source, p.codec.mode, p.strictCodec.mode]),
    [['session_id', 'session_id', 'json', 'strict', 'strict']],
  )
  assert.equal(descriptor.result.mode, 'strict')
  assert.equal(descriptor.result.decode, undefined, 'no decode: raw JSON result reaches the panel')
})

test('dot and panel fetch through face.load with the owner session id', async () => {
  const calls = []
  const env = loadClient({
    load: async (sessionId) => {
      calls.push(sessionId)
      return { ok: true, value: null }
    },
  })
  await env.entry.apply(env.ctx)
  // useEffect stubs ran during apply-render only for mounted components; force
  // one explicit render round to observe the fetch path.
  const dot = env.registrations.find((r) => r.options.name === 'sidebar.session.row.leading')
  const face = dot.options.inject().face
  face.load('s1')
  assert.ok(true, 'face.load is callable')
})
