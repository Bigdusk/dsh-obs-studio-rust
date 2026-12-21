import { execFile as execFileCallback, spawn as spawnCallback } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { open, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import net from 'node:net'
import { homedir, userInfo } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Host HTTP path. The browser half addresses it without the leading slash. */
export const OPEN_OBS_PATH = '/obs-studio-rust/open'

/** Runtime shipped inside this plugin, resolved relative to this module. */
export const BUNDLED_RUNTIME_ROOT = fileURLToPath(new URL('../runtime/obs-studio-rust', import.meta.url))

/** Default entry point: the bundled OBS-Studio-Rust, wherever the plugin is installed. */
export const DEFAULT_EXECUTABLE = join(BUNDLED_RUNTIME_ROOT, 'bin', '64bit', 'obs64.exe')

const DEFAULT_ARGS = ['--allow-opengl']
const DEFAULT_WINDOW_TIMEOUT_MS = 20_000
const DEFAULT_WINDOW_POLL_MS = 250

function defaultLockName() {
  let username = 'user'
  try { username = userInfo().username } catch { /* best effort for a per-user pipe name */ }
  const id = createHash('sha256').update(`${homedir()}|${username}`).digest('hex').slice(0, 24)
  return `\\\\.\\pipe\\dsh-obs-studio-rust-launch-${id}`
}

/**
 * Environment variables OBS needs for Windows, its profile paths, temp files
 * and its renderer. Everything else — especially DSH and provider API keys —
 * is deliberately not inherited by the OBS process or its plugins.
 */
const SAFE_ENVIRONMENT_KEYS = new Set([
  'ALLUSERSPROFILE', 'APPDATA', 'COMMONPROGRAMFILES', 'COMMONPROGRAMFILES(X86)',
  'COMMONPROGRAMW6432', 'COMPUTERNAME', 'COMSPEC', 'HOMEDRIVE', 'HOMEPATH',
  'LOCALAPPDATA', 'LOGONSERVER', 'NUMBER_OF_PROCESSORS', 'OS', 'PATH', 'PATHEXT',
  'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'PROCESSOR_LEVEL', 'PROCESSOR_REVISION',
  'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'PUBLIC',
  'SESSIONNAME', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'TMP', 'USERDOMAIN', 'USERNAME',
  'USERPROFILE', 'WINDIR',
])

/** Build the minimal child environment for OBS without DSH credentials. */
export function scrubEnvironment(source = process.env) {
  const clean = {}
  for (const [key, value] of Object.entries(source ?? {})) {
    if (value !== undefined && SAFE_ENVIRONMENT_KEYS.has(key.toUpperCase())) clean[key] = String(value)
  }
  return clean
}

/**
 * PowerShell helper that both discovers an existing OBS window and asks Windows
 * to restore/focus it. It only prints a short machine-readable result.
 * Keep the here-string terminators at column zero for Windows PowerShell.
 */
const PROBE_AND_FOCUS_SCRIPT = `$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class ObsOpenNative {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fUnknown);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
    public static IntPtr FindObsWindow(uint targetPid) {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            if (pid == targetPid) {
                StringBuilder title = new StringBuilder(512);
                GetWindowText(hWnd, title, title.Capacity);
                string text = title.ToString();
                if (text.StartsWith("OBS Studio") || text.StartsWith("OBS-Studio")) {
                    found = hWnd;
                    return false;
                }
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }
}
'@
$all = @(Get-Process -Name obs64 -ErrorAction SilentlyContinue | Sort-Object StartTime -Descending)
if ($all.Count -eq 0) {
    Write-Output 'none'
    exit 0
}
$withWindow = @()
foreach ($candidate in $all) {
    $candidateWindow = [ObsOpenNative]::FindObsWindow([uint32]$candidate.Id)
    if ($candidateWindow -ne [IntPtr]::Zero) {
        $withWindow += [pscustomobject]@{ Process = $candidate; Window = $candidateWindow }
    }
}
if ($withWindow.Count -eq 0) {
    Write-Output ('starting:' + $all[0].Id)
    exit 0
}
# Prefer a responsive window; if every OBS window is hung, report that state
# instead of claiming success. Never terminate or restart the user's OBS.
$responsive = @($withWindow | Where-Object { $_.Process.Responding })
$chosen = $withWindow[0]
if ($responsive.Count -gt 0) { $chosen = $responsive[0] }
$h = [IntPtr]$chosen.Window
$p = $chosen.Process
if ([ObsOpenNative]::IsIconic($h)) { [void][ObsOpenNative]::ShowWindowAsync($h, 9) } else { [void][ObsOpenNative]::ShowWindowAsync($h, 5) }
[void][ObsOpenNative]::BringWindowToTop($h)
[ObsOpenNative]::SwitchToThisWindow($h, $true)
[void][ObsOpenNative]::SetForegroundWindow($h)
Start-Sleep -Milliseconds 150
if (-not $p.Responding) { Write-Output ('unresponsive:' + $p.Id) }
elseif ([ObsOpenNative]::GetForegroundWindow() -eq $h) { Write-Output ('focused:' + $p.Id) }
else { Write-Output ('running:' + $p.Id) }
`

/** Normalize optional row config into a complete launcher description. */
export function normalizeConfig(config) {
  const input = config !== null && typeof config === 'object' ? config : {}
  const executable = typeof input.executable === 'string' && input.executable.trim() !== ''
    ? input.executable.trim()
    : DEFAULT_EXECUTABLE
  const workingDirectory = typeof input.workingDirectory === 'string' && input.workingDirectory.trim() !== ''
    ? input.workingDirectory.trim()
    : dirname(executable)
  const args = Array.isArray(input.args)
    ? input.args.filter(argument => typeof argument === 'string')
    : [...DEFAULT_ARGS]
  const fallbackExecutables = Array.isArray(input.fallbackExecutables)
    ? input.fallbackExecutables
      .filter(candidate => typeof candidate === 'string')
      .map(candidate => candidate.trim())
      .filter(candidate => candidate !== '' && candidate !== executable && isAbsolute(candidate))
    : []
  return { executable, workingDirectory, args, fallbackExecutables: [...new Set(fallbackExecutables)] }
}

/** Parse one line emitted by PROBE_AND_FOCUS_SCRIPT. */
export function parseProbeOutput(text) {
  const lines = String(text ?? '').trim().split(/\r?\n/).filter(line => line.trim() !== '')
  const line = lines.at(-1)?.trim() ?? ''
  if (line === '' || line === 'none') return null
  const separator = line.indexOf(':')
  if (separator < 0) return null
  const state = line.slice(0, separator)
  if (state !== 'focused' && state !== 'running' && state !== 'starting' && state !== 'unresponsive') return null
  const pid = Number.parseInt(line.slice(separator + 1), 10)
  return { ok: true, state, ...(Number.isInteger(pid) ? { pid } : {}) }
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function probeExistingOBS(execFile, platform) {
  if (platform !== 'win32') {
    return Promise.resolve({
      ok: false,
      code: 'unsupported-platform',
      message: 'The OBS launcher supports Windows only.',
    })
  }
  const encoded = Buffer.from(PROBE_AND_FOCUS_SCRIPT, 'utf16le').toString('base64')
  const command = [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-EncodedCommand', encoded,
  ]
  return new Promise(resolve => {
    try {
      execFile('powershell.exe', command, {
        windowsHide: true,
        // A hung OBS window can make .Responding take its full 5s wait before
        // the PowerShell helper prints "unresponsive:..."; leave startup and
        // Add-Type room so we receive that precise state rather than a timeout.
        timeout: 8000,
        maxBuffer: 64 * 1024,
        encoding: 'utf8',
      }, (error, stdout) => {
        if (error) {
          resolve({ ok: false, code: 'probe-failed', message: describeError(error) })
          return
        }
        const line = String(stdout ?? '').trim().split(/\r?\n/).filter(entry => entry.trim() !== '').at(-1)?.trim() ?? ''
        if (line === 'none') {
          resolve({ ok: true, result: null })
          return
        }
        const parsed = parseProbeOutput(stdout)
        if (parsed === null) {
          resolve({
            ok: false,
            code: 'probe-failed',
            message: `Unexpected OBS window probe output: ${line.slice(0, 200)}`,
          })
          return
        }
        resolve({ ok: true, result: parsed })
      })
    } catch {
      resolve({ ok: false, code: 'probe-failed', message: 'Could not start the OBS window probe.' })
    }
  })
}

/**
 * Cross-process launch lock: an exclusive Windows named-pipe listener. The OS
 * owns the namespace and releases the name immediately when this process dies,
 * so there is no stale lock to reclaim and no recovery race. Other Hosts get
 * EADDRINUSE and report OBS as already starting instead of spawning again.
 */
function acquireLaunchLock(lockName, platform) {
  if (platform !== 'win32') return Promise.resolve({ acquired: true, release: async () => {} })
  return new Promise(resolve => {
    let settled = false
    const server = net.createServer(socket => socket.destroy())
    const cleanup = () => {
      server.off('listening', onListening)
      server.off('error', onError)
    }
    const onListening = () => {
      if (settled) return
      settled = true
      cleanup()
      // The server stays only to own the name; accepted connections are
      // immediately destroyed by the connection handler above.
      server.on('error', () => {})
      resolve({
        acquired: true,
        release: () => new Promise(done => {
          let finished = false
          let timer = null
          const finish = () => {
            if (finished) return
            finished = true
            if (timer !== null) clearTimeout(timer)
            done()
          }
          try {
            server.close(finish)
          } catch {
            finish()
            return
          }
          timer = setTimeout(finish, 1000)
          timer.unref?.()
        }),
      })
    }
    const onError = error => {
      if (settled) return
      settled = true
      cleanup()
      if (error?.code === 'EADDRINUSE') resolve({ acquired: false })
      else resolve({ error: { ok: false, code: 'lock-failed', message: describeError(error) } })
    }
    server.once('listening', onListening)
    server.once('error', onError)
    server.listen(lockName)
  })
}

async function sha256File(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

async function writeAll(handle, buffer) {
  let offset = 0
  while (offset < buffer.length) {
    const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset)
    if (bytesWritten <= 0) throw new Error('short write while assembling the bundled OBS library')
    offset += bytesWritten
  }
}

/**
 * Reassemble the one large CEF library that is chunked for GitHub's 100 MB
 * blob limit. Runs before the first launch, writes atomically, verifies the
 * full SHA-256, and records a sidecar so later launches only pay a size check.
 * A bad chunk fails closed (runtime-integrity) and never leaves a partial DLL
 * that OBS could try to load.
 */
export async function ensureBundledRuntime(root = BUNDLED_RUNTIME_ROOT) {
  const manifestPath = join(root, 'runtime-manifest.json')
  if (!existsSync(manifestPath)) return { ok: true, assembled: false }

  let manifest
  try {
    // Tolerate a UTF-8 BOM from Windows editors / PowerShell Set-Content.
    manifest = JSON.parse((await readFile(manifestPath, 'utf8')).replace(/^\uFEFF/, ''))
  } catch (error) {
    return { ok: false, code: 'runtime-integrity', message: `Could not read bundled OBS runtime manifest: ${describeError(error)}` }
  }
  if (manifest?.format !== 1 || typeof manifest.file !== 'string' || !Number.isInteger(manifest.size)
    || typeof manifest.sha256 !== 'string' || !Array.isArray(manifest.chunks) || manifest.chunks.length === 0) {
    return { ok: false, code: 'runtime-integrity', message: 'Bundled OBS runtime manifest is invalid.' }
  }

  const expectedHash = manifest.sha256.toLowerCase()
  const target = join(root, manifest.file)
  const marker = `${target}.dsh-sha256`
  if (existsSync(target) && statSync(target).size === manifest.size) {
    let markerMatches = false
    try { markerMatches = (await readFile(marker, 'utf8')).trim().toLowerCase() === expectedHash } catch { /* recompute */ }
    if (markerMatches) return { ok: true, assembled: false }
    const actual = await sha256File(target)
    if (actual === expectedHash) {
      try { await writeFile(marker, expectedHash) } catch { /* worst case: hash was checked for this launch */ }
      return { ok: true, assembled: false }
    }
  }

  const temporary = `${target}.dsh-assemble.tmp`
  let handle = null
  try {
    handle = await open(temporary, 'w')
    const hash = createHash('sha256')
    let total = 0
    for (const part of manifest.chunks) {
      if (typeof part?.path !== 'string' || !Number.isInteger(part.size) || part.size <= 0) {
        throw new Error('invalid chunk entry in runtime manifest')
      }
      const chunk = await readFile(join(root, part.path))
      if (chunk.length !== part.size) throw new Error(`chunk size mismatch: ${part.path}`)
      hash.update(chunk)
      await writeAll(handle, chunk)
      total += chunk.length
    }
    await handle.close()
    handle = null
    if (total !== manifest.size) throw new Error(`assembled size mismatch: expected ${manifest.size}, got ${total}`)
    const digest = hash.digest('hex')
    if (digest !== expectedHash) throw new Error(`SHA-256 mismatch: expected ${expectedHash}, got ${digest}`)
    await unlink(target).catch(() => {})
    await rename(temporary, target)
    try { await writeFile(marker, expectedHash) } catch { /* checked by hash next time */ }
    return { ok: true, assembled: true }
  } catch (error) {
    if (handle !== null) await handle.close().catch(() => {})
    await unlink(temporary).catch(() => {})
    return { ok: false, code: 'runtime-integrity', message: `Bundled OBS runtime is incomplete or damaged: ${describeError(error)}` }
  }
}

/**
 * Create one serialized "open OBS" operation.
 *
 * The operation first looks for a running OBS window (and tries to raise it).
 * If none exists it starts the configured executable detached, with inherited
 * stdio ignored so OBS keeps running independently of DSH.
 *
 * @param {unknown} config - row config from cordis.patch.yml.
 * @param {Record<string, unknown>} [deps] - test seams for process/platform APIs.
 */
export function createObsLauncher(config, deps = {}) {
  const settings = normalizeConfig(config)
  const platform = deps.platform ?? process.platform
  const fileExists = deps.existsSync ?? existsSync
  const spawn = deps.spawn ?? spawnCallback
  const execFile = deps.execFile ?? execFileCallback
  const delay = deps.delay ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
  const now = deps.now ?? Date.now
  const windowTimeoutMs = deps.windowTimeoutMs ?? DEFAULT_WINDOW_TIMEOUT_MS
  const windowPollMs = deps.windowPollMs ?? DEFAULT_WINDOW_POLL_MS
  const environment = scrubEnvironment(deps.environment ?? process.env)
  const lockName = deps.lockName ?? defaultLockName()
  let inFlight = null

  function outcomeOf(observed) {
    if (observed !== null && observed.state === 'unresponsive') {
      const suffix = Number.isInteger(observed.pid) ? ` (PID ${observed.pid})` : ''
      return {
        ok: false,
        code: 'unresponsive',
        message: `OBS is running but not responding${suffix}. It was not closed or restarted.`,
        ...(Number.isInteger(observed.pid) ? { pid: observed.pid } : {}),
      }
    }
    return observed
  }

  async function waitForObsWindow(child) {
    const deadline = now() + windowTimeoutMs
    let unresponsiveSeen = false
    for (;;) {
      if (child !== null && child.exitCode !== null) {
        return {
          ok: false,
          code: 'exited',
          message: `OBS exited before showing a window (code ${child.exitCode}).`,
        }
      }
      const probed = await probeExistingOBS(execFile, platform)
      if (!probed.ok) return probed
      const observed = probed.result
      if (observed !== null && observed.state !== 'starting') {
        // A window exists and the probe has already tried to restore/focus it.
        // A newly spawned window can briefly reject responsiveness checks
        // while Qt initializes; require a second probe before declaring a hang.
        if (observed.state === 'unresponsive' && child !== null && !unresponsiveSeen && now() < deadline) {
          unresponsiveSeen = true
          await delay(windowPollMs)
          continue
        }
        return outcomeOf(observed)
      }
      unresponsiveSeen = false
      if (observed === null && child === null) {
        return { ok: false, code: 'exited', message: 'OBS exited before showing a window.' }
      }
      if (now() >= deadline) {
        return {
          ok: false,
          code: 'window-timeout',
          message: `OBS did not show a window within ${Math.ceil(windowTimeoutMs / 1000)} seconds.`,
        }
      }
      await delay(windowPollMs)
    }
  }

  async function runOpen() {
    const initialProbe = await probeExistingOBS(execFile, platform)
    if (!initialProbe.ok) return initialProbe
    const existing = initialProbe.result
    if (existing !== null && existing.state !== 'starting') return outcomeOf(existing)

    let child = null
    if (existing === null) {
      const candidates = [
        { executable: settings.executable, workingDirectory: settings.workingDirectory },
        ...settings.fallbackExecutables.map(executable => ({ executable, workingDirectory: dirname(executable) })),
      ]
      const chosen = candidates.find(candidate => fileExists(candidate.executable) && fileExists(candidate.workingDirectory))
      if (chosen === undefined) {
        const someExecutableExists = candidates.some(candidate => fileExists(candidate.executable))
        return {
          ok: false,
          code: someExecutableExists ? 'missing-working-directory' : 'missing-executable',
          message: someExecutableExists
            ? `OBS working directory not found for any candidate executable: ${candidates.map(candidate => candidate.executable).join(', ')}`
            : `OBS executable not found. Tried: ${candidates.map(candidate => candidate.executable).join(', ')}`,
        }
      }
      if (chosen.executable === DEFAULT_EXECUTABLE) {
        const runtime = await ensureBundledRuntime()
        if (!runtime.ok) return runtime
      }

      try {
        child = spawn(chosen.executable, settings.args, {
          cwd: chosen.workingDirectory,
          detached: true,
          stdio: 'ignore',
          env: environment,
          // Keep the GUI window visible. Node's windowsHide:true sets a hidden
          // STARTUPINFO show state that can keep Qt's first ShowWindow hidden.
          windowsHide: false,
        })
      } catch (error) {
        return { ok: false, code: 'spawn-failed', message: describeError(error) }
      }

      const spawned = await new Promise(resolve => {
        let settled = false
        const settle = value => {
          if (settled) return
          settled = true
          child.off('spawn', onSpawn)
          child.off('error', onError)
          resolve(value)
        }
        const onSpawn = () => { settle({ ok: true }) }
        const onError = error => {
          settle({
            ok: false,
            code: error?.code === 'ENOENT' ? 'missing-executable' : 'spawn-failed',
            message: describeError(error),
          })
        }
        child.once('spawn', onSpawn)
        child.once('error', onError)
      })
      if (!spawned.ok) return spawned

      // Keep a late child-process error from becoming uncaught in the Host.
      child.on('error', () => {})
      child.unref()
    }

    const observed = await waitForObsWindow(child)
    if (!observed.ok) return observed
    if (child === null) return observed
    // "started" means the OBS main window is now present, not merely that a
    // process was created. The probe has already restored and focused it.
    return {
      ok: true,
      state: 'started',
      ...(Number.isInteger(child.pid) ? { pid: child.pid } : {}),
    }
  }

  async function open() {
    if (inFlight !== null) return inFlight
    const current = (async () => {
      const lock = await acquireLaunchLock(lockName, platform)
      if (lock.error) return lock.error
      if (!lock.acquired) {
        // Another DSH Host owns the launch. Do not block or duplicate it: an
        // already-visible window can still be raised; otherwise report that
        // OBS is already in progress.
        const probed = await probeExistingOBS(execFile, platform)
        if (!probed.ok) return probed
        if (probed.result !== null) return outcomeOf(probed.result)
        return { ok: true, state: 'starting', message: 'Another DSH window is already opening OBS.' }
      }
      try {
        return await runOpen()
      } finally {
        await lock.release()
      }
    })()
    inFlight = current
    try {
      return await current
    } finally {
      if (inFlight === current) inFlight = null
    }
  }

  return { settings, open }
}
