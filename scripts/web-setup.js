const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { randomBytes } = require('node:crypto')
const { z } = require('zod')
const { paths, root, defaults, validate, tools, findTool } = require('../src/config.cts')
const { body, respond } = require('../src/http.cts')
const { checkFolders } = require('../src/preferences.cts')
const { serve } = require('../src/assets.cts')
const { install } = require('../src/install.cts')
const { checkPort, run } = require('./common')
const { terminalName, windows } = require('../src/platform.cts')
const { validPassword, passwordHint } = require('../src/security/password.cts')
const payload = z.strictObject({
  username: z.string().regex(/^[a-zA-Z0-9_.-]{1,48}$/),
  password: z.string().max(128),
  deviceName: z.string(),
  port: z.number(),
  terminal: z.boolean(),
  browser: z.boolean(),
  folder: z.string(),
})
async function suggestedPort(trial) {
  const first = trial ? 9750 : defaults.server.port
  for (let port = first; port < first + 20; port++) {
    try {
      await checkPort(port)
      return port
    } catch {}
  }
  throw Error('未找到空闲端口，请检查本机服务。')
}
async function wizard(target = paths(), options = {}) {
  const trial = !!options.trial
  const port = await suggestedPort(trial)
  if (fs.existsSync(target.file) || fs.existsSync(target.database))
    throw Error('已有配置或账号，拒绝覆盖，请运行 npm start')
  const token = randomBytes(32).toString('hex')
  const shell = !!findTool(windows ? 'powershell' : 'tmux'),
    chrome = !!findTool('chrome')
  if (!shell && !chrome) throw Error('请先安装 ' + terminalName + ' 或 Chrome')
  const expires = Date.now() + 600000
  let origin,
    busy = false,
    done = false
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (done || Date.now() >= expires || req.headers.host !== origin.slice(7))
      return respond(res, 403)
    if (req.method === 'GET') {
      if (req.url === '/') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        return res.end(fs.readFileSync(path.join(root, 'public', 'setup.html')))
      }
      if (
        /^\/desk\/(setup\.js|shared\.js|password-policy\.mjs|setup\.css|styles\.css|favicon\/|fonts\/geist-)/.test(
          req.url
        ) &&
        serve(req.url, res)
      )
        return
      return respond(res, 404)
    }
    if (
      req.method !== 'POST' ||
      req.headers.origin !== origin ||
      req.headers.authorization !== 'Bearer ' + token
    )
      return respond(res, 403)
    if (req.url === '/info') return respond(res, 200, { shell, chrome, terminalName, port, trial })
    if (req.url === '/port') {
      const value = (await body(req))?.port
      if (!Number.isInteger(value) || value < 1024 || value > 65535)
        return respond(res, 400, { error: '端口范围为 1024–65535。' })
      try {
        await checkPort(value)
        return respond(res, 200, { available: true })
      } catch {
        return respond(res, 200, { available: false })
      }
    }
    if (req.url !== '/create' || busy) return respond(res, 409)
    busy = true
    try {
      const input = payload.safeParse(await body(req))
      if (Date.now() >= expires) return respond(res, 403)
      if (!input.success) return respond(res, 400, { error: '请检查用户名、密码与端口。' })
      const d = input.data,
        c = structuredClone(defaults)
      if (!validPassword(d.password)) return respond(res, 400, { error: passwordHint })
      c.deviceName = d.deviceName.trim()
      c.server.port = d.port
      c.terminal.enabled = d.terminal
      c.browser.enabled = d.browser
      if (d.folder) {
        if (!require('../src/platform.cts').localPath(d.folder))
          throw Error('请输入下载目录的绝对路径')
        const folder = fs.realpathSync(d.folder)
        c.files = {
          enabled: true,
          roots: [{ name: path.basename(folder) || path.parse(folder).root, path: folder }],
        }
      }
      const checked = validate(c, target)
      tools(checked)
      checkFolders(c)
      await checkPort(c.server.port)
      await install(target, c, d.username, d.password)
      done = true
      try {
        await require('../src/main.cts').main(target, { trial })
        respond(res, 201, { url: checked.origin + '/desk/' })
      } catch (e) {
        process.exitCode = 1
        console.error(e.message)
        respond(res, 503, {
          error: '账号已创建。服务未能启动，请在主机运行 npm run doctor 和 npm start。',
        })
      }
      server.close()
    } catch (e) {
      respond(res, 400, { error: e.code ? '请检查目录、权限或已有账号。' : e.message })
    } finally {
      busy = false
      if (!done && Date.now() >= expires) server.close()
    }
  })
  server.requestTimeout = 15000
  server.timeout = 15000
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve)
  )
  origin = 'http://127.0.0.1:' + server.address().port
  console.log('仅在部署主机打开以下一次性链接，10 分钟内有效，请勿分享。\n' + origin + '/#' + token)
  options.onReady?.(origin + '/#' + token)
  const timer = setTimeout(() => {
    server.close()
    if (!busy) server.closeAllConnections()
  }, 600000)
  await new Promise((resolve) => server.once('close', resolve))
  clearTimeout(timer)
  if (!done) throw Error('初始化已超时，请重新运行')
}
if (require.main === module) run(() => wizard())
module.exports = { wizard }
