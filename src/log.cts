// Fixed fields only. Never serialize an exception, a request or a user-supplied label.
type Failure =
  | 'account.request_failed'
  | 'channel.start_failed'
  | 'tmux.layout_failed'
  | 'tmux.layout_invalid'
  | 'tmux.action_failed'
  | 'browser.shutdown_failed'
  | 'browser.encoding_failed'
  | 'browser.ack_timeout'
  | 'browser.start_failed'
  | 'remote.start_failed'
  | 'remote.cleanup_failed'
  | 'files.root_unavailable'
  | 'files.scan_timeout'
const codes = new Set([
  'ENOENT',
  'MODULE_NOT_FOUND',
  'ERR_MODULE_NOT_FOUND',
  'EACCES',
  'EPERM',
  'EADDRINUSE',
  'ELOOP',
  'ENOTDIR',
  'EIO',
  'EMFILE',
  'ENOSPC',
  'ETIMEDOUT',
  'ECONNRESET',
  'ERR_SQLITE_ERROR',
])
function errorCode(error: unknown) {
  if (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    codes.has(error.code)
  )
    return error.code
  return error instanceof TypeError
    ? 'TypeError'
    : error instanceof SyntaxError
      ? 'SyntaxError'
      : 'Error'
}
function createLog(write: (line: string) => void) {
  function emit(
    level: 'info' | 'warn' | 'error',
    event: string,
    fields: Record<string, boolean | string | number | null>
  ) {
    write(JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }))
  }
  return {
    failure(event: Failure, error?: unknown) {
      emit('error', event, error === undefined ? {} : { code: errorCode(error) })
    },
    roots(available: number, total: number) {
      emit(available === total ? 'info' : 'warn', 'files.ready', { available, total })
    },
    source(header: 'x-real-ip' | 'x-forwarded-for' | null) {
      emit(header ? 'info' : 'warn', 'remote.source', { header, verified: !!header })
    },
    check({ https, ws, source }: import('./remote/edge.cts').Check) {
      emit(https && ws && source ? 'info' : 'warn', 'remote.check', {
        https,
        ws,
        source: source ?? null,
      })
    },
    retry(delayMs: number) {
      emit('warn', 'remote.retry', { delayMs })
    },
  }
}
const log = createLog((line) => console.error(line))
const api = { log, createLog }
export type API = typeof api
module.exports = api
