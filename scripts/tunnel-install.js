const { run } = require('./common')
const { paths, directory } = require('../src/config.cts')
const { install } = require('../src/remote/clients.cts')
run(async () => {
  const target = paths()
  directory(target)
  const mode = process.argv[2]
  if (!['cloudflare', 'frp'].includes(mode))
    throw Error('用法：npm run tunnel:install -- cloudflare 或 frp')
  console.log('已安装', await install(target.dir, mode))
})
