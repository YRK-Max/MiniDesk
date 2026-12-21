const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { execFileSync } = require('node:child_process')
const { fixture, launchClient } = require('./helper.cjs')
const sharp = require('sharp')
const pty = require('node-pty')
const tmux = { executable: require('../src/config.cts').findTool('tmux') }
const { createService } = require('../src/service.cts')
test(
  'tmux split stays straight across punctuation, icons, emoji and display scales',
  { skip: process.platform === 'win32' },
  async (t) => {
    const origin = 'http://127.0.0.1:29583',
      password = 'test-session-passwordA1!'
    const lines = [
      '',
      'ABC',
      '中文'.repeat(10),
      'hello world 123',
      '❯ git status',
      '🔥✅📁🎉🚀🙂',
      '\uf120'.repeat(12),
      'ＡＢＣ中文：，、。',
      '-> => !== === !=',
      'áéó',
      '👨‍💻👨‍💻',
      '⚠️ 😀',
      '🟢测试🔴',
      'i'.repeat(40),
    ]
    const app = createService({
      origin,
      security: await fixture(password),
      browser: { async shutdown() {} },
      terminal(ws) {
        let p
        const id = 'md-pane-test-' + require('node:crypto').randomUUID()
        ws.on('message', (raw) => {
          const { type, cols, rows } = JSON.parse(raw)
          if (type !== 'resize') return
          if (p) return p.resize(cols, rows)
          const print = "printf '%s\\n' " + lines.map((s) => "'" + s + "'").join(' ') + '; sleep 30'
          p = pty.spawn(
            tmux.executable,
            [
              '-L',
              id,
              '-f',
              '/dev/null',
              'new-session',
              '-s',
              'test',
              print,
              ';',
              'split-window',
              '-h',
              'sleep 30',
            ],
            {
              cols,
              rows,
              env: {
                ...process.env,
                TERM: 'xterm-256color',
                LANG: process.platform === 'linux' ? 'C.UTF-8' : 'en_US.UTF-8',
                TMUX: '',
              },
            }
          )
          p.onData((s) => {
            if (ws.readyState === 1) ws.send(s)
          })
        })
        ws.on('close', () => {
          if (p) {
            p.kill()
            try {
              execFileSync(tmux.executable, ['-L', id, 'kill-server'], { stdio: 'ignore' })
            } catch {}
          }
        })
      },
    })
    app.server.listen(29583, '127.0.0.1')
    await once(app.server, 'listening')

    const b = await launchClient()
    t.after(async () => {
      await b.close()
      await app.stop()
    })
    for (const deviceScaleFactor of [1, 1.25, 1.5]) {
      const page = await b.newPage({ viewport: { width: 1250, height: 730 }, deviceScaleFactor })
      page.setDefaultTimeout(6000)
      await page.goto(origin + '/desk/')
      await page.fill('#username', 'tester')
      await page.fill('#key', password)
      await page.click('#login button')
      await page.waitForFunction(
        () =>
          document.querySelector('.xterm-rows')?.textContent.includes('iiiiiiii') &&
          document.querySelectorAll('.paneLine').length >= 14
      )
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      })
      const cells = await page
        .locator('.paneLine')
        .evaluateAll((nodes) => nodes.slice(0, 14).map((e) => e.getBoundingClientRect().toJSON()))
      assert.equal(cells.length, lines.length)
      const rendered = await page.locator('.xterm-rows > div').allTextContents()
      for (let i = 0; i < lines.length; i++) {
        assert.equal(rendered[i].split('│')[0].trimEnd().normalize(), lines[i].normalize())
      }
      for (const cell of cells) assert.ok(Math.abs(cell.x - cells[0].x) < 0.5, JSON.stringify(cell))
      const first = cells[0],
        x = Math.round(first.x + first.width / 2),
        y = Math.ceil(first.y) + 1
      const png = await page.screenshot({
        clip: { x: x - 3, y, width: 6, height: Math.floor(cells.at(-1).bottom - y) - 1 },
      })
      const { data, info } = await sharp(png)
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true })
      for (let row = 0; row < info.height; row++) {
        assert.ok(
          Math.max(...data.subarray(row * info.width, (row + 1) * info.width)) > 70,
          'gap at row ' + row + ' scale ' + deviceScaleFactor
        )
      }
      await page.close()
    }
  }
)
