// Some npm tarballs strip the macOS PTY helper's executable bit.
const fs = require('node:fs')
const path = require('node:path')
if (process.platform === 'darwin') {
  const base = path.dirname(require.resolve('node-pty/package.json'))
  const helper = path.join(base, 'prebuilds', 'darwin-' + process.arch, 'spawn-helper')
  if (fs.existsSync(helper) && fs.lstatSync(helper).isFile()) fs.chmodSync(helper, 0o755)
}
