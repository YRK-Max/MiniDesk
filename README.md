# MiniDesk

[English](README_EN.md) · [快速开始](#快速开始) · [远程访问](#从外网访问) · [配置](docs/configuration.md) · [排障](docs/troubleshooting.md) · [安全](SECURITY.md)

MiniDesk 是一款自托管的个人远程工作台。把它部署在自己的电脑上，用另一台电脑或手机的浏览器继续终端任务、预览本地服务，或下载指定目录中的文件。

![MiniDesk 工作台示例，左侧是 tmux 双窗格，右侧是部署主机上的独立 Chrome](docs/images/workspace.png)

例如，在左侧终端启动开发服务器，在右侧地址栏输入 `5173` 就能预览项目。这里的 `localhost` 指部署主机。你可以把常用端口保存为首页快捷服务。

> [!IMPORTANT]
> 每个实例供一人使用。终端拥有启动服务的系统账号权限，下载目录限制只适用于文件模块。请使用普通系统账号，妥善保管登录凭据。默认仅本机可访问，浏览器和文件下载默认关闭。

## 快速开始

在**准备被远程访问的电脑**上安装 Git、Node.js **24.24.0 或更高版本**及 npm，再按[平台指南](docs/platforms.md)安装系统依赖。要使用远程浏览器，还需在部署主机安装 Chrome 或受支持的 Chromium。

| 部署主机 | 终端 | 登录自启 | 验证情况 |
| --- | --- | --- | --- |
| macOS | tmux，可用 `brew install tmux` 安装 | LaunchAgent | 本机测试通过 |
| Linux | tmux，无桌面环境可运行无头浏览器 | systemd 用户服务 | 早期版本在 Debian 13 ARM64 虚拟机验证 |
| Windows 11 | PowerShell / ConPTY | 任务计划程序 | 预览，尚未真机验证 |

### 获取源码

```sh
git clone https://github.com/shaneworld/MiniDesk.git
cd MiniDesk
```

也可下载源码 ZIP，解压后进入含 `package.json` 的目录。以下三种启动方式任选一种。Windows PowerShell 中可将 `npm` 换成 `npm.cmd`。

### 正式部署

```sh
npm run launch
```

1. 首次启动会按锁文件安装依赖。在部署主机上打开终端打印的一次性链接，10 分钟内有效。链接含临时凭据，请勿分享。
2. [创建账号](docs/images/setup.png)，设置设备名和端口，选择要启用的功能。密码需为 10–128 个字符，包含大写字母、小写字母、数字和特殊字符，首尾不能有空格。
3. 点击「打开 MiniDesk」并登录。默认地址为 [http://127.0.0.1:8750/desk/](http://127.0.0.1:8750/desk/)，端口以终端输出为准，请保留末尾的斜线。

按 Ctrl+C 停止前台服务。下次运行 `npm run launch` 会复用原账号和配置。需要登录自启时，先停止前台服务，再运行 `npm run autostart`。

### 只在本机试用

```sh
npm run trial -- --open
```

试用从 9750 开始选择空闲端口，使用独立的账号、Chrome 目录和 tmux 服务，不启用远程入口或自动启动。按 Ctrl+C 停止，再次执行同一命令即可恢复。省略 `-- --open` 可手动打开链接。

试用仍以当前系统账号运行，命令可能改变主机文件。若已有服务运行，请在另一份源码目录试用，避免重装共享依赖。

### 无桌面主机

```sh
npm ci
npm run setup
npm run doctor
npm start
```

按命令行提示完成初始化。上述流程选择不自动启动。若已选择自动启动，改用 `npm run status` 查看状态，避免重复占用端口。可用 [SSH 本地转发](docs/deployment.md)从另一台电脑打开工作台。

## 日常使用

### 终端与分屏

拖选文字后松开即可复制。tmux 分屏时，跨行拖选只复制起点所在窗格的内容。单按 Enter 保持原有行为，Shift+Enter 或 Ctrl+Enter 发送换行。

| 操作 | 快捷键 |
| --- | --- |
| 新建窗口、切换窗口、列出窗口 | 先按 Ctrl+B，松开后按 `c`、数字或 `w` |
| 左右分屏、上下分屏 | 先按 Ctrl+B，松开后按 `%` 或 `"` |
| 切换窗格、放大或还原窗格 | 先按 Ctrl+B，松开后按方向键或 `z` |
| 翻页、回到顶部或实时输出 | Shift+PageUp / PageDown、Shift+Home / End |

使用滚轮、触控板或右侧滚动条浏览当前窗格历史。全屏应用接管鼠标时，拖离滚动条中点可连续滚动，按住 Alt（Mac 上为 Option）拖动可查看 tmux 历史。

### 手机和平板

- 点击底栏键盘按钮显示或收起输入法。长按方向键连续移动，轻点 Ctrl 再输入字母可发送组合键。
- 点击键盘旁的分屏图标打开「终端操作」。可直接发送 Ctrl+C、Ctrl+D、Ctrl+Z、Ctrl+L。使用 tmux 时还能新建窗口、分屏或点选窗格。长按窗口名或点「•••」可重命名或关闭窗口。关闭窗口可能终止其中的进程。
- 单指上下滑动浏览 tmux 历史，双指左右滑动切换窗口。轻点选择窗格，双击放大或还原。长按拖选后松手复制，需要浏览器允许使用剪贴板。

电脑使用配置的 tmux 会话，手机和平板使用追加 `~mobile` 的会话，两端的输入和尺寸互不影响。同类设备共享会话，重连时回到对应会话。原生 PowerShell 重连会启动新进程，需要持久化终端时可在 WSL2 中部署。

### 账号与工作台

- 「设置 → 账号安全」可修改密码、管理在线设备和查看登录事件。忘记密码时，在部署主机运行 `npm run reset-password`，已登录设备将下线。
- [「设置 → 工作台」](docs/images/services.png)可修改主机名、终端字号、模块开关、快捷服务和登录限制。验证密码后保存。请在部署主机上添加下载目录和启用新权限。
- 独立 Chrome 使用专用用户目录，保留网站登录状态和标签页。一次只由一个客户端控制浏览器，其他设备打开时会接管连接。
- [「设置 → 运行状态」](docs/images/status.png)显示 CPU、内存、事件循环、帧率和带宽等指标。可查看最近 1 分钟或 5 分钟的趋势，重启后历史清空。

### 连接诊断与画质

点击顶部主机名打开「连接质量」。页面会显示本次接入方式、来源验证状态、终端连接和浏览器画面统计。帧率、带宽和画面确认耗时按当前预览连接最近 5 次采样计算，重连后重新统计。请求往返包含服务处理时间，画面确认还包括客户端解码与绘制。面板可见时每 3 秒刷新，不延长登录有效期。示例为本机测试环境。

[查看连接质量面板](docs/images/connection.png)

面板中的浏览器画质支持自动、清晰优先、流畅优先和省流模式。偏好仅保存在当前浏览器。清晰优先保留动态画面的原尺寸，流畅优先提高动态压缩率，省流模式限制为每秒最多 5 帧。画面静止后恢复原尺寸。

### 管理下载目录

在部署主机打开本机地址，进入「设置 → 工作台 → 下载目录」，点击「添加目录」，填写显示名和主机上的真实绝对路径。文件下载只授权具体文件夹，不允许授权系统或磁盘根目录。勾选「只读下载」并验证密码保存。也可从「文件 → 管理目录」进入。每次登录后首次下载前需复验密码，支持单文件续传、文件夹和多选 ZIP 下载。公网登录可查看名称和撤销授权。移除不会删除主机文件，变更后须重新验证文件访问权限。

### 添加快捷服务

在「设置 → 工作台」点击「添加服务」，输入名称、主机和端口。例如将「项目预览」设为 `localhost` 和 `8765`，勾选「首页」并保存。打开 MiniDesk 浏览器，点击该按钮或在地址栏输入 `8765` 即可访问部署主机上的应用。快捷服务不会启动目标应用，也不会新增公网监听端口。

[查看快捷服务设置截图](docs/images/services.png) · [生效范围和会话说明](docs/configuration.md)

## 从外网访问

默认只在部署主机上运行。通过公网登录后可在「远程访问」查看隧道状态。本机登录后打开「系统设置 → 远程访问」，选择 ECS / VPS 的 SSH 反向隧道、Cloudflare Tunnel、FRP 或已有 HTTPS 代理。家中主机主动连接中转服务器，客户端通过浏览器访问固定地址。先按[远程访问指南](docs/remote.md)配置域名、证书和中转端，再启用入口。

可随时新建、编辑和测试多套配置。保存修改不会中断当前连接。切换前后自动检测 HTTPS 和 WebSocket，失败时保留或尝试恢复原入口。共用端口或隧道需要短暂断开，操作前会提示。

### 四种接入方式的操作步骤

以下示例使用 `https://desk.example.org`。请替换成自己的域名。首次在主机打开 `http://127.0.0.1:8750/desk/`，登录后进入「系统设置 → 远程访问」。示例中的 8751 是本机转发入口，新增配置时请使用表单中的实际端口。不要把管理端口 8750 暴露到公网。

#### 1. ECS 或 VPS 通过 SSH 中转

1. 将公网域名解析到服务器，配置 HTTPS。将 [Nginx 配置](deploy/nginx/ecs.conf) 引入对应的 TLS server 块。Nginx 在 443 接收请求，转给服务器自己的 `127.0.0.1:18750`。
2. 按 [SSH 账号和指纹核验步骤](docs/remote.md#ecs--vps-中转) 创建专用账号、限制转发端口、配置公钥并核对服务器指纹。私钥保存在部署主机的 `~/.ssh/` 下。
3. 在页面选择 SSH，填写 ECS 主机、SSH 端口（通常为 22）、账号、密钥文件名和中转回环端口 18750。保持 18750 仅本机可访问。[OpenSSH 转发限制](https://man.openbsd.org/sshd_config.5#PermitListen)需与表单一致。

#### 2. Cloudflare Tunnel

1. 在 Cloudflare 中创建远程管理的隧道，按[公网应用路由指南](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/)把公网主机名指向 `http://127.0.0.1:8751`，保留原 Host，禁用 `/desk/` 缓存。
2. 在 MiniDesk 选择 Cloudflare Tunnel，按提示安装 cloudflared，填入公网 HTTPS 地址和该隧道的 Token。不要粘贴完整安装命令或账号 API 密钥。若前置登录页拦截探测，请检查网关策略。

#### 3. 自建 FRP 中转

1. 在中转服务器安装 frps，按 [frps 模板](deploy/frp/frps.toml.example)设置环境变量 `FRP_MINIDESK_TOKEN` 和与中转主机名匹配的[证书链与私钥](https://gofrp.org/en/docs/features/common/network/network-tls/)。启动 frps，只允许部署主机访问 7000。
2. 复用 [Nginx 配置](deploy/nginx/ecs.conf)，将公网 HTTPS 请求转给服务器回环端口 18750。
3. 在 MiniDesk 选择 FRP，安装 frpc，填写中转主机、连接端口 7000、中转端口 18750 和相同 Token。

#### 4. 已有同机 HTTPS 反向代理

1. 在部署主机的 HTTPS 站点引入 [Nginx 配置](deploy/nginx/ecs.conf)，将 `proxy_pass` 改为 `http://127.0.0.1:8751`。保留 Host、WebSocket 升级头和来源地址头。运行 `nginx -t` 通过后再重载。
2. 在页面选择自定义反向代理，填写公网 HTTPS 地址和本机转发端口。确保外部网络可以访问站点的 443 端口。

#### 验证连接

给配置命名并保存，点击「测试」检查 HTTPS 和 WebSocket。启用后在当前入口点击「测试连接」复查来源地址，最后从另一网络登录 `https://desk.example.org/desk/` 并测试终端。来源地址未验证时，参阅[来源地址验证与排查](docs/remote.md#来源地址验证)。

[查看远程访问设置](docs/images/remote.png)

## 运维

正式数据默认存放在 `~/.minidesk/`，试用数据存放在 `~/.minidesk-trial/`。需要自定义正式数据目录时，在启动前设置 `MINIDESK_HOME`，使用源码目录之外的专用绝对路径。备份时先停服，妥善保管账号库、Chrome 数据和隧道凭据。**切勿将数据目录提交到 Git。**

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

源代码采用 [MIT](LICENSE)。字体保留各自的[许可与说明](docs/fonts.md)。详见[更新记录](CHANGELOG.md)。阅读[贡献指南](CONTRIBUTING.md)和[本地发布流程](docs/release.md)了解测试与打包。客户端建议使用桌面 Chrome 或 Edge。
