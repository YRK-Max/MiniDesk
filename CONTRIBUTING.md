# 本地开发

使用 Node.js 24.24 或更高版本安装依赖。Windows 测试需要 PowerShell 和 Chrome，Linux 需要 Chrome 或 Chromium、tmux、lsof 和 unzip。macOS 测试需要 Google Chrome、tmux、unzip 和 plutil。测试使用临时账号、临时浏览器目录和隔离的 tmux 服务，无需初始化日常账号。保留本机 29576 至 29584 端口空闲。

```sh
npm ci
npm run format:check
npm run typecheck
npm test
npm run test:deploy
npm run test:browser
npm run test:relay
```

### 类型与运行状态

Node 24 直接执行采用可擦除类型语法的 CommonJS TypeScript 文件（`.cts`）。`src/` 下的服务端模块使用 TypeScript，浏览器共用的密码规则保留为 `password-policy.mjs`。根目录的 `server.js` 负责读取启动参数并加载 `src/main.cts`。CI 执行 `npm run typecheck`，覆盖 `src/**/*.cts`、`public/*.ts` 和 `public/*.mjs`。运行服务无需单独编译。

- 服务端模块使用 `.cts`，在 `require` 中写明扩展名。用 `import type` 引入类型。跨模块调用时可导出 `type API = typeof api`，并为调用方的 `require` 标注该类型。浏览器代码使用 `.ts`，运行时导入保留 `.js` 后缀。前后端共享的类型用 `import type` 引入。
- `src/assets.cts` 在进程启动时通过 Node 的 `stripTypeScriptTypes` 去除浏览器模块中的类型，按 `/desk/模块名.js` 在内存中提供脚本。修改前端 TypeScript 后重启服务。不要在前端模块中放置机密信息，脚本内容和注释均可公开读取。初始化向导单独限制可加载的模块。
- `src/browser/messages.cts` 定义 Chrome 发往工作台的消息。设置页共用 `Preferences`、`RemoteStatus` 与 `RemoteSummary`。远程访问的只读摘要仅含入口信息与检测状态。新增接口字段时同时核对会话权限和运行时输入校验。
- `src/log.cts` 输出单行 JSON 运行事件。添加事件时只选择必要的固定字段，禁止传入原始异常消息、请求、文件名、凭据或终端输出。`tests/frontend.test.cjs` 验证模块语法、导入路径和日志字段。
- `src/config.cts` 和 `src/remote/config.cts` 从 Zod 校验规则推导本机与远程配置类型。设置更新先通过校验，再写入磁盘。变更配置结构时请同步检查旧配置加载和设置页保存。
- `src/files/access.cts` 统一检查授权目录、路径片段和文件身份。列表、单文件与 ZIP 下载复用该检查。下载任务仅属于创建它的会话。
- `src/remote/index.cts` 管理入口切换，`tunnel.cts` 负责进程生命周期，`edge.cts` 处理 HTTPS 和 WebSocket 探测。运行 `npm run test:relay` 需要本机 OpenSSL，测试只连接本机回环地址。
- `src/channel.cts` 统一读取终端与 Chrome 的消息，只校验外层对象与消息类型。各处理函数仍需校验载荷字段。新增消息时同步检查无效输入、断线及重连路径。
- `src/auth.cts` 管理会话、敏感操作及撤销。账号、来源验证、审计、限流和脱敏逻辑位于 `src/security/`。修改认证流程后运行安全、服务与远程入口测试。
- `src/connection.cts` 只读取当前登录会话的活动连接，按预览连接保留最近 5 次采样。重连会重新采样。`public/diagnostics.ts` 与服务端共享 `ConnectionReport` 类型。

- `src/metrics.cts` 定义运行状态响应类型并收集进程与画面统计。服务复用每秒一次的定时器，每个实例只保留最近 5 分钟内至多 300 个采样区间。指标卡按最近 5 次采样的实际间隔加权。趋势图每次返回至多 60 个点，分别按 1 次或 5 次采样汇总。内存取区间末值，确认耗时按实际收到的回执取平均值。CPU 以单核为 100%，多线程处理时可能超过 100%。内存为进程 RSS。两者均不含 Chrome 和终端子进程。
- `POST /desk/runtime` 和 `POST /desk/runtime/5m` 经过现有登录与 Origin 校验。只读取运行中的配置摘要和内存计数，不刷新用户活动时间。不要向此接口加入路径、命令、凭据、页面内容或个人地址。页面请求耗时包含服务处理时间。
- `public/frame-codec.mjs` 在 Node 和浏览器之间共享画面头定义。前 16 字节采用大端序，包含 uint32 序号和 6 个 uint16 字段，依次为画布宽高、区域左上角坐标、区域宽高。随后是 WebP 数据。帧率和带宽统计发出的画面及画面头，排除 WebSocket 和 TLS 开销。画面确认从发送计到客户端绘制后的回执。静态页面没有新帧时回执耗时为空。
- 编码失败、回执超时、通道启动失败为进程内累计计数。重启清零。合并帧只计发送队列中被新画面覆盖的帧，与网络丢包无关。

### 远程画面传输

- `src/browser/frames.cts` 管理发送时机、客户端确认和超时。每个预览连接首次收到画面时才创建 Worker。同一时刻最多执行一个编码任务。新版客户端通过 protocol 2 协商顺序绘制和多区域更新，按网络条件最多保留 1 至 3 个有序回执，旧客户端仅允许 1 个。队列只保留最新待处理画面。断开时销毁线程。
- 画面头的画布宽度为零时表示多区域包。8 字节前缀依次包含帧序号、零宽度和区域数量，随后每个区域为 4 字节大端长度加普通画面包。单帧最多 4 个区域，共享同一画布尺寸和序号。收到全部区域并绘制后仅确认一次。
- `src/browser/encode-worker.cts` 调用 `encoder.cts` 解码、计算变化区域并编码 WebP。完整像素缓冲区留在线程内，只传输压缩数据。标签页切换或尺寸变化时重建参考帧，主线程丢弃过期结果。持续收到重复画面时也会恢复全分辨率。
- `src/browser/quality.cts` 对画面确认耗时做指数平滑。降档与升档使用不同阈值，减少网络波动时的反复切换。四档发送上限为 30、20、10、5 fps。实际帧率还取决于页面变化、编码时间和回执速度。快速变化且差分面积超过画布 28% 时才降低分辨率。最后一次缩放后约 450 毫秒触发清晰画面恢复，仍需等待在途帧确认。
- 测试使用 `node --test tests/metrics.test.cjs`，覆盖动态调节、时序聚合、标签页切换、清晰度恢复和独立线程失败。

### 集成测试

部署测试使用临时数据目录、随机端口和临时账号，经 HTTP 登录并用 WebSocket 连接两次终端，验证 tmux 变量保留或 PowerShell 重新连接。需要验证后台运行时执行 `npm run test:deploy -- --agent`。这会创建、重启、停止和卸载独立的临时用户任务，请在有权管理自启任务的测试机运行。

浏览器测试只访问本地样例页面。可选的 npm run test:google 会另外向 Google 搜索一次 hello，默认不运行。修改配置结构后运行 npm run schema 和 npm run format，检查配置示例和说明。提交前检查 git diff --cached，不提交日志、私有配置、账号数据库、浏览器目录或未获授权的资源。
