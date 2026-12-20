# 排障

| 症状 | 检查 |
| --- | --- |
| 找不到账号或配置 | 确认当前用户和 MINIDESK_HOME。首次安装运行 npm run setup。若已有文件，请先查明缺少哪一项，避免覆盖数据库 |
| 端口占用 | 检查 npm run status 或前台进程。doctor 在服务运行时也会报告占用。首次安装可用 npm run setup -- --port 9750 |
| 无法创建终端 | 按[平台指南](platforms.md)检查 PowerShell 或 tmux，执行 npm ci 和 npm run doctor。若禁用了安装脚本，在 macOS 上执行 node scripts/prepare-pty.js 修正已安装辅助程序的权限 |
| 后台找不到程序 | 在配置中指定绝对路径。按平台检查服务日志或任务计划程序 |
| 403 或连接断开 | 检查端口、Host、Origin、/desk/ 前缀和代理的 WebSocket 升级。登录前 check 请求返回 403 属于预期 |
| 浏览器按钮不存在 | 确认已安装 Chrome 或 Chromium。在本机模式的「设置 → 工作台」启用独立浏览器。远程模式请在主机配置中启用 browser.enabled 后重启。Windows 和 macOS 还需登录桌面 |
| 文件被拒绝 | 检查 files.roots 与系统目录权限。优先选择单独的分享目录 |

前台进程用 Ctrl+C 停止。后台管理命令只操作对应数据目录的任务。重启会退出登录并关闭专用 Chrome。原生 Windows 终端随连接结束。
