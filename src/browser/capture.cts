import type { Page, BrowserContext, CDPSession } from 'playwright-core'
import type { FrameStream } from './frames.cts'
// One capture session per selected tab. Ignore frames from previous selections.
function createCapture({
  frames,
  alive,
  warn,
}: {
  frames: Pick<FrameStream, 'push' | 'reset'>
  alive: () => boolean
  warn: (message: string) => void
}) {
  let cdp: CDPSession | null = null,
    generation = 0
  function detach() {
    const old = cdp
    cdp = null
    if (old) return old.detach().catch(() => {})
  }

  async function start(
    p: Page,
    target: { width: number; height: number },
    context: BrowserContext
  ) {
    const id = ++generation
    frames.reset()
    const detached = detach()
    const valid = () => alive() && id === generation && !p.isClosed()
    try {
      await detached
      if (!valid()) return
      await p.bringToFront()
      if (!valid()) return
      await p.setViewportSize(target)
      if (!valid()) return
      const session = await context.newCDPSession(p)
      if (!valid()) return session.detach().catch(() => {})
      cdp = session
      // Chrome can restore the desktop window metrics when a background tab is activated.
      // Apply the viewport on the same CDP session that captures frames, even on reselect.
      const applyMetrics = () =>
        session.send('Emulation.setDeviceMetricsOverride', {
          ...target,
          deviceScaleFactor: 1,
          mobile: false,
        })
      await applyMetrics()
      if (!valid()) return
      let received = false,
        recovering = false
      async function recover() {
        if (received || !valid() || recovering) return
        recovering = true
        try {
          await applyMetrics()
          if (received || !valid()) return
          const buf = await p.screenshot({ type: 'jpeg', quality: 87, scale: 'css', timeout: 3000 })
          if (valid() && !received) frames.push(buf)
        } catch {
        } finally {
          recovering = false
        }
      }
      session.on('Page.screencastFrame', (f) => {
        session.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
        if (!valid()) return
        const { deviceWidth, deviceHeight } = f.metadata
        if (
          Math.abs(deviceWidth - target.width) > 1 ||
          Math.abs(deviceHeight - target.height) > 1
        ) {
          received = false
          if (!recovering) recover()
          return
        }
        received = true
        frames.push(Buffer.from(f.data, 'base64'))
      })
      await session.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 87,
        everyNthFrame: 1,
        maxWidth: target.width,
        maxHeight: target.height,
      })
      setTimeout(recover, 180)
    } catch {
      if (valid()) warn('标签页画面连接失败，请重新打开 Chrome')
    }
  }

  return {
    start,
    close() {
      generation++
      return detach()
    },
    wheel(data: { type: 'mouseWheel'; x: number; y: number; deltaX: number; deltaY: number }) {
      return cdp?.send('Input.dispatchMouseEvent', data)
    },
  }
}
const api = { createCapture }
export type API = typeof api
module.exports = api
