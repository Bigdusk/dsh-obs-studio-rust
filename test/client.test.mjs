import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

test('client module registers the sidebar footer action through the DSH module loader', async () => {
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
  let slotInjection
  let registration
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
        slotInjection = slot
        return callback()
      },
      register(options, component) {
        registration = { options, component }
        return () => { cleaned += 1 }
      },
    },
    effect(fn) { effectCleanups.push(fn()); return () => {} },
  }
  plugin.apply(ctx)
  assert.equal(localeRegistration.namespace, 'open-obs')
  assert.equal(localeRegistration.dictionaries.zh['action.label'], '打开 OBS')
  assert.equal(slotInjection, 'sidebar.footer.action')
  assert.equal(registration.options.name, 'sidebar.footer.action')
  assert.equal(registration.options.id, 'open-obs')
  assert.equal(registration.options.order, 10)
  assert.equal(registration.options.locale, 'open-obs')
  assert.equal(registration.options.label(), 'Open OBS')
  assert.equal(typeof registration.component, 'function')
  assert.equal(effectCleanups.length, 2)
  for (const cleanup of effectCleanups) cleanup()
  assert.equal(cleaned, 2)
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
  assert.match(detail, /打开 OBS/)
  const icon = await readFile(new URL('icon.svg', root), 'utf8')
  assert.match(icon, /^<svg\b/)
  assert.ok(Buffer.byteLength(icon) < 256 * 1024)
  assert.ok(icon.includes('</svg>'))
})

test('client styles traverse the slot renderer wrappers and use shape-distinct rail status marks', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const selector = "div:has(> [data-slot='sidebar.footer.action'] > [data-slot-item] > .obs-open-root)"
  assert.ok(source.includes(selector), 'the flex parent is above two display:contents slot anchors')
  assert.match(source, /flex-direction: column/)
  assert.ok(source.includes('obs-open-status-mark'))
  assert.ok(source.includes("phase === 'error' ? h(ErrorMark) : h(SuccessMark)"))
  assert.ok(!source.includes('obs-open-badge'))
})

test('client maps catastrophic Host failures and bounds the request lifetime', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  for (const code of ['unresponsive', 'window-timeout', 'probe-failed', 'host-unavailable', 'lock-failed', 'runtime-integrity', 'timeout']) {
    assert.match(source, new RegExp(`'${code}': 'error\\.`), `${code} needs a localized error mapping`)
  }
  assert.ok(source.includes("controller.abort() }, 60000)"), 'the client timeout must outlast bundled-runtime assembly and the 20s Host window wait')
  assert.ok(source.includes("scheduleIdle(nextPhase === 'error' ? 8000 : 4000)"))
})
