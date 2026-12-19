// Local artifacts only. Export the tagged commit, never the working directory.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { version } = require('../package.json')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const tag = 'v' + version
const base = 'MiniDesk-OSS-' + tag
const out = path.resolve(process.argv[2] || 'dist')
function pack() {
  if (git('status', '--porcelain')) throw Error('请先提交所有改动')
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'refs/tags/' + tag + '^{commit}'))
    throw Error('当前提交必须对应 ' + tag)
  if (git('branch', '--show-current') !== 'main') throw Error('请从 main 分支打包')
  fs.mkdirSync(out, { recursive: true })
  const names = [base + '.zip', base + '.bundle', base + '.sha256']
  for (const file of names) if (fs.existsSync(path.join(out, file))) throw Error('已存在 ' + file)
  const temp = fs.mkdtempSync(path.join(out, '.release-'))
  try {
    const [zip, bundle, checks] = names.map((n) => path.join(temp, n))
    git('archive', '--format=zip', '--prefix=' + base + '/', '-o', zip, tag)
    git('bundle', 'create', bundle, 'refs/heads/main', 'refs/tags/' + tag, 'HEAD')
    git('bundle', 'verify', bundle)
    const sums = [zip, bundle].map(
      (file) =>
        createHash('sha256').update(fs.readFileSync(file)).digest('hex') +
        '  ' +
        path.basename(file)
    )
    fs.writeFileSync(checks, sums.join('\n') + '\n')
    for (const file of names) fs.renameSync(path.join(temp, file), path.join(out, file))
    console.log('已生成 ' + out + '\n' + sums.join('\n'))
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}
try {
  pack()
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
