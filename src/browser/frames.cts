const { log }: import('../log.cts').API = require('../log.cts')
const { previewMetrics }: import('../connection.cts').API = require('../connection.cts')
import type { Metrics } from '../metrics.cts'
import type { Job, Result } from './encoder.cts'
import type { Worker as EncoderWorker } from 'node:worker_threads'
type FrameSocket = {
  readyState: number
  once(event: 'close', fn: () => void): void
  send(data: Buffer): void
  close(code: number): void
}
const { Worker: Thread }: typeof import('node:worker_threads') = require('node:worker_threads')
const { adaptiveQuality }: import('./quality.cts').API = require('./quality.cts')

function stream(socket: FrameSocket, metrics: Metrics, modern = false) {
  const inFlight: { id: number; stamp: number; timer: NodeJS.Timeout }[] = []
  const quality = adaptiveQuality()
  const preview = previewMetrics(quality.current)
  let worker: EncoderWorker | undefined,
    pending: Job | null = null
  let latest: Buffer | null = null,
    restore = false,
    stopped = false
  let serial = 0,
    epoch = 0,
    lastMotion = -Infinity,
    lastCapture = -Infinity,
    nextStart = 0
  let quiet: NodeJS.Timeout | undefined,
    pace: NodeJS.Timeout | undefined,
    timeout: NodeJS.Timeout | undefined
  function cancelQueue() {
    clearTimeout(quiet)
    clearTimeout(pace)
    pace = undefined
    latest = null
    restore = false
  }
  function finish() {
    if (stopped) return
    stopped = true
    cancelQueue()
    for (const f of inFlight) clearTimeout(f.timer)
    inFlight.length = 0
    clearTimeout(timeout)
    pending = null
    void worker?.terminate()
  }
  socket.once('close', finish)
  function fail(error?: unknown) {
    if (stopped) return
    metrics.failure('encoding')
    log.failure('browser.encoding_failed', error)
    finish()
    socket.close(1011)
  }
  function startWorker() {
    const thread = new Thread(require.resolve('./encode-worker.cts'))
    thread.on('message', deliver)
    thread.on('error', fail)
    thread.on('exit', () => fail())
    return thread
  }
  function flush() {
    if (
      stopped ||
      pending ||
      inFlight.length >= (modern ? quality.capacity() : 1) ||
      !latest ||
      pace ||
      socket.readyState !== 1
    )
      return
    const now = performance.now()
    if (nextStart > now) {
      pace = setTimeout(
        () => {
          pace = undefined
          flush()
        },
        Math.ceil(nextStart - now)
      )
      return
    }
    const profile = quality.current()
    nextStart = now + 1000 / profile.fps
    pending = {
      src: latest,
      modern,
      serial: (serial + 1) >>> 0,
      epoch,
      profile,
      restore,
      motion: now - lastMotion < 420,
    }
    latest = null
    restore = false
    try {
      worker ??= startWorker()
      timeout = setTimeout(fail, 15000)
      worker.postMessage(pending)
    } catch (error) {
      fail(error)
    }
  }
  function deliver({ packet, dirty }: Result) {
    if (stopped || !pending) return
    clearTimeout(timeout)
    const job = pending
    pending = null
    if (job.epoch !== epoch) return flush()
    if (socket.readyState !== 1) return finish()
    if (packet) {
      serial = job.serial
      const stamp = performance.now()
      try {
        socket.send(Buffer.from(packet.buffer, packet.byteOffset, packet.byteLength))
      } catch (error) {
        return fail(error)
      }
      metrics.sent(packet.length)
      preview.sent(packet.length)
      const timer = setTimeout(() => {
        metrics.failure('timeout')
        log.failure('browser.ack_timeout')
        finish()
        socket.close(4002)
      }, 15000)
      inFlight.push({ id: serial, stamp, timer })
    }
    if (dirty && !latest) {
      quiet = setTimeout(() => {
        if (stopped || latest || job.epoch !== epoch) return
        latest = Buffer.from(job.src.buffer, job.src.byteOffset, job.src.byteLength)
        restore = true
        flush()
      }, 450)
    }
    flush()
  }
  return {
    preview,
    quality: quality.current,
    setQuality: quality.set,
    startupFailed() {
      metrics.failure('channel')
      log.failure('browser.start_failed')
    },
    reset() {
      epoch++
      cancelQueue()
      lastCapture = lastMotion = -Infinity
      nextStart = 0
    },
    push(buf: Buffer) {
      if (stopped) return
      clearTimeout(quiet)
      const now = performance.now()
      if (now - lastCapture < 120) lastMotion = now
      lastCapture = now
      if (latest && !restore) metrics.skipped()
      latest = buf
      restore = false
      flush()
    },
    motion() {
      lastMotion = performance.now()
    },
    ack(id: number) {
      const first = inFlight[0]
      if (stopped || !first || id !== first.id) return
      inFlight.shift()
      clearTimeout(first.timer)
      const ms = performance.now() - first.stamp
      metrics.acknowledged(ms)
      preview.acknowledged(ms)
      quality.observe(ms)
      flush()
    },
  }
}
export type FrameStream = ReturnType<typeof stream>
const api = { stream }
export type API = typeof api
module.exports = api
