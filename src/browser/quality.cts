// ACK time includes transport, client decoding and painting. Keep a margin
// between adjacent bands to avoid switching quality on every small fluctuation.
const levels = [
  { fps: 30, scale: 0.88, quality: 63 },
  { fps: 20, scale: 0.72, quality: 52 },
  { fps: 10, scale: 0.55, quality: 42 },
  { fps: 5, scale: 0.4, quality: 34 },
]
export type Quality = (typeof levels)[number]
function adaptiveQuality() {
  let average: number | undefined,
    level = 1
  const slower = [40, 90, 180, Infinity],
    faster = [0, 25, 65, 135]
  return {
    current: () => levels[level],
    observe(ms: number) {
      // Bound isolated stalls, react promptly to congestion, recover gradually.
      const duration = Math.min(500, ms)
      const weight = average === undefined || duration > average ? 0.45 : 0.2
      average = average === undefined ? duration : average + (duration - average) * weight
      if (average > slower[level]) level++
      else if (average < faster[level]) level--
    },
  }
}
export type API = { adaptiveQuality: typeof adaptiveQuality }
module.exports = { adaptiveQuality }
