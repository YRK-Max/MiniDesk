# 配置与数据

初始化向导把 [默认值](../config/default.json) 写入 `~/.minidesk/config.json`。参考[带快捷服务的示例](../config/example.json)和 [JSON Schema](../config/schema.json)。用户配置是完整文件，不能有多余字段。手动修改文件后需重启。账号存放在数据库，配置中没有密码字段。

| 字段 | 规则 |
| --- | --- |
| deviceName | 登录后显示的名称，最多 64 个字符 |
| server.port | 本机监听端口，1024 至 65535，默认 8750 |
| server.origin | 本机模式为 null。远程模式使用公开 HTTPS 源，如 `https://desk.example.org`，不带斜线或路径 |
| terminal.enabled / browser.enabled | 至少启用一项。默认只启用终端 |
| terminal.executable / browser.executable | null 自动查找，或填写可执行文件的绝对路径。Windows 终端可指定 pwsh.exe。macOS Chrome 需要指定应用包内部的二进制文件 |
| terminal.socket | 可选的 tmux 服务名。默认按数据目录隔离。仅在迁移时指定已有服务名，例如 default。试用模式始终隔离，Windows 忽略。 |
| terminal.session / terminal.fontSize | tmux 会话名称（Windows 忽略）和字号，10 至 32 px |
| services | 快捷服务列表。name 为显示名，port 为唯一端口，host 为目标主机名或 IPv4 地址，quick 控制是否显示按钮 |
| files.enabled / files.roots | 默认关闭。每项包含 name 和 path，path 使用真实绝对目录，不能填写 ~ 或软链接。只开放专用分享文件夹 |
| security.idleMinutes / sessionHours / maxSessions | 默认空闲 15 分钟、最长 8 小时、同时 2 个会话，第三次登录会使最久未活动的会话下线 |

配置示例片段：

```json
{
  "files": {
    "enabled": true,
    "roots": [{"name": "共享", "path": "/Users/example/SharedFiles"}]
  }
}
```

本机可授权系统根目录 `/` 或 Windows 盘符根目录（如 `C:\`）。这会扩大远程可下载范围，可能包括用户目录和挂载卷中的个人文件。默认不会添加。源码、运行数据目录及 Unix 的 /dev、/proc、/sys 不通过系统根目录开放。

文件模块会略过隐藏项、链接和部分敏感文件，具体见 [access.js](../src/files/access.js)。文件名过滤无法识别正文中的密码。单次选择上限 500 项，目录检查和打包扫描上限 10000 项。下载不延长会话。

可用环境变量 `MINIDESK_HOME` 指定源代码目录之外的专用绝对路径。所有命令都应使用同一变量。Windows 使用 NTFS 访问控制。macOS 和 Linux 目录权限为 700，账号数据库和配置为 600。Chrome 会话位于 chrome/，macOS 后台日志在 logs/。不同目录使用独立的后台任务标识。维护数据前先停止 MiniDesk 并保护好私有数据副本。

## 网页保存与生效范围

打开「设置 → 工作台」，修改后输入当前密码确认。保存时会检查版本。如果另一台设备刚刚保存过，请重新打开设置再编辑。如果主机上的配置文件已手动修改，先重启服务载入文件，避免网页覆盖主机改动。

- 设备名和字号在当前页面即时更新。其他可见页面会在下一次状态检查时同步，通常不超过 15 秒。状态检查不会延长登录。
- 「快捷服务」最多 64 项。名称最多 64 个字符，主机填主机名或 IPv4 地址，端口须唯一，且不得与 MiniDesk 监听端口重复。用箭头调整顺序，取消「首页」仍可通过数字端口访问。已打开的网页不会跳转，后续导航使用新映射。
- 关闭浏览器会结束专用 Chrome 进程。请先保存网页内容。关闭终端会断开终端连接，切换终端模式会重新载入页面。tmux 会话保留，原生 PowerShell 会话结束。
- 关闭只读下载会中止传输并清除文件授权。重新开启后需再次验证密码。网页只能使用已在主机授权的目录。
- 缩短空闲时间和登录有效期会立即检查现有登录。增加登录有效期不会延长已签发的会话。减少设备上限时优先保留仍有效的编辑会话，其他设备按最早活动时间依次下线。
- 远程模式下，已关闭的模块需在主机端重新启用。远程登录可查看连接状态和移除下载目录。通过本机「设置 → 工作台 → 下载目录」可新增及修改目录。端口、公开访问源、可执行文件在主机配置中维护。
