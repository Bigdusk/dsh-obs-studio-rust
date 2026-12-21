import { createObsLauncher, OPEN_OBS_PATH } from './lib/launcher.js'

/** Cordis function-plugin name. */
export const name = 'obs-studio-rust'

/** The route carrier is the only required Host service. */
export const inject = ['webServer']

/** JSON response with live-state caching disabled. */
function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/**
 * Build the owner-only POST handler around one launcher. Kept separate from
 * apply for focused route tests.
 */
export function createOpenObsHandler(launcher) {
  return async function openObsHandler(req, res, peer) {
    if (peer?.principal?.kind !== 'owner') {
      sendJson(res, 403, { ok: false, code: 'forbidden', message: 'owner access required' })
      return
    }
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST')
      sendJson(res, 405, { ok: false, code: 'method-not-allowed', message: 'POST required' })
      return
    }

    const essence = String(req.headers?.['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
    if (essence !== 'application/json') {
      if (typeof req.resume === 'function') req.resume()
      sendJson(res, 415, { ok: false, code: 'unsupported-media-type', message: 'content-type must be application/json' })
      return
    }

    const declaredLength = Number(req.headers?.['content-length'] ?? 0)
    if (Number.isFinite(declaredLength) && declaredLength > 1024) {
      if (typeof req.resume === 'function') req.resume()
      sendJson(res, 413, { ok: false, code: 'payload-too-large', message: 'request body is too large' })
      return
    }
    if (typeof req.resume === 'function') req.resume()

    try {
      const result = await launcher.open()
      if (result.ok) {
        sendJson(res, 200, result)
        return
      }
      const unavailable = result.code === 'missing-executable' || result.code === 'missing-working-directory'
      sendJson(res, unavailable ? 503 : 500, result)
    } catch (error) {
      sendJson(res, 500, {
        ok: false,
        code: 'internal-error',
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }
}

/** Register the authenticated owner-only launch endpoint for the sidebar button. */
export function apply(ctx, config) {
  const launcher = createObsLauncher(config)
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: OPEN_OBS_PATH,
    auth: 'required',
    handler: createOpenObsHandler(launcher),
  }), `obs-studio-rust: POST ${OPEN_OBS_PATH}`)
}
