import type { Job, Result } from './encoder.cts'
const { parentPort: port }: typeof import('node:worker_threads') = require('node:worker_threads')
const { createEncoder }: import('./encoder.cts').API = require('./encoder.cts')
const encode = createEncoder()
// The controller submits at most one job at a time. Only compressed frames
// cross the thread boundary. The full decoded reference stays in this worker.
port?.on('message', async (job: Job) => {
  const result: Result = await encode(job)
  port.postMessage(result, result.packet ? [result.packet.buffer as ArrayBuffer] : [])
})
