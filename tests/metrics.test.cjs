const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const sharp = require('sharp')
const { createMetrics } = require('../src/metrics.cts')
const { stream } = require('../src/browser/frames.cts')
const { encodeHeader, decodeHeader } = require('../public/frame-codec.mjs')

test('rates use measured time across five samples, failures survive idle periods', () => {
  let reading = { time: 0, cpu: 0, active: 0 }
  const m = createMetrics(() => reading)
  assert.equal(m.snapshot([]).cpu, null)
  m.sent(2500)
  m.sent(1500)
  m.acknowledged(20)
  m.acknowledged(60)
  m.skipped()
  m.failure('channel')
  reading = { time: 2000, cpu: 3000, active: 200 }
  m.sample()
  const clients = [
    { readyState: 1, route: '/desk/term' },
    { readyState: 1, route: '/desk/view' },
    { readyState: 3, route: '/desk/term' },
  ]
  const { trend, ...summary } = m.snapshot(clients)
  assert.equal(trend[0].kbps, 16)
  assert.deepEqual(summary, {
    cpu: 150,
    loop: 10,
    windowMs: 2000,
    fps: 1,
    kbps: 16,
    skipped: 1,
    ackMs: 40,
    terminals: 1,
    views: 1,
    errors: { channel: 1, encoding: 0, timeout: 0 },
  })
  for (let i = 0; i < 5; i++) {
    reading = { ...reading, time: reading.time + 1000 }
    m.sample()
  }
  const idle = m.snapshot([])
  assert.equal(idle.windowMs, 5000)
  assert.equal(idle.fps, 0)
  assert.equal(idle.ackMs, null)
  assert.equal(idle.errors.channel, 1)
  assert.equal(idle.skipped, 0)
})

test('frame protocol preserves network byte order and rejects truncated or invalid frames', () => {
  const h = encodeHeader(257, 800, 600, { left: 10, top: 20, width: 790, height: 580 })
  assert.deepEqual([...h.slice(0, 8)], [0, 0, 1, 1, 3, 32, 2, 88])
  const packet = Uint8Array.from([...h, 1])
  assert.deepEqual(decodeHeader(packet.buffer), {
    id: 257,
    w: 800,
    h: 600,
    x: 10,
    y: 20,
    width: 790,
    height: 580,
  })
  assert.throws(() => decodeHeader(h.buffer), RangeError)
  packet[12] = 255
  assert.throws(() => decodeHeader(packet.buffer), RangeError)
})

test('encoded frames record actual payload sizes, coalescing and unique acknowledgements', async (t) => {
  const socket = new EventEmitter()
  socket.readyState = 1
  socket.send = (packet) => socket.emit('packet', packet)
  socket.close = () => socket.emit('close')
  t.after(() => socket.close())
  let time = 0
  const metrics = createMetrics(() => ({ time, cpu: 0, active: 0 }))
  const frames = stream(socket, metrics)
  const image = await sharp({ create: { width: 80, height: 64, channels: 3, background: 'red' } })
    .jpeg()
    .toBuffer()
  const sent = once(socket, 'packet', { signal: AbortSignal.timeout(5000) })
  frames.push(image)
  const [packet] = await sent
  const { id, w, h } = decodeHeader(Uint8Array.from(packet).buffer)
  assert.equal(w, 80)
  assert.equal(h, 64)
  frames.push(image)
  frames.push(image)
  frames.ack(id + 1)
  time = 1000
  metrics.sample()
  assert.equal(metrics.snapshot([]).ackMs, null)
  frames.ack(id)
  time = 2000
  metrics.sample()
  const report = metrics.snapshot([])
  assert.equal(report.fps, 0.5)
  assert.equal(report.kbps, Math.round(((packet.length * 8) / 2000) * 10) / 10)
  assert.equal(report.skipped, 1)
  assert.ok(report.ackMs !== null)
})

