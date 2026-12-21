window.__ModuleLoader__.load({
  id: '@local/obs-studio-rust',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'open-obs'
    const ENDPOINT = 'obs-studio-rust/open'

    const DICTIONARIES = {
      en: {
        'action.label': 'Open OBS',
        'action.busy': 'Opening OBS…',
        'action.started': 'OBS started',
        'action.focused': 'OBS is in front',
        'action.running': 'OBS is already running',
        'action.starting': 'OBS is starting…',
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
        'action.label': '打开 OBS',
        'action.busy': '正在打开 OBS…',
        'action.started': 'OBS 已启动',
        'action.focused': '已切换到 OBS',
        'action.running': 'OBS 已在运行',
        'action.starting': 'OBS 正在启动…',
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
/* The host's footer-actions list is a horizontal flex row. Slot rendering
   inserts two display:contents anchors between that flex parent and our root,
   so target the real flex parent through that exact host structure. Stacking
   prevents co-resident actions (cordis-panel) from squeezing this row to zero. */
div:has(> [data-slot='sidebar.footer.action'] > [data-slot-item] > .obs-open-root) {
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.obs-open-root {
  flex: none;
  min-width: 0;
  width: 100%;
  display: flex;
}
.obs-open-root[data-wide='false'] {
  flex: none;
  width: auto;
  justify-content: center;
}
.obs-open-trigger {
  position: relative;
  flex: 1;
  min-width: 0;
  width: 100%;
  height: 42px;
  margin: 0;
  padding: 0 calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px));
  display: flex;
  align-items: center;
  gap: var(--dsh-sidebar-label-gap, 6px);
  box-sizing: border-box;
  appearance: none;
  -webkit-appearance: none;
  border: none;
  border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
  border-radius: var(--dsw-radius-md, 12px);
  background: transparent;
  background-clip: padding-box;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-family: inherit;
  font-size: 14px;
  line-height: 22px;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  transition: background-color 120ms ease, color 120ms ease;
}
@media (hover: hover) {
  .obs-open-trigger:hover:not(:disabled) {
    background-color: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent));
  }
}
.obs-open-trigger:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary));
  outline-offset: -2px;
}
.obs-open-trigger:disabled {
  cursor: progress;
  opacity: 1;
}
.obs-open-root[data-wide='false'] .obs-open-trigger {
  flex: none;
  width: 36px;
  height: 36px;
  justify-content: center;
  gap: 0;
  padding: 0;
  border-inline: 0;
  background-clip: border-box;
}
.obs-open-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 400;
}
.obs-open-root[data-state='busy'] .obs-open-label {
  color: var(--dsw-alias-label-secondary);
}
.obs-open-root[data-state='started'] .obs-open-label,
.obs-open-root[data-state='focused'] .obs-open-label {
  color: var(--dsw-alias-state-success-primary);
}
.obs-open-root[data-state='starting'] .obs-open-label,
.obs-open-root[data-state='running'] .obs-open-label {
  color: var(--dsw-alias-label-secondary);
}
.obs-open-root[data-state='error'] .obs-open-label {
  color: var(--dsw-alias-state-error-primary);
}
.obs-open-spinner {
  flex: none;
  width: 14px;
  height: 14px;
  box-sizing: border-box;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: obs-open-spin 800ms linear infinite;
}
@keyframes obs-open-spin {
  to { transform: rotate(360deg); }
}
.obs-open-status-mark {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1.5px solid currentColor;
  color: var(--dsw-alias-state-success-primary);
}
.obs-open-root[data-state='error'] .obs-open-status-mark {
  color: var(--dsw-alias-state-error-primary);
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
  .obs-open-trigger { transition: none; }
  .obs-open-spinner { animation: none; }
}
@media (forced-colors: active) {
  .obs-open-trigger:focus-visible { outline-color: Highlight; }
  .obs-open-root .obs-open-status-mark { border-color: CanvasText; color: Highlight; }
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

    function SuccessMark() {
      return h('svg', {
        width: 9,
        height: 9,
        viewBox: '0 0 12 12',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
      }, h('path', { d: 'M2.2 6.2 4.8 8.7 9.8 3.6' }))
    }

    function ErrorMark() {
      return h('svg', {
        width: 9,
        height: 9,
        viewBox: '0 0 12 12',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        'aria-hidden': true,
        focusable: false,
      }, h('path', { d: 'M6 2.4v4.3' }), h('circle', { cx: 6, cy: 9.3, r: 0.9, fill: 'currentColor', stroke: 'none' }))
    }

    function errorKey(code) {
      return ERROR_KEYS[code] ?? 'error.generic'
    }

    function OpenObsButton({ wide, t }) {
      const [phase, setPhase] = React.useState('idle')
      const [detail, setDetail] = React.useState('')
      const busyRef = React.useRef(false)
      const timerRef = React.useRef(null)
      const requestRef = React.useRef(null)
      const aliveRef = React.useRef(true)
      const statusId = React.useId()

      React.useEffect(() => () => {
        aliveRef.current = false
        if (timerRef.current !== null) window.clearTimeout(timerRef.current)
        if (requestRef.current !== null) requestRef.current.abort()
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

      let label = t('action.label')
      let liveText = ''
      if (phase === 'busy') {
        label = t('action.busy')
        liveText = t('status.busy')
      } else if (phase === 'started') {
        label = t('action.started')
        liveText = t('status.started')
      } else if (phase === 'focused') {
        label = t('action.focused')
        liveText = t('status.focused')
      } else if (phase === 'running') {
        label = t('action.running')
        liveText = t('status.running')
      } else if (phase === 'starting') {
        label = t('action.starting')
        liveText = t('status.starting')
      } else if (phase === 'error') {
        label = t(errorKey(detail))
        liveText = label
      }

      const working = phase === 'busy' || phase === 'starting'
      const showRailStatus = !wide && phase !== 'idle' && !working
      return h(React.Fragment, null,
        h('style', null, STYLES),
        h('div', {
          className: 'obs-open-root',
          'data-wide': wide ? 'true' : 'false',
          'data-state': phase,
        },
        h('button', {
          type: 'button',
          className: 'obs-open-trigger',
          'aria-label': t('action.label'),
          'aria-busy': working ? 'true' : undefined,
          title: wide && phase !== 'error' ? undefined : label,
          disabled: working,
          onClick: handleClick,
        },
        working
          ? h('span', { className: 'obs-open-spinner', 'aria-hidden': true })
          : showRailStatus
            ? h('span', { className: 'obs-open-status-mark', 'aria-hidden': true },
                phase === 'error' ? h(ErrorMark) : h(SuccessMark))
            : h(ObsGlyph, { size: wide ? 16 : 18 }),
        wide ? h('span', { className: 'obs-open-label' }, label) : null),
        h('span', {
          id: statusId,
          className: 'obs-open-sr',
          role: 'status',
          'aria-live': 'polite',
          'aria-atomic': 'true',
        }, liveText))
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'obs-studio-rust: locale')
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'open-obs',
          order: 10,
          label: () => t('action.label'),
          locale: NS,
        }, OpenObsButton)), 'obs-studio-rust: sidebar footer action')
      },
    }
  },
})
