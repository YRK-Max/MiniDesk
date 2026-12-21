// Optional client-provided font. Keep the font outside the source tree.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { paths, load } = require('../src/config.cts')
const { run } = require('./common')
run(() => {
  const target = paths()
  load(target)
  const file = path.join(target.dir, 'MiSans-Regular.woff2')
  if (process.argv[2] === '--remove') {
    if (fs.existsSync(file)) fs.unlinkSync(file)
  } else {
    if (!process.argv[2])
      throw Error(
        '请从 https://hyperos.mi.com/font/download 获取 MiSans 并阅读许可，再提供 MiSans-Regular.woff2 路径'
      )
    const data = fs.readFileSync(process.argv[2])
    if (
      data.toString('ascii', 0, 4) !== 'wOF2' ||
      crypto.createHash('sha256').update(data).digest('hex') !==
        'd704c1a932c0bd7e8a071d276cd81c0ed0c9fecfa26ac234f4bed0559fe1cb2d'
    )
      throw Error('需要支持的官方原版 MiSans-Regular.woff2')
    fs.writeFileSync(file, data, { flag: 'wx', mode: 0o600 })
  }
  console.log('重启服务生效')
})
