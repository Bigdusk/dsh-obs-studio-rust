import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { apply, createOpenObsHandler } from '../index.js'
import {
  createObsLauncher, DEFAULT_EXECUTABLE, ensureBundledRuntime, normalizeConfig, OPEN_OBS_PATH, parseProbeOutput, scrubEnvironment, WINDOW_HELPER_PATH,
} from '../lib/launcher.js'

const testLockName = `\\\\.\\pipe\\dsh-obs-studio-rust-test-${process.pid}-${randomUUID()}`

function fakeChild() {
  const child = new EventEmitter()
  child.pid = 4242
  child.exitCode = null
  child.unrefCalled = false
  child.unref = () => { child.unrefCalled = true }
  return child
}

function probeSequence(startingOutputs) {
  const queue = [...startingOutputs]
  const calls = []
  const execFile = (...args) => {
    calls.push(args)
    const next = queue.shift()
    if (next === undefined) throw new Error('unexpected extra OBS window probe')
    if (next instanceof Error) args.at(-1)(next, '', '')
    else args.at(-1)(null, next, '')
  }
  return { queue, calls, execFile }
}

function manualClock() {
  let value = 1000
  return {
    now: () => value,
    delay: async ms => { value += ms },
    elapsed: () => value - 1000,
  }
}

function readyDeps(probe, child, clock, extra = {}) {
  return {
    platform: 'win32',
    existsSync: () => true,
    execFile: probe.execFile,
    spawn: () => {
      queueMicrotask(() => { child.emit('spawn') })
      return child
    },
    now: clock.now,
    delay: clock.delay,
    lockName: testLockName,
    environment: {
      PATH: 'C:/Windows/System32',
      SystemRoot: 'C:/Windows',
      USERPROFILE: 'C:/Users/tester',
      DSH_PROFILE: 'desktop',
      DEEPSEEK_API_KEY: 'should-not-leak',
      GITHUB_TOKEN: 'should-not-leak',
      ELECTRON_RUN_AS_NODE: '1',
    },
    ...extra,
  }
}

function listenPipe(name) {
  const server = net.createServer(socket => socket.destroy())
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(name, () => resolve(server))
  })
}

async function closePipe(server) {
  await new Promise(resolve => server.close(() => resolve()))
}

async function pipeIsFree(name) {
  try {
    const server = await listenPipe(name)
    await closePipe(server)
    return true
  } catch (error) {
    if (error?.code === 'EADDRINUSE') return false
    throw error
  }
}

test('normalizes optional config with an OpenGL-safe default', () => {
  const defaults = normalizeConfig(undefined)
  assert.equal(defaults.executable, DEFAULT_EXECUTABLE)
  assert.equal(defaults.workingDirectory, dirname(DEFAULT_EXECUTABLE))
  assert.match(defaults.executable, /[\\/]runtime[\\/]obs-studio-rust[\\/]bin[\\/]64bit[\\/]obs64\.exe$/)
  assert.deepEqual(defaults.args, ['--allow-opengl'])
  assert.deepEqual(defaults.fallbackExecutables, [])
  assert.deepEqual(normalizeConfig({
    executable: 'D:/obs/obs64.exe',
    workingDirectory: 'D:/obs',
    args: ['--allow-opengl', 7, '--multi'],
  }), {
    executable: 'D:/obs/obs64.exe',
    workingDirectory: 'D:/obs',
    args: ['--allow-opengl', '--multi'],
    fallbackExecutables: [],
  })
})

