import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

test('client module registers an OBS Streaming sidebar panel and its main panel through the DSH module loader', async () => {
  let definition
  const previousWindow = globalThis.window
  globalThis.window = { __ModuleLoader__: { load(value) { definition = value } } }
  try {
    const href = pathToFileURL(fileURLToPath(new URL('../client.js', import.meta.url))).href
    await import(`${href}?test=${Date.now()}`)
  } finally {
    globalThis.window = previousWindow
  }
  assert.ok(definition)
  assert.equal(definition.id, '@local/obs-studio-rust')

  // The factory only needs React values when its component renders. A tiny
  // identity stub is enough to verify factory wiring and slot registration.
  const React = {
    createElement() { return null },
    Fragment: Symbol('Fragment'),
    useState() { return [] },
    useEffect() {},
    useRef() { return { current: null } },
    useId() { return 'test-status' },
  }
  const plugin = definition.factory(id => {
    if (id === 'react') return React
    throw new Error(`unexpected browser import: ${id}`)
  })
  assert.deepEqual(plugin.inject, ['slots', 'locale'])

  let localeRegistration
  const slotInjections = []
  const registrations = []
  let cleaned = 0
  const effectCleanups = []
  const ctx = {
    locale: {
      register(namespace, dictionaries) {
        localeRegistration = { namespace, dictionaries }
        return () => { cleaned += 1 }
      },
      bind(namespace) {
        return key => localeRegistration.dictionaries.en[key] ?? key
      },
    },
    slots: {
      inject(slot, callback) {
        slotInjections.push(slot)
        return callback()
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => { cleaned += 1 }
      },
    },
    effect(fn) { effectCleanups.push(fn()); return () => {} },
  }
  plugin.apply(ctx)
  assert.equal(localeRegistration.namespace, 'open-obs')
  assert.equal(localeRegistration.dictionaries.zh['action.label'], 'OBS推流')
  assert.equal(localeRegistration.dictionaries.en['action.label'], 'OBS Streaming')
  assert.deepEqual(slotInjections, ['main', 'sidebar.panellist'])
  assert.equal(registrations.length, 2)
  const main = registrations.find(entry => entry.options.name === 'main')
  const entry = registrations.find(entry => entry.options.name === 'sidebar.panellist')
  assert.ok(main)
  assert.ok(entry)
  assert.equal(main.options.key, 'obs-stream')
  assert.equal(main.options.locale, 'open-obs')
  assert.equal(entry.options.id, 'obs-stream')
  assert.equal(entry.options.order, 19)
  assert.equal(entry.options.locale, 'open-obs')
  assert.equal(entry.options.label(), 'OBS Streaming')
  assert.equal(typeof main.component, 'function')
  assert.equal(typeof entry.component, 'function')
  assert.equal(JSON.stringify(registrations).includes('sidebar.footer.action'), false)
  assert.equal(effectCleanups.length, 3)
  for (const cleanup of effectCleanups) cleanup()
  assert.equal(cleaned, 3)
})

test('manifest, locale metadata, detail document, and icon are present', async () => {
  const root = new URL('../', import.meta.url)
  const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
  assert.equal(pkg.name, '@local/obs-studio-rust')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.ok(pkg.exports['./client'])
  assert.ok(pkg.exports['./icon'])
  assert.ok(pkg.exports['./locale/*.json'])

  for (const locale of ['en', 'zh']) {
    const meta = JSON.parse(await readFile(new URL(`locale/${locale}.json`, root), 'utf8'))
    assert.ok(meta.meta.title && meta.meta.description && meta.meta.detail === 'docs/DETAIL.md')
  }
  const detail = await readFile(new URL('docs/DETAIL.md', root), 'utf8')
  assert.match(detail, /OBS推流/)
  assert.match(detail, /自由画布/)
  const icon = await readFile(new URL('icon.svg', root), 'utf8')
  assert.match(icon, /^<svg\b/)
  assert.ok(Buffer.byteLength(icon) < 256 * 1024)
  assert.ok(icon.includes('</svg>'))
})

test('client moves the action from the footer into the global panel list with its own main panel', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.ok(source.includes("const PANEL_ID = 'obs-stream'"))
  assert.ok(source.includes("ctx.slots.inject('sidebar.panellist'"))
  assert.ok(source.includes("ctx.slots.inject('main'"))
  assert.ok(source.includes('name: \'sidebar.panellist\''))
  assert.ok(source.includes("name: 'main'"))
  assert.ok(source.includes('order: 19'), 'OBS推流 should appear directly beside 自由画布')
  assert.ok(!source.includes('sidebar.footer.action'), 'the footer action must be removed, not duplicated')
  assert.ok(source.includes('.obs-stream-page'))
  assert.ok(source.includes("void handleClick() }, 0"), 'selecting the panel should start OBS once')
  assert.ok(source.includes('aria-live'))
})

test('client maps catastrophic Host failures and bounds the request lifetime', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  for (const code of ['unresponsive', 'window-timeout', 'probe-failed', 'host-unavailable', 'lock-failed', 'runtime-integrity', 'timeout']) {
    assert.match(source, new RegExp(`'${code}': 'error\\.`), `${code} needs a localized error mapping`)
  }
  assert.ok(source.includes("controller.abort() }, 60000)"), 'the client timeout must outlast bundled-runtime assembly and the 20s Host window wait')
  assert.ok(source.includes("scheduleIdle(nextPhase === 'error' ? 8000 : 4000)"))
})

test('the OBS Streaming main panel renders its initial state without a browser', async () => {
  let definition
  const previousWindow = globalThis.window
  globalThis.window = { __ModuleLoader__: { load(value) { definition = value } } }
  try {
    const href = pathToFileURL(fileURLToPath(new URL('../client.js', import.meta.url))).href
    await import(`${href}?render=${Date.now()}`)
  } finally {
    globalThis.window = previousWindow
  }
  let id = 0
  const effects = []
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      const key = typeof type === 'string' ? type : typeof type === 'symbol' ? 'fragment' : type?.name || 'component'
      return { type: key, props: props || {}, children }
    },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
    useEffect(effect) { effects.push(effect) },
    useRef(value) { return { current: value } },
    useId() { return `test-${++id}` },
  }
  const plugin = definition.factory(name => {
    if (name === 'react') return React
    throw new Error(`unexpected browser import: ${name}`)
  })
  const dictionaries = {}
  const registrations = []
  const ctx = {
    locale: {
      register(namespace, value) { dictionaries[namespace] = value; return () => {} },
      bind(namespace) { return key => dictionaries[namespace].zh[key] ?? key },
    },
    slots: {
      inject(_slot, callback) { return callback() },
      register(options, component) { registrations.push({ options, component }); return () => {} },
    },
    effect(fn) { return fn() },
  }
  plugin.apply(ctx)
  const main = registrations.find(entry => entry.options.name === 'main')
  const t = key => dictionaries[main.options.locale].zh[key] ?? key
  const tree = main.component({ t })
  const serialized = JSON.stringify(tree)
  assert.match(serialized, /"type":"h1"/)
  assert.match(serialized, /OBS推流/)
  assert.match(serialized, /obs-stream-action/)
  assert.match(serialized, /进入此页面会自动打开内置 OBS/)
  assert.match(serialized, /"aria-live":"polite"/)
  assert.ok(effects.length >= 2, 'the panel should register lifetime and auto-launch effects')
})
