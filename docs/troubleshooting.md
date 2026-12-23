# 排障

| 症状 | 检查 |
| --- | --- |
| 找不到账号或配置 | 确认当前用户和 MINIDESK_HOME。首次安装运行 npm run setup。若已有文件，请先查明缺少哪一项，避免覆盖数据库 |
| 出现 `ExperimentalWarning: stripTypeScriptTypes` | Node 24 会在启动时提示前端类型擦除接口仍处于实验阶段。若随后显示 MiniDesk 地址且页面可打开，无需处理。若启动失败，请继续检查后续报错 |
| 端口占用 | 检查 npm run status 或前台进程。doctor 在服务运行时也会报告占用。首次安装可用 npm run setup -- --port 9750 |
| 无法创建终端 | 按[平台指南](platforms.md)检查 PowerShell 或 tmux，执行 npm ci 和 npm run doctor。若禁用了安装脚本，在 macOS 上执行 node scripts/prepare-pty.js 修正已安装辅助程序的权限 |
| 后台找不到程序 | 在配置中指定绝对路径。按平台检查服务日志或任务计划程序 |
| 403 或连接断开 | 检查端口、Host、Origin、/desk/ 前缀和代理的 WebSocket 升级。登录前 check 请求返回 403 属于预期 |
| 浏览器按钮不存在 | 确认已安装 Chrome 或 Chromium。在本机模式的「设置 → 工作台」启用独立浏览器。远程模式请在主机配置中启用 browser.enabled 后重启。Windows 和 macOS 还需登录桌面 |
| 文件被拒绝 | 检查 files.roots 与系统目录权限。优先选择单独的分享目录 |

前台进程用 Ctrl+C 停止。后台管理命令只操作对应数据目录的任务。重启会退出登录并关闭专用 Chrome。原生 Windows 终端随连接结束。

## 查看运行事件

macOS 默认后台日志位于 `~/.minidesk/logs/service.log`。使用自定义数据目录时，在该目录的 `logs` 下查找。前台运行可以直接查看终端。服务事件为单行 JSON，启动提示及 Node 警告仍是普通文本。

| 事件 | 如何判断 |
| --- | --- |
| `remote.source` | `verified` 表示代理来源地址是否通过验证，`header` 显示选用的请求头名称 |
| `remote.check` | 逐项查看 `https`、`ws` 和 `source`。若 `source` 为空，先排查 HTTPS 和 WebSocket，再去设置页查看来源检测提示 |
| `remote.retry` | 隧道进程意外退出，`delayMs` 表示下次重试前的等待毫秒数 |
| `files.ready` | 启动时只检查目录元数据，读取权限在打开目录时检查 |
| `files.scan_timeout` | 检查磁盘连接和主机授权弹窗。macOS 可在「系统设置 → 隐私与安全性 → 文件与文件夹」检查当前 Node 的目录授权，升级 Node 后可能需要重新授权 |
| `browser.ack_timeout` | 画面确认超时，打开顶部主机名查看连接质量，检查网络和客户端解码负载 |
| `channel.start_failed` | 连接处理程序启动失败，请查看 `code` 并核对本机依赖和权限 |
