/** @typedef {import('../src/metrics.cts').RuntimeReport['trend']} Points */
const units = { cpu: '%', memory: ' MiB', loop: '%', fps: ' fps', kbps: ' kbps', ackMs: ' ms' }

/** @param {()=>void} refresh */
export function bindTrend(refresh) {
  const plot = document.querySelector('#trendPlot'),
    metric = document.querySelector('#trendMetric')
  const short = document.getElementById('shortTrend'),
    long = document.getElementById('longTrend')
  const label = document.getElementById('trendValue'),
    from = document.getElementById('trendFrom')
  if (
    !(plot instanceof HTMLCanvasElement) ||
    !(metric instanceof HTMLSelectElement) ||
    !short ||
    !long ||
    !label ||
    !from
  )
    throw Error('Missing trend elements')
  const canvas = plot,
    selector = metric,
    caption = label,
    start = from
  /** @type {Points} */
  let points = []
  let wide = false
  /** @type {number|null} */
  let hover = null
  function draw() {
    const ctx = canvas.getContext('2d')
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!ctx || !w || !h) return
    const ratio = devicePixelRatio || 1
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
    ctx.scale(ratio, ratio)
    const key = /** @type {keyof typeof units} */ (selector.value)
    const unit = units[key]
    const span = Math.max(1000, points[0]?.age ?? 0)
    const values = points.map((p) => p[key]).filter((v) => v !== null)
    const peak = Math.max(0, ...values)
    const top = Math.max(1, peak * 1.14)
    start.textContent =
      span < 60000 ? Math.round(span / 1000) + ' 秒前' : (span / 60000).toFixed(1) + ' 分钟前'
    ctx.strokeStyle = '#29393c'
    for (const y of [5, h / 2, h - 5]) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }
    const color = '#91eac0'
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 1.7
    ctx.beginPath()
    let gap = true
    let previousAge = Infinity
    let selected = null
    for (const p of points) {
      const v = p[key]
      if (v === null) {
        gap = true
        continue
      }
      const x = 4 + (w - 8) * (1 - p.age / span),
        y = h - 5 - ((h - 10) * v) / top
      if (gap || previousAge - p.age > (wide ? 8000 : 2000)) {
        ctx.moveTo(x, y)
        ctx.fillRect(x - 1, y - 1, 2, 2)
      } else ctx.lineTo(x, y)
      gap = false
      previousAge = p.age
      if (!selected || hover === null || Math.abs(x - hover) < Math.abs(selected.x - hover))
        selected = { x, y, v, age: p.age }
    }
    ctx.stroke()
    if (selected) {
      ctx.beginPath()
      ctx.arc(selected.x, selected.y, 3, 0, 2 * Math.PI)
      ctx.fill()
      caption.textContent =
        hover === null
          ? '峰值 ' + peak + unit
          : Math.round(selected.age / 1000) + ' 秒前 · ' + selected.v + unit
    } else caption.textContent = points.length ? '暂无有效样本' : '等待采样…'
    canvas.setAttribute(
      'aria-label',
      selector.selectedOptions[0].text + '趋势，' + caption.textContent
    )
  }
  function range(next = false) {
    if (next === wide) return
    wide = next
    short?.setAttribute('aria-pressed', String(!wide))
    long?.setAttribute('aria-pressed', String(wide))
    points = []
    draw()
    refresh()
  }
  short.onclick = () => range(false)
  long.onclick = () => range(true)
  selector.onchange = draw
  canvas.onpointermove = (e) => {
    hover = e.offsetX
    draw()
  }
  canvas.onpointerleave = () => {
    hover = null
    draw()
  }
  new ResizeObserver(draw).observe(canvas)
  return {
    path: () => (wide ? 'runtime/5m' : 'runtime'),
    /** @param {Points} data */
    update(data) {
      points = data
      draw()
    },
  }
}
