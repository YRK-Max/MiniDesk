import type { IncomingMessage, ServerResponse } from 'node:http'
async function body(req: IncomingMessage, limit = 4096): Promise<Record<string, unknown> | null> {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) return null
    chunks.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null
  } catch {
    return null
  }
}
function respond(res: ServerResponse, status: number, data?: unknown) {
  if (!data) return res.writeHead(status).end()
  res
    .writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
    .end(JSON.stringify(data))
}
const api = { body, respond }
export type API = typeof api
module.exports = api
