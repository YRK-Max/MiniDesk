const fs = require('node:fs')
const net = require('node:net')
const { validPassword } = require('../src/security/password')
function run(fn) {
  process.umask(0o077)
  Promise.resolve()
    .then(() => {
      if (process.getuid?.() === 0) throw Error('请用普通用户运行，不要使用 sudo')
      return fn()
    })
    .catch((err) => {
      console.error(err.name === 'ExitPromptError' ? '已取消' : err.message)
      process.exitCode = 1
    })
}
async function newPassword(stdin) {
  if (stdin) {
    if (process.stdin.isTTY) throw Error('请通过管道提供密码，或移除 --password-stdin')
    const value = fs.readFileSync(0, 'utf8').replace(/\r?\n$/, '')
    if (!validPassword(value) || /[\n\r]/.test(value))
      throw Error('需要单行密码，长度 15–128，首尾不能含空格')
    return value
  }
  const { password } = require('@inquirer/prompts')
  const first = await password({
    message: '密码（15–128 字符）',
    mask: '*',
    validate: (v) => validPassword(v) || '长度 15–128，首尾不能含空格',
  })
  await password({
    message: '再次输入密码',
    mask: '*',
    validate: (v) => v === first || '两次密码不一致',
  })
  return first
}
function checkPort(port) {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', (e) =>
      reject(Error('127.0.0.1:' + port + ' 不可用（' + e.code + '），请更换端口或检查已有服务'))
    )
    s.listen(port, '127.0.0.1', () => s.close(resolve))
  })
}
module.exports = { newPassword, run, checkPort }
