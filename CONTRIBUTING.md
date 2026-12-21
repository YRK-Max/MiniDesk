# 本地开发

使用 Node.js 24.24 或更高版本安装依赖。Windows 测试需要 PowerShell 和 Chrome，Linux 需要 Chrome 或 Chromium、tmux、lsof 和 unzip。macOS 测试需要 Google Chrome、tmux、unzip 和 plutil。测试使用临时账号、临时浏览器目录和隔离的 tmux 服务，无需初始化日常账号。保留本机 29576 至 29584 端口空闲。

```sh
npm ci
npm run format:check
npm run typecheck
npm test
npm run test:deploy
npm run test:browser
```

### 类型与运行状态

Node 24 直接执行采用可擦除类型语法的 CommonJS TypeScript 文件（`.cts`）。现有 JavaScript 按模块逐步接入类型检查。CI 执行 `npm run typecheck`，覆盖 `src/**/*.cts`、画面协议、Canvas 绘制和运行状态页。新增模块请同步维护 `tsconfig.json`。运行服务无需单独编译。

- `src/metrics.cts` 定义运行状态响应类型并收集进程与画面统计。服务复用每秒一次的定时器，每个实例只保留最近 5 个采样区间，按实际间隔加权。CPU 以单核为 100%，多线程处理时可能超过 100%。内存为进程 RSS。两者均不含 Chrome 和终端子进程。
- `POST /desk/runtime` 经过现有登录与 Origin 校验。只读取运行中的配置摘要和内存计数，不刷新用户活动时间。不要向此接口加入路径、命令、凭据、页面内容或个人地址。页面请求耗时包含服务处理时间。
- `public/frame-codec.mjs` 在 Node 和浏览器之间共享画面头定义。前 16 字节采用大端序，包含 uint32 序号和 6 个 uint16 字段，依次为画布宽高、区域左上角坐标、区域宽高。随后是 WebP 数据。帧率和带宽统计发出的画面及画面头，排除 WebSocket 和 TLS 开销。画面确认从发送计到客户端绘制后的回执。静态页面没有新帧时回执耗时为空。
- 编码失败、回执超时、通道启动失败为进程内累计计数。重启清零。合并帧只计发送队列中被新画面覆盖的帧，与网络丢包无关。

### 集成测试

部署测试使用临时数据目录、随机端口和临时账号，经 HTTP 登录并用 WebSocket 连接两次终端，验证 tmux 变量保留或 PowerShell 重新连接。需要验证后台运行时执行 `npm run test:deploy -- --agent`。这会创建、重启、停止和卸载独立的临时用户任务，请在有权管理自启任务的测试机运行。

浏览器测试只访问本地样例页面。可选的 npm run test:google 会另外向 Google 搜索一次 hello，默认不运行。修改配置结构后运行 npm run schema 和 npm run format，检查配置示例和说明。提交前检查 git diff --cached，不提交日志、私有配置、账号数据库、浏览器目录或未获授权的资源。
