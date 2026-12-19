# 本地开发

使用 Node.js 24.24 或更高版本安装依赖。Windows 测试需要 PowerShell 和 Chrome，Linux 需要 Chrome 或 Chromium、tmux、lsof 和 unzip。macOS 测试需要 Google Chrome、tmux、unzip 和 plutil。测试使用临时账号、临时浏览器目录和隔离的 tmux 服务，无需初始化日常账号。保留本机 29576 至 29584 端口空闲。

```sh
npm ci
npm run format:check
npm test
npm run test:deploy
npm run test:browser
```

部署测试使用临时数据目录、随机端口和临时账号，经 HTTP 登录并用 WebSocket 连接两次终端，验证 tmux 变量保留或 PowerShell 重新连接。需要验证后台运行时执行 `npm run test:deploy -- --agent`。这会创建、重启、停止和卸载独立的临时用户任务，请在有权管理自启任务的测试机运行。

浏览器测试只访问本地样例页面。可选的 npm run test:google 会另外向 Google 搜索一次 hello，默认不运行。修改配置结构后运行 npm run schema 和 npm run format，检查配置示例和说明。提交前检查 git diff --cached，不提交日志、私有配置、账号数据库、浏览器目录或未获授权的资源。