test('adaptive quality degrades under congestion and recovers without boundary oscillation', () => {
  const { adaptiveQuality } = require('../src/browser/quality.cts')
  const q = adaptiveQuality()
  const normal = q.current()
  for (const ms of [80, 92, 78, 91, 89]) q.observe(ms)
  assert.deepEqual(q.current(), normal)
  for (let i = 0; i < 6; i++) q.observe(300)
  const slow = q.current()
  assert.equal(slow.fps, 5)
  assert.ok(slow.scale < normal.scale && slow.quality < normal.quality)
  q.observe(10)
  assert.deepEqual(q.current(), slow)
  for (let i = 0; i < 30; i++) q.observe(12)
  assert.equal(q.current().fps, 30)
  assert.ok(q.current().scale > normal.scale && q.current().quality > normal.quality)
})
test('time series are bounded and use real elapsed time without inventing acknowledgements', () => {
  let time = 0
  const m = createMetrics(() => ({ time, cpu: time / 2, active: time / 10 }))
  for (let i = 1; i <= 350; i++) {
    time = i * 1000
    m.sent(2000)
    if (i === 349) m.acknowledged(60)
    m.sample()
  }
  const recent = m.snapshot([]).trend,
    long = m.snapshot([], true).trend
  assert.equal(recent.length, 60)
  assert.equal(long.length, 60)
  assert.equal(long[0].age, 295000)
  assert.equal(recent[0].age, 59000)
  assert.equal(long.at(-1).cpu, 50)
  assert.equal(long.at(-1).fps, 1)
  assert.equal(long.at(-1).kbps, 16)
  assert.equal(long.at(-1).ackMs, 60)
  assert.equal(recent.at(-1).ackMs, null)
  time += 301000
  m.sample()
  assert.equal(m.snapshot([], true).trend.length, 1)
})
function pipeline(t, modern = false) {
  const socket = new EventEmitter()
  socket.readyState = 1
  socket.send = (packet) => socket.emit('packet', packet)
  socket.close = (code) => socket.emit('close', code)
  t.after(() => socket.close())
  const metrics = createMetrics()
  const frames = stream(socket, metrics, modern)
  const next = () =>
    once(socket, 'packet', { signal: AbortSignal.timeout(4000) }).then(([packet]) => packet)
  return { frames, metrics, socket, next }
}
function image(width, background) {
  return sharp({ create: { width, height: 80, channels: 3, background } })
    .jpeg()
    .toBuffer()
}
test('worker ignores previous tabs and restores full resolution after motion', async (t) => {
  const { frames, next } = pipeline(t)
  const red = await image(80, 'red'),
    blue = await image(240, 'blue')
  const initial = next()
  frames.push(red)
  frames.reset()
  frames.motion()
  frames.push(blue)
  const compressed = await initial
  const header = decodeHeader(Uint8Array.from(compressed).buffer)
  assert.equal(header.w, 240)
  assert.ok((await sharp(compressed.subarray(16)).metadata()).width < 240)
  const restored = next()
  frames.ack(header.id)
  const full = await restored
  assert.equal((await sharp(full.subarray(16)).metadata()).width, 240)
  assert.equal(full.readUInt32BE(), header.id + 1)
})
test('malformed image failure stays in its own worker and closes only that stream', async (t) => {
  const bad = pipeline(t),
    other = pipeline(t)
  const closed = once(bad.socket, 'close', { signal: AbortSignal.timeout(4000) })
  bad.frames.push(Buffer.from('invalid image'))
  assert.equal((await closed)[0], 1011)
  assert.equal(bad.metrics.snapshot([]).errors.encoding, 1)
  const sent = other.next()
  other.frames.push(await image(100, 'green'))
  assert.equal((await sent).readUInt16BE(4), 100)
  assert.equal(other.metrics.snapshot([]).errors.encoding, 0)
})

test('duplicate Chrome captures cannot indefinitely postpone a clear frame', async () => {
  let time = 0
  const encode = require('../src/browser/encoder.cts').createEncoder(() => time)
  const job = {
    src: await image(160, 'blue'),
    epoch: 1,
    serial: 1,
    motion: true,
    restore: false,
    profile: require('../src/browser/quality.cts').adaptiveQuality().current(),
  }
  assert.equal((await encode(job)).dirty, true)
  time = 200
  assert.equal((await encode(job)).packet, null)
  time = 460
  const result = await encode(job)
  assert.equal(result.dirty, false)
  assert.equal((await sharp(result.packet.subarray(16)).metadata()).width, 160)
})
test('a negotiated stream limits outstanding frames and enforces ACK order', async (t) => {
  const { frames, next, socket } = pipeline(t, true)
  const received = []
  socket.on('packet', (p) => received.push(p.readUInt32BE()))
  for (const color of ['red', 'green', 'blue']) {
    const sent = next()
    frames.push(await image(100, color))
    await sent
  }
  assert.deepEqual(received, [1, 2, 3])
  frames.push(await image(100, 'purple'))
  frames.ack(2)
  await new Promise((resolve) => setTimeout(resolve, 125))
  assert.equal(received.length, 3)
  const fourth = next()
  frames.ack(1)
  frames.ack(2)
  frames.ack(3)
  assert.equal((await fourth).readUInt32BE(), 4)
  frames.setQuality('clear')
  assert.equal(frames.quality().scale, 1)
  frames.setQuality('smooth')
  assert.ok(frames.quality().scale < 0.88)
  frames.setQuality('save')
  assert.equal(frames.quality().fps, 5)
  frames.setQuality('invalid')
  assert.equal(frames.quality().mode, 'save')
})
test('distant changes share one ACK, with validated bounds and a legacy fallback', async () => {
  const { unpackFrame } = require('../public/frame-codec.mjs')
  const { createEncoder } = require('../src/browser/encoder.cts')
  const width = 800,
    height = 512,
    raw = { width, height, channels: 3 }
  const pixels = Buffer.alloc(width * height * 3)
  const profile = require('../src/browser/quality.cts').adaptiveQuality().current()
  const before = await sharp(pixels, { raw }).png().toBuffer()
  pixels[0] = 255
  pixels[pixels.length - 1] = 255
  const after = await sharp(pixels, { raw }).png().toBuffer()
  for (const modern of [true, false]) {
    const encode = createEncoder()
    await encode({ src: before, epoch: 1, serial: 1, profile, modern })
    const { packet } = await encode({ src: after, epoch: 1, serial: 2, profile, modern })
    const patches = unpackFrame(packet.buffer)
    assert.equal(patches.length, modern ? 2 : 1)
    const rects = patches.map(decodeHeader)
    assert.equal(rects[0].x, 0)
    assert.equal(rects.at(-1).x + rects.at(-1).width, width)
    assert.ok(rects.every((r) => r.id === 2))
    if (modern) {
      assert.ok(rects.every((r) => r.width <= 128 && r.height <= 64))
      assert.throws(() => unpackFrame(packet.buffer.slice(0, -1)), RangeError)
      packet[15] = 99
      assert.throws(() => unpackFrame(packet.buffer), RangeError)
    }
  }
})
