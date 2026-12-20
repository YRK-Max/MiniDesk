# MiniDesk

[English](README_EN.md) · [配置](docs/configuration.md) · [远程部署](docs/deployment.md) · [排障](docs/troubleshooting.md) · [安全](SECURITY.md)

用浏览器连接自己的电脑。在一个工作台里继续终端会话、打开主机上的本地网页，或下载指定目录中的文件。每个实例有独立账号和浏览器数据。

| 创建账号 | 工作台设置 | 运行状态 |
| --- | --- | --- |
| ![初始化](docs/images/setup.png) | ![工作台功能与登录限制](docs/images/settings.png) | ![运行状态](docs/images/status.png) |

**每位使用者在自己的电脑上部署一份。** 请分享源码，不要共享账号、私人配置或运行数据。终端拥有启动服务的系统账号权限。建议使用单独的普通用户。

## 选择部署系统

| 服务端 | 终端 | 登录自启 | 验证状态 |
| --- | --- | --- | --- |
| macOS | tmux | LaunchAgent | 本机测试通过 |
| Windows 11 | PowerShell / ConPTY | 任务计划程序 | 预览 |
| Linux | tmux | systemd 用户服务 | Debian 13 ARM64 虚拟机测试通过 |

先按[各平台安装指南](docs/platforms.md)准备 Node.js 24.24+、npm 和系统依赖。Windows 原生终端断开后会结束当前会话，需要 tmux 时可使用 WSL2。Linux 无桌面环境自动使用无头 Chrome。下载源码包后解压进入项目目录，或克隆仓库后进入目录。

## 一条命令启动

```sh
npm run launch
```

Windows 可运行 `npm.cmd run launch`。首次启动或锁文件、平台、Node 模块版本变化后，脚本会用 npm ci 安装项目依赖。系统软件请按平台指南准备。已初始化的实例会直接启动。

首次部署请在部署主机浏览器打开终端打印的一次性链接，在 10 分钟内完成账号、端口和功能选择。链接含临时凭据，请勿分享或截图。创建完成后点击「打开 MiniDesk」登录。关闭前台进程可按 Ctrl+C。要设置登录自启，先停止前台服务，再运行 `npm run autostart`。

## 纯命令行安装

无桌面服务器可选择命令行向导。

```sh
npm ci
npm run setup
```

按提示输入设备名称、账号、端口和至少 15 个字符的密码。首次使用建议保留浏览器和文件下载为关闭，选择不自动启动，然后运行：

```sh
npm run doctor
npm start
```

在**部署主机**访问 [http://127.0.0.1:8750/desk/](http://127.0.0.1:8750/desk/)。若更换端口，请使用终端打印的地址。必须保留末尾的斜线。默认只监听本机。跨设备访问请阅读[远程部署](docs/deployment.md)。无需注册云端账号。

如果初始化时已选择自动启动，请直接运行 `npm run status`。再次启动会占用同一端口。

## 日常使用

- 拖选终端文字自动复制，Ctrl+Enter 发送换行。macOS 和 Linux 的 tmux 使用独立服务，Ctrl+B 后按数字切换窗口。
- 启用浏览器后输入端口、主机名或网址。localhost 指部署主机。浏览器有自己的用户目录，同一账号的客户端共用该目录。
- 启用文件功能后，本次登录首次打开时需复验密码。支持普通文件、单段续传、文件夹及多选 ZIP。文件模块和网页的上传下载是独立功能。
- 通过「设置 → 账号安全」修改密码、管理会话、查看事件。忘记密码可在部署主机运行 `npm run reset-password`，已登录设备将下线。

- 「设置 → 工作台」可修改设备名、终端字号、模块开关、快捷服务和登录限制。复验密码后立即生效。新增下载目录或远程模式下新增访问权限需在部署主机配置。
- 「设置 → 运行状态」展示当前运行版本、进程内存、运行时长、端口和各功能状态。

### 添加快捷服务

在「设置 → 工作台」点击「添加服务」，输入名称、主机和端口。例如将「项目预览」设为 `localhost` 和 `8765`，勾选「首页」并保存。打开 MiniDesk 浏览器，点击该按钮或在地址栏输入 `8765` 即可访问部署主机上的应用。快捷服务不会启动目标应用，也不会新增公网监听端口。

[查看快捷服务设置截图](docs/images/services.png) · [生效范围和会话说明](docs/configuration.md)

## 从外网访问

默认只在部署主机上运行。本机登录后打开「系统设置 → 远程访问」，选择 ECS / VPS 的 SSH 反向隧道、Cloudflare Tunnel、FRP 或已有 HTTPS 代理。家中主机主动连接中转服务器，公司电脑只需浏览器访问固定地址。先按[远程访问指南](docs/remote.md)配置域名、证书和中转端，再启用入口。

![远程访问设置](docs/images/remote.png)

## 运维

| 命令 | 作用 |
| --- | --- |
| `npm run setup:web` | 已安装依赖时直接进入网页初始化，仅限新实例 |
| `npm run doctor` | 在启动前检查依赖、配置、账号和端口 |
| `npm start` | 前台启动，Ctrl+C 停止 |
| `npm run autostart` | 为当前用户安装或更新后台任务，立即启动并在登录时自启 |
| `npm run status` | 查看后台任务状态 |
| `npm run stop` | 停止当前后台任务，保留登录自启配置 |
| `npm run restart` | 重载已安装的后台任务 |
| `npm run uninstall` | 移除后台任务，保留账号、配置和用户数据 |

升级前保存 Chrome 中未提交的内容并停止服务。更新源码，重新执行 `npm ci`，再以前台或后台方式启动。代码路径或 Node 路径改变后重新执行 `npm run autostart`。不要在升级时重新初始化账号。

## 开发与许可

源代码采用 [MIT](LICENSE)。字体保留各自的[许可与说明](docs/fonts.md)。阅读[贡献指南](CONTRIBUTING.md)和[本地发布流程](docs/release.md)了解测试与打包。客户端建议使用桌面 Chrome 或 Edge。
