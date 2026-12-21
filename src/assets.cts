const fs: typeof import('node:fs') = require('node:fs')
const path: typeof import('node:path') = require('node:path')
const { root }: import('./config.cts').API = require('./config.cts')
// Only browser assets are public. Never serve the project directory.
const files = new Map<string, string>()
const scripts = new Map<string, string>()
const { stripTypeScriptTypes }: typeof import('node:module') = require('node:module')
for (const file of fs.readdirSync(path.join(root, 'public'))) {
  if (/^[\w-]+\.css$/.test(file)) files.set('/desk/' + file, 'public/' + file)
  if (/^[\w-]+\.ts$/.test(file)) {
    const source = fs.readFileSync(path.join(root, 'public', file), 'utf8')
    scripts.set('/desk/' + file.slice(0, -3) + '.js', stripTypeScriptTypes(source))
  }
}
for (const file of fs.readdirSync(path.join(root, 'public', 'fonts'))) {
  if (
    /^(?:jetbrains-(?:400|700)|geist)-[a-z0-9]+-[a-f0-9]{12}\.woff2$/.test(file) ||
    ['JetBrains-OFL.txt', 'Geist-OFL.txt'].includes(file)
  )
    files.set('/desk/fonts/' + file, 'public/fonts/' + file)
}
const noto = 'node_modules/@fontsource-variable/noto-sans-sc'
files.set('/desk/noto/index.css', noto + '/index.css')
files.set('/desk/noto/LICENSE.txt', noto + '/LICENSE')
for (const part of fs.readdirSync(path.join(root, noto, 'files'))) {
  if (/^noto-sans-sc-[a-z0-9-]+-wght-normal\.woff2$/.test(part))
    files.set('/desk/noto/files/' + part, noto + '/files/' + part)
}
files.set('/desk/frame-codec.mjs', 'public/frame-codec.mjs')
files.set('/desk/password-policy.mjs', 'public/password-policy.mjs')
files.set('/desk/', 'public/index.html')
files.set('/desk/xterm.js', 'node_modules/@xterm/xterm/lib/xterm.js')
files.set(
  '/desk/unicode.js',
  'node_modules/@xterm/addon-unicode-graphemes/lib/addon-unicode-graphemes.js'
)
files.set('/desk/fit.js', 'node_modules/@xterm/addon-fit/lib/addon-fit.js')
files.set('/desk/xterm.css', 'node_modules/@xterm/xterm/css/xterm.css')
for (const name of ['logo.png', 'favicon-32x32.png', 'favicon-16x16.png', 'apple-touch-icon.png'])
  files.set('/desk/favicon/' + name, 'public/favicon/' + name)
const contentTypes: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.txt': 'text/plain',
  '': 'text/plain',
}
function serve(url: string, res: import('node:http').ServerResponse) {
  const script = scripts.get(url)
  if (script !== undefined) {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
    res.end(script)
    return true
  }
  const file = files.get(url)
  if (!file) return false
  if (file.endsWith('.png')) {
    res.setHeader('Content-Type', 'image/png')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cache-Control', 'public, max-age=86400')
  } else if (file.endsWith('.woff2')) {
    res.setHeader('Content-Type', 'font/woff2')
    res.setHeader(
      'Cache-Control',
      file.startsWith('public/') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400'
    )
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  } else res.setHeader('Content-Type', contentTypes[path.extname(file)] + '; charset=utf-8')
  fs.createReadStream(path.join(root, file))
    .on('error', () => res.destroy())
    .pipe(res)
  return true
}
const api = { serve }
export type API = typeof api
module.exports = api
