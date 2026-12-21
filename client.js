window.__ModuleLoader__.load({
  id: '@local/obs-studio-rust',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'open-obs'
    const ENDPOINT = 'obs-studio-rust/open'
    const PANEL_ID = 'obs-stream'

    const DICTIONARIES = {
      en: {
        'action.label': 'OBS Streaming',
        'action.busy': 'Opening OBS…',
        'action.started': 'OBS started',
        'action.focused': 'OBS is in front',
        'action.running': 'OBS is already running',
        'action.starting': 'OBS is starting…',
        'page.description': 'This page opens the bundled OBS when selected. Use the button to bring OBS back or try again.',
        'page.hint': 'No separate OBS installation is required.',
        'status.busy': 'Opening OBS.',
        'status.started': 'OBS started.',
        'status.focused': 'OBS is now in the foreground.',
        'status.running': 'OBS is already running.',
        'status.starting': 'OBS is starting.',
        'error.windowTimeout': 'OBS is still running, but its window did not appear in time. Check OBS or try again.',
        'error.probeFailed': 'Could not check whether OBS is running. Please try again.',
        'error.timeout': 'Timed out waiting for OBS. Please try again.',
        'error.unresponsive': 'OBS is running but not responding. It was not closed or restarted; check OBS.',
        'error.hostUnavailable': 'The OBS plugin service is not available. Re-enable the plugin in DSH, then try again.',
        'error.lockFailed': 'Could not establish the local launch lock, so OBS was not started. Please try again.',
        'error.runtimeIntegrity': 'The bundled OBS runtime is incomplete or damaged. Re-clone or reinstall the plugin.',
        'error.unsupportedPlatform': 'This OBS launcher supports Windows only.',
        'error.missingExecutable': 'OBS executable was not found. Check the plugin configuration.',
        'error.missingWorkingDirectory': 'The OBS working directory was not found. Check the plugin configuration.',
        'error.spawnFailed': 'OBS could not be started.',
        'error.exited': 'OBS exited immediately after launch.',
        'error.forbidden': 'Only the DSH owner can open OBS.',
        'error.network': 'Could not reach DSH. Please try again.',
        'error.generic': 'Could not open OBS. Please try again.',
      },
      zh: {
        'action.label': 'OBS推流',
        'action.busy': '正在打开 OBS…',
        'action.started': 'OBS 已启动',
        'action.focused': '已切换到 OBS',
        'action.running': 'OBS 已在运行',
        'action.starting': 'OBS 正在启动…',
        'page.description': '进入此页面会自动打开内置 OBS；也可以再次点击按钮唤起或重试。',
        'page.hint': '无需另外安装 OBS。',
        'status.busy': '正在打开 OBS。',
        'status.started': 'OBS 已启动。',
        'status.focused': '已将 OBS 切换到前台。',
        'status.running': 'OBS 已在运行。',
        'status.starting': 'OBS 正在启动。',
        'error.windowTimeout': 'OBS 窗口没有及时出现；OBS 仍在运行，请检查或重试。',
        'error.probeFailed': '无法检查 OBS 的运行状态，请重试。',
        'error.timeout': '等待 OBS 响应超时，请重试。',
        'error.unresponsive': 'OBS 有进程但没有响应；未关闭或重启 OBS，请先检查 OBS 状态。',
        'error.hostUnavailable': 'OBS 插件服务不可用，请在 DSH 的插件页面重新启用后再试。',
        'error.lockFailed': '无法建立本地启动锁，未启动 OBS；请重试。',
        'error.runtimeIntegrity': '内置 OBS 运行文件不完整或已损坏，请重新克隆或重新安装插件。',
        'error.unsupportedPlatform': '此 OBS 启动插件仅支持 Windows。',
        'error.missingExecutable': '找不到 OBS 程序，请检查插件配置。',
        'error.missingWorkingDirectory': '找不到 OBS 工作目录，请检查插件配置。',
        'error.spawnFailed': '无法启动 OBS 进程。',
        'error.exited': 'OBS 启动后立即退出了。',
        'error.forbidden': '只有 DSH 所有者可以打开 OBS。',
        'error.network': '无法连接 DSH，请重试。',
        'error.generic': '无法打开 OBS，请重试。',
      },
    }

    const ERROR_KEYS = {
      'missing-executable': 'error.missingExecutable',
      'missing-working-directory': 'error.missingWorkingDirectory',
      'spawn-failed': 'error.spawnFailed',
      'internal-error': 'error.spawnFailed',
      'exited': 'error.exited',
      'forbidden': 'error.forbidden',
      'network': 'error.network',
      'timeout': 'error.timeout',
      'window-timeout': 'error.windowTimeout',
      'probe-failed': 'error.probeFailed',
      'unresponsive': 'error.unresponsive',
      'host-unavailable': 'error.hostUnavailable',
      'lock-failed': 'error.lockFailed',
      'runtime-integrity': 'error.runtimeIntegrity',
      'unsupported-platform': 'error.unsupportedPlatform',
    }

    const STYLES = `
.obs-stream-page {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: auto;
  padding: clamp(24px, 5vw, 56px);
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
}
.obs-stream-card {
  box-sizing: border-box;
  width: min(100%, 620px);
  margin: min(10vh, 88px) auto 0;
  padding: clamp(24px, 4vw, 40px);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 14px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 20px;
  background: var(--dsw-alias-bg-layer-1);
}
.obs-stream-icon {
  box-sizing: border-box;
  width: 56px;
  height: 56px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 16px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2);
}
.obs-stream-heading {
  margin: 2px 0 0;
  font-size: clamp(24px, 3vw, 30px);
  line-height: 1.25;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.obs-stream-copy {
  max-width: 46ch;
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 15px;
  line-height: 1.7;
}
.obs-stream-action {
  min-height: 44px;
  max-width: 100%;
  margin: 4px 0 0;
  padding: 9px 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  box-sizing: border-box;
  appearance: none;
  -webkit-appearance: none;
  border: none;
  border-radius: 12px;
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-base);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.5;
  text-align: center;
  cursor: pointer;
  transition: opacity 120ms ease;
}
.obs-stream-action:hover:not(:disabled) { opacity: 0.9; }
.obs-stream-action:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary));
  outline-offset: 3px;
}
.obs-stream-action:disabled { cursor: progress; opacity: 0.72; }
.obs-stream-spinner {
  flex: none;
  width: 14px;
  height: 14px;
  box-sizing: border-box;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: obs-stream-spin 800ms linear infinite;
}
@keyframes obs-stream-spin { to { transform: rotate(360deg); } }
.obs-stream-message {
  min-height: 22px;
  max-width: 46ch;
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 14px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.obs-stream-message[data-tone='success'] { color: var(--dsw-alias-state-success-primary); }
.obs-stream-message[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }
.obs-stream-note {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.obs-open-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (prefers-reduced-motion: reduce) {
  .obs-stream-action { transition: none; }
  .obs-stream-spinner { animation: none; }
}
@media (forced-colors: active) {
  .obs-stream-action:focus-visible { outline-color: Highlight; }
}
`

    function ObsGlyph({ size }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
        style: { flex: 'none', display: 'block' },
      },
      h('rect', { x: 2.5, y: 3.5, width: 19, height: 13.5, rx: 2.5 }),
      h('path', { d: 'M8 21h8M12 17v4' }),
      h('circle', { cx: 8, cy: 10.25, r: 2.5, fill: 'var(--dsw-alias-state-error-primary)', stroke: 'none' }),
      h('path', { d: 'M13 8.5h5M13 12h3.5', opacity: 0.72 }))
    }

    function errorKey(code) {
      return ERROR_KEYS[code] ?? 'error.generic'
    }

    /** Sidebar icon for the "OBS推流" global panel entry, beside 自由画布. */
    function ObsPanelIcon({ size }) {
      return h(ObsGlyph, { size })
    }

    /** Main panel: selecting the sidebar entry opens OBS, with status and retry. */
    function ObsStreamPage({ t }) {
      const [phase, setPhase] = React.useState('idle')
      const [detail, setDetail] = React.useState('')
      const busyRef = React.useRef(false)
      const timerRef = React.useRef(null)
      const requestRef = React.useRef(null)
      const aliveRef = React.useRef(true)
      const statusId = React.useId()
      const headingId = React.useId()

      React.useEffect(() => {
        aliveRef.current = true
        return () => {
          aliveRef.current = false
          if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current)
            timerRef.current = null
          }
          if (requestRef.current !== null) requestRef.current.abort()
        }
      }, [])

      const clearTimer = () => {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current)
          timerRef.current = null
        }
      }
      const scheduleIdle = durationMs => {
        clearTimer()
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null
          if (!aliveRef.current) return
          setPhase('idle')
          setDetail('')
        }, durationMs)
      }

      const handleClick = async () => {
        if (busyRef.current) return
        busyRef.current = true
        clearTimer()
        setPhase('busy')
        setDetail('')
        let nextPhase = 'error'
        let nextDetail = 'network'
        const controller = new AbortController()
        requestRef.current = controller
        // First launch may also reassemble CEF from its bundled chunks. The
        // Host can additionally wait up to 20s for the window plus bounded
        // probe overhead, so give the whole operation a 60s safety margin.
        const timeoutId = window.setTimeout(() => { controller.abort() }, 60000)
        try {
          const response = await fetch(ENDPOINT, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: '{}',
            signal: controller.signal,
          })
          let payload = null
          try { payload = await response.json() } catch { /* non-JSON error response */ }
          if (response.ok && payload !== null && payload.ok === true) {
            nextPhase = payload.state === 'focused' ? 'focused'
              : payload.state === 'running' ? 'running'
                : payload.state === 'starting' ? 'starting'
                  : 'started'
            nextDetail = ''
          } else {
            nextPhase = 'error'
            if (typeof payload?.code === 'string') nextDetail = payload.code
            else if (response.status === 401 || response.status === 403) nextDetail = 'forbidden'
            else if (response.status === 404 || response.status === 405) nextDetail = 'host-unavailable'
            else nextDetail = 'request-failed'
          }
        } catch (error) {
          nextPhase = 'error'
          nextDetail = error?.name === 'AbortError' ? 'timeout' : 'network'
        } finally {
          window.clearTimeout(timeoutId)
          if (requestRef.current === controller) requestRef.current = null
        }
        busyRef.current = false
        if (!aliveRef.current) return
        setPhase(nextPhase)
        setDetail(nextDetail)
        // Give failures more reading time (including the title tooltip) than
        // the short-lived success confirmation.
        scheduleIdle(nextPhase === 'error' ? 8000 : 4000)
      }

      // Selecting this sidebar panel launches OBS once per mount. Deferring the
      // call to a timer means React StrictMode's mount/cleanup probe cancels
      // the first timer and the surviving setup still launches exactly once.
      React.useEffect(() => {
        const launchTimer = window.setTimeout(() => { void handleClick() }, 0)
        return () => window.clearTimeout(launchTimer)
      }, [])

      let label = t('action.label')
      let message = ''
      let tone = 'neutral'
      if (phase === 'busy') {
        label = t('action.busy')
        message = t('status.busy')
      } else if (phase === 'started') {
        label = t('action.started')
        message = t('status.started')
        tone = 'success'
      } else if (phase === 'focused') {
        label = t('action.focused')
        message = t('status.focused')
        tone = 'success'
      } else if (phase === 'running') {
        label = t('action.running')
        message = t('status.running')
        tone = 'success'
      } else if (phase === 'starting') {
        label = t('action.starting')
        message = t('status.starting')
      } else if (phase === 'error') {
        message = t(errorKey(detail))
        tone = 'error'
      }

      const working = phase === 'busy' || phase === 'starting'
      return h(React.Fragment, null,
        h('style', null, STYLES),
        h('div', { className: 'obs-stream-page', 'data-state': phase },
          h('section', { className: 'obs-stream-card', 'aria-labelledby': headingId },
            h('div', { className: 'obs-stream-icon' }, h(ObsGlyph, { size: 32 })),
            h('h1', { id: headingId, className: 'obs-stream-heading' }, t('action.label')),
            h('p', { className: 'obs-stream-copy' }, t('page.description')),
            h('button', {
              type: 'button',
              className: 'obs-stream-action',
              'aria-label': t('action.label'),
              'aria-busy': working ? 'true' : undefined,
              'aria-describedby': statusId,
              disabled: working,
              onClick: handleClick,
            },
            working ? h('span', { className: 'obs-stream-spinner', 'aria-hidden': true }) : null,
            h('span', null, label)),
            h('p', {
              id: statusId,
              className: 'obs-stream-message',
              'data-tone': tone,
              role: 'status',
              'aria-live': 'polite',
              'aria-atomic': 'true',
            }, message),
            h('p', { className: 'obs-stream-note' }, t('page.hint'))))
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'obs-studio-rust: locale')
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, ObsStreamPage)), 'obs-studio-rust: OBS streaming panel')
        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 19,
          label: () => t('action.label'),
          locale: NS,
        }, ObsPanelIcon)), 'obs-studio-rust: OBS streaming panel entry')
      },
    }
  },
})