test('ships a static native window helper instead of depending on PowerShell', () => {
  assert.ok(existsSync(WINDOW_HELPER_PATH), 'helper binary must be present')
  assert.ok(existsSync(new URL('../helper/obs-window-helper.c', import.meta.url)), 'helper source must be included')
  const launcherSource = readFileSync(new URL('../lib/launcher.js', import.meta.url), 'utf8')
  assert.equal(/execFile\(['"]powershell|-EncodedCommand|Add-Type\s+-TypeDefinition/i.test(launcherSource), false)
  assert.match(launcherSource, /WINDOW_HELPER_PATH/)
  const helperSource = readFileSync(new URL('../helper/obs-window-helper.c', import.meta.url), 'utf8')
  assert.match(helperSource, /EnumWindows/)
  assert.match(helperSource, /SendMessageTimeoutW/)
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(manifest.files.includes('helper'))
  assert.ok(manifest.files.includes('runtime'))
})

async function fakeChunkedRuntime(overrides = {}) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-obs-runtime-test-'))
  const chunks = [Buffer.from('first-chunk-data-'.repeat(120)), Buffer.from('second-chunk-'.repeat(90)), Buffer.from('third-'.repeat(30))]
  const file = 'core/obs-browser/libcef.dll'
  const target = join(root, file)
  const complete = Buffer.concat(chunks)
  await mkdir(dirname(target), { recursive: true })
  for (const [index, chunk] of chunks.entries()) {
    const path = `core/obs-browser/libcef.dll.part${String(index + 1).padStart(3, '0')}`
    await writeFile(join(root, path), chunk)
  }
  const manifest = {
    format: 1,
    file,
    size: complete.length,
    sha256: createHash('sha256').update(complete).digest('hex'),
    chunks: chunks.map((chunk, index) => ({
      path: `core/obs-browser/libcef.dll.part${String(index + 1).padStart(3, '0')}`,
      size: chunk.length,
    })),
    ...overrides,
  }
  // PowerShell's Set-Content historically writes a UTF-8 BOM; accept it.
  await writeFile(join(root, 'runtime-manifest.json'), `\uFEFF${JSON.stringify(manifest)}`)
  return { root, target, complete }
}

test('bundled runtime reassembles chunked CEF atomically, verifies SHA-256, and skips work on later calls', async () => {
  const runtime = await fakeChunkedRuntime()
  try {
    const first = await ensureBundledRuntime(runtime.root)
    assert.equal(first.ok, true)
    assert.equal(first.assembled, true)
    assert.deepEqual(await readFile(runtime.target), runtime.complete)

    const second = await ensureBundledRuntime(runtime.root)
    assert.equal(second.ok, true)
    assert.equal(second.assembled, false)
    await assert.rejects(readFile(`${runtime.target}.dsh-assemble.tmp`), { code: 'ENOENT' })

    // 删除校验标记但保留完整目标文件：会重新哈希验证，仍无需重新拼装。
    await rm(`${runtime.target}.dsh-sha256`)
    const third = await ensureBundledRuntime(runtime.root)
    assert.equal(third.ok, true)
    assert.equal(third.assembled, false)
  } finally {
    await rm(runtime.root, { recursive: true, force: true })
  }
})

test('a corrupted runtime chunk fails closed and leaves no partial DLL', async () => {
  const runtime = await fakeChunkedRuntime()
  try {
    await writeFile(join(runtime.root, 'core/obs-browser/libcef.dll.part002'), Buffer.alloc(13, 0x58))
    const result = await ensureBundledRuntime(runtime.root)
    assert.equal(result.ok, false)
    assert.equal(result.code, 'runtime-integrity')
    assert.match(result.message, /incomplete or damaged/)
    await assert.rejects(readFile(runtime.target), { code: 'ENOENT' })
    await assert.rejects(readFile(`${runtime.target}.dsh-assemble.tmp`), { code: 'ENOENT' })
  } finally {
    await rm(runtime.root, { recursive: true, force: true })
  }
})

test('normalizes only distinct absolute fallback executables', () => {
  const settings = normalizeConfig({
    executable: 'D:/obs/obs64.exe',
    fallbackExecutables: [
      ' D:/alt/obs64.exe ',
      'D:/obs/obs64.exe',
      'relative/obs64.exe',
      '',
      42,
      'D:/alt/obs64.exe',
    ],
  })
  assert.deepEqual(settings.fallbackExecutables, ['D:/alt/obs64.exe'])
})

test('scrubs DSH/provider secrets from the OBS child environment', () => {
  assert.deepEqual(scrubEnvironment({
    PATH: 'C:/Windows/System32',
    SystemRoot: 'C:/Windows',
    NUMBER_OF_PROCESSORS: '12',
    DSH_PROFILE: 'desktop',
    DEEPSEEK_API_KEY: 'secret',
    GITHUB_TOKEN: 'secret',
    ELECTRON_RUN_AS_NODE: '1',
    UNKNOWN_FUTURE_TOKEN: 'secret',
  }), {
    PATH: 'C:/Windows/System32',
    SystemRoot: 'C:/Windows',
    NUMBER_OF_PROCESSORS: '12',
  })
})

test('parses focus and unresponsive probe output', () => {
  assert.equal(parseProbeOutput('none\n'), null)
  assert.deepEqual(parseProbeOutput('focused:123\n'), { ok: true, state: 'focused', pid: 123 })
  assert.deepEqual(parseProbeOutput('starting:99'), { ok: true, state: 'starting', pid: 99 })
  assert.deepEqual(parseProbeOutput('unresponsive:77\n'), { ok: true, state: 'unresponsive', pid: 77 })
  assert.equal(parseProbeOutput('garbage'), null)
})

test('starts once, waits until a window exists, then reuses the running window', async () => {
  const probe = probeSequence(['none\n', 'starting:4242\n', 'starting:4242\n', 'focused:4242\n'])
  const child = fakeChild()
  const clock = manualClock()
  const spawnCalls = []
  const deps = readyDeps(probe, child, clock, {
    spawn: (executable, args, options) => {
      spawnCalls.push({ executable, args, options })
      queueMicrotask(() => { child.emit('spawn') })
      return child
    },
  })
  const launcher = createObsLauncher({
    executable: 'C:/obs/obs64.exe',
    workingDirectory: 'C:/obs',
    args: ['--allow-opengl'],
  }, deps)

  assert.deepEqual(await launcher.open(), { ok: true, state: 'started', pid: 4242 })
  assert.equal(spawnCalls.length, 1)
  assert.equal(spawnCalls[0].executable, 'C:/obs/obs64.exe')
  assert.deepEqual(spawnCalls[0].args, ['--allow-opengl'])
  assert.equal(spawnCalls[0].options.cwd, 'C:/obs')
  assert.equal(spawnCalls[0].options.detached, true)
  assert.equal(spawnCalls[0].options.stdio, 'ignore')
  assert.equal(spawnCalls[0].options.windowsHide, false)
  assert.deepEqual(spawnCalls[0].options.env, {
    PATH: 'C:/Windows/System32',
    SystemRoot: 'C:/Windows',
    USERPROFILE: 'C:/Users/tester',
  })
  assert.equal(child.unrefCalled, true)
  assert.equal(probe.calls.length, 4, 'initial probe, two starting polls, and one focused poll')
  assert.equal(probe.calls[0][0], WINDOW_HELPER_PATH, 'window probe uses the bundled native helper, not PowerShell')
  assert.deepEqual(probe.calls[0][1], [])
  assert.match(WINDOW_HELPER_PATH, /[\\/]helper[\\/]obs-window-helper\.exe$/)
  assert.ok(clock.elapsed() >= 500, 'must keep waiting while the window is not visible yet')

  probe.queue.push('focused:555\n')
  assert.deepEqual(await launcher.open(), { ok: true, state: 'focused', pid: 555 })
  assert.equal(spawnCalls.length, 1, 'must not spawn a second OBS instance')
  assert.equal(await pipeIsFree(testLockName), true, 'the OS-owned launch lock must be released')
})

test('a live cross-process named-pipe lock prevents duplicate spawning and recovers on release', async () => {
  const lockName = `\\\\.\\pipe\\dsh-obs-studio-rust-test-${process.pid}-${randomUUID()}`
  const holder = await listenPipe(lockName)
  let holderOpen = true
  try {
    const probe = probeSequence(['none\n'])
    const child = fakeChild()
    const clock = manualClock()
    let spawns = 0
    const launcher = createObsLauncher({ executable: 'C:/obs/obs64.exe' }, readyDeps(probe, child, clock, {
      lockName,
      spawn: () => {
        spawns += 1
        queueMicrotask(() => { child.emit('spawn') })
        return child
      },
    }))
    const whileLocked = await launcher.open()
    assert.equal(whileLocked.ok, true)
    assert.equal(whileLocked.state, 'starting')
    assert.match(whileLocked.message, /already opening OBS/)
    assert.equal(spawns, 0)

    await closePipe(holder)
    holderOpen = false
    probe.queue.push('none\n', 'focused:4242\n')
    assert.deepEqual(await launcher.open(), { ok: true, state: 'started', pid: 4242 })
    assert.equal(spawns, 1)
    assert.equal(await pipeIsFree(lockName), true)
  } finally {
    if (holderOpen) await closePipe(holder)
  }
})

test('reports a hung existing OBS as unresponsive without spawning or restarting it', async () => {
  const probe = probeSequence(['unresponsive:88\n'])
  const clock = manualClock()
  let spawns = 0
  const launcher = createObsLauncher({ executable: 'C:/obs/obs64.exe' }, {
    platform: 'win32',
    lockName: testLockName,
    existsSync: () => true,
    execFile: probe.execFile,
    spawn: () => { spawns += 1; return fakeChild() },
    now: clock.now,
    delay: clock.delay,
  })
  const result = await launcher.open()
  assert.equal(result.ok, false)
  assert.equal(result.code, 'unresponsive')
  assert.equal(result.pid, 88)
  assert.match(result.message, /not responding/)
  assert.match(result.message, /not closed or restarted/)
  assert.equal(spawns, 0)
})

test('reports an OBS that hangs while its window is appearing', async () => {
  const probe = probeSequence(['none\n', 'unresponsive:4242\n', 'unresponsive:4242\n'])
  const child = fakeChild()
  const clock = manualClock()
  const launcher = createObsLauncher({ executable: 'C:/obs/obs64.exe', workingDirectory: 'C:/obs' },
    readyDeps(probe, child, clock))
  const result = await launcher.open()
  assert.equal(result.ok, false)
  assert.equal(result.code, 'unresponsive')
  assert.equal(result.pid, 4242)
  assert.equal(child.unrefCalled, true)
})

test('a transient unresponsive probe during startup is confirmed before reporting a hang', async () => {
  const probe = probeSequence(['none\n', 'unresponsive:4242\n', 'focused:4242\n'])
  const child = fakeChild()
  const clock = manualClock()
  const launcher = createObsLauncher({ executable: 'C:/obs/obs64.exe', workingDirectory: 'C:/obs' },
    readyDeps(probe, child, clock))
  assert.deepEqual(await launcher.open(), { ok: true, state: 'started', pid: 4242 })
  assert.equal(probe.calls.length, 3)
})

test('falls back to the next configured executable when the primary install is missing', async () => {
  const probe = probeSequence(['none\n', 'focused:4242\n'])
  const child = fakeChild()
  const clock = manualClock()
  const spawnCalls = []
  const fallback = 'D:/alt/obs64.exe'
  const launcher = createObsLauncher({
    executable: 'C:/missing/obs64.exe',
    workingDirectory: 'C:/missing',
    fallbackExecutables: [fallback],
  }, readyDeps(probe, child, clock, {
    existsSync: candidate => candidate === fallback || candidate === 'D:/alt',
    spawn: (executable, args, options) => {
      spawnCalls.push({ executable, args, options })
      queueMicrotask(() => { child.emit('spawn') })
      return child
    },
  }))
  assert.deepEqual(await launcher.open(), { ok: true, state: 'started', pid: 4242 })
  assert.equal(spawnCalls.length, 1)
  assert.equal(spawnCalls[0].executable, fallback)
  assert.equal(spawnCalls[0].options.cwd, 'D:/alt')
})

test('a pending opening is shared by concurrent calls', async () => {
  const probe = probeSequence(['none\n', 'focused:4242\n'])
  const child = fakeChild()
  const clock = manualClock()
  let spawns = 0
  const launcher = createObsLauncher({ executable: 'C:/obs/obs64.exe', workingDirectory: 'C:/obs' },
    readyDeps(probe, child, clock, {
      spawn: () => {
        spawns += 1
        queueMicrotask(() => { child.emit('spawn') })
        return child
      },
    }))
  const first = launcher.open()
  const second = launcher.open()
  const [a, b] = await Promise.all([first, second])
  assert.equal(spawns, 1)
  assert.deepEqual(a, { ok: true, state: 'started', pid: 4242 })
  assert.deepEqual(b, a)
})

test('an existing starting process is waited on rather than duplicated', async () => {
  const probe = probeSequence(['starting:99\n', 'focused:99\n'])
  const clock = manualClock()
  let spawns = 0
  const launcher = createObsLauncher({ executable: 'C:/missing/obs64.exe', workingDirectory: 'C:/missing' }, {
    platform: 'win32',
    lockName: testLockName,
    existsSync: () => false,
    execFile: probe.execFile,
    spawn: () => { spawns += 1; throw new Error('must not spawn') },
    now: clock.now,
    delay: clock.delay,
  })
  assert.deepEqual(await launcher.open(), { ok: true, state: 'focused', pid: 99 })
  assert.equal(spawns, 0)
})

test('reports a timeout instead of claiming success when no window appears', async () => {
  const probe = probeSequence(['none\n', 'starting:4242\n', 'starting:4242\n', 'starting:4242\n'])
  const child = fakeChild()
  const clock = manualClock()
  const launcher = createObsLauncher({ executable: 'C:/obs/obs64.exe' }, readyDeps(probe, child, clock, {
    windowTimeoutMs: 10_000,
    windowPollMs: 5_000,
  }))
  const result = await launcher.open()
  assert.equal(result.ok, false)
  assert.equal(result.code, 'window-timeout')
  assert.match(result.message, /10 seconds/)
  assert.ok(clock.elapsed() >= 10_000)
})

test('probe failures fail closed instead of risking a duplicate launch', async () => {
  const probeError = Object.assign(new Error('window helper failed'), { code: 1 })
  const probe = probeSequence([probeError])
  const clock = manualClock()
  let spawns = 0
  const launcher = createObsLauncher({ executable: 'C:/obs/obs64.exe' }, {
    platform: 'win32',
    lockName: testLockName,
    existsSync: () => true,
    execFile: probe.execFile,
    spawn: () => { spawns += 1; return fakeChild() },
    now: clock.now,
    delay: clock.delay,
  })
  const result = await launcher.open()
  assert.equal(result.ok, false)
  assert.equal(result.code, 'probe-failed')
  assert.match(result.message, /window helper failed/)
  assert.equal(spawns, 0)
})

test('reports missing executable and missing working directory without spawning', async () => {
  let spawns = 0
  const probe = probeSequence(['none\n'])
  const base = { platform: 'win32', lockName: testLockName, execFile: probe.execFile, spawn: () => { spawns += 1 } }
  const missingExe = createObsLauncher({ executable: 'C:/missing/obs64.exe' }, {
    ...base, existsSync: () => false,
  })
  const result1 = await missingExe.open()
  assert.equal(result1.ok, false)
  assert.equal(result1.code, 'missing-executable')

  probe.queue.push('none\n')
  const missingCwd = createObsLauncher({ executable: 'C:/obs/obs64.exe', workingDirectory: 'C:/missing' }, {
    ...base, existsSync: path => path === 'C:/obs/obs64.exe',
  })
  const result2 = await missingCwd.open()
  assert.equal(result2.ok, false)
  assert.equal(result2.code, 'missing-working-directory')
  assert.equal(spawns, 0)
})

test('maps spawn errors and early exits to failure results', async () => {
  const spawnError = Object.assign(new Error('missing OBS'), { code: 'ENOENT' })
  const failedChild = fakeChild()
  const probe1 = probeSequence(['none\n'])
  const clock = manualClock()
  const launcher = createObsLauncher({ executable: 'C:/obs/obs64.exe' }, {
    platform: 'win32', lockName: testLockName, existsSync: () => true, execFile: probe1.execFile,
    spawn: () => {
      queueMicrotask(() => failedChild.emit('error', spawnError))
      return failedChild
    },
    now: clock.now, delay: clock.delay,
  })
  const result = await launcher.open()
  assert.equal(result.ok, false)
  assert.equal(result.code, 'missing-executable')
  assert.match(result.message, /missing OBS/)

  const exitChild = fakeChild()
  const probe2 = probeSequence(['none\n'])
  const exiting = createObsLauncher({ executable: 'C:/obs/obs64.exe' }, {
    platform: 'win32', lockName: testLockName, existsSync: () => true, execFile: probe2.execFile,
    spawn: () => {
      queueMicrotask(() => {
        exitChild.emit('spawn')
        exitChild.exitCode = 7
      })
      return exitChild
    },
    now: clock.now, delay: clock.delay,
  })
  const exitResult = await exiting.open()
  assert.equal(exitResult.ok, false)
  assert.equal(exitResult.code, 'exited')
  assert.match(exitResult.message, /code 7/)
})

class FakeResponse {
  constructor() {
    this.statusCode = 200
    this.headers = {}
    this.body = ''
  }
  setHeader(name, value) { this.headers[name.toLowerCase()] = value }
  end(chunk = '') { this.body += String(chunk) }
  json() { return JSON.parse(this.body) }
}

const owner = { principal: { kind: 'owner' } }
const post = { method: 'POST', headers: { 'content-type': 'application/json' }, resume() {} }

test('owner-only route handler exposes success and failure details', async () => {
  let calls = 0
  const handler = createOpenObsHandler({
    async open() {
      calls += 1
      return { ok: true, state: 'started', pid: 42 }
    },
  })
  const success = new FakeResponse()
  await handler(post, success, owner)
  assert.equal(success.statusCode, 200)
  assert.deepEqual(success.json(), { ok: true, state: 'started', pid: 42 })
  assert.equal(success.headers['cache-control'], 'no-store')
  assert.equal(calls, 1)

  const forbidden = new FakeResponse()
  await handler(post, forbidden, { principal: { kind: 'viewer' } })
  assert.equal(forbidden.statusCode, 403)
  assert.equal(forbidden.json().code, 'forbidden')
  assert.equal(calls, 1)

  const method = new FakeResponse()
  await handler({ method: 'GET', headers: {}, resume() {} }, method, owner)
  assert.equal(method.statusCode, 405)
  assert.equal(method.headers.allow, 'POST')

  const media = new FakeResponse()
  await handler({ method: 'POST', headers: { 'content-type': 'text/plain' }, resume() {} }, media, owner)
  assert.equal(media.statusCode, 415)
  assert.equal(calls, 1)

  const missing = createOpenObsHandler({
    async open() { return { ok: false, code: 'missing-executable', message: 'missing' } },
  })
  const unavailable = new FakeResponse()
  await missing(post, unavailable, owner)
  assert.equal(unavailable.statusCode, 503)
  assert.equal(unavailable.json().code, 'missing-executable')
})

test('apply registers the exact authenticated route with webServer', () => {
  let route
  let label
  const ctx = {
    webServer: { register(value) { route = value; return () => {} } },
    effect(fn, name) { label = name; fn(); return () => {} },
  }
  apply(ctx, { executable: 'C:/obs/obs64.exe' })
  assert.equal(route.kind, 'exact')
  assert.equal(route.path, OPEN_OBS_PATH)
  assert.equal(route.auth, 'required')
  assert.equal(typeof route.handler, 'function')
  assert.match(label, /obs-studio-rust/)
})
