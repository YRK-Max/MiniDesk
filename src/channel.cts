// Treat every payload field as untrusted until its handler checks it.
export type Message = { type: string; [key: string]: unknown }
export type Channel = {
  readyState: number
  bufferedAmount: number
  close(code: number): void
  send(data: string | Buffer): void
  once(event: 'close', fn: () => void): void
  on(event: 'message', fn: (raw: Buffer | string) => void): void
}
function isMessage(value: unknown): value is Message {
  return !!value && typeof value === 'object' && 'type' in value && typeof value.type === 'string'
}
function readMessage(raw: Buffer | string) {
  const value: unknown = JSON.parse(raw.toString())
  return isMessage(value) ? value : null
}
const api = { readMessage }
export type API = typeof api
module.exports = api
