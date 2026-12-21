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

## 先在本机试用

运行 `npm run trial`，或运行 `npm run trial -- --open` 自动打开浏览器。试用向导会从 9750 开始选择空闲端口，首次创建独立账号。试用数据固定保存在 `~/.minidesk-trial`，不读取常规实例的 MINIDESK_HOME。试用模式不安装自启动服务，远程访问设置只供预览。按 Ctrl+C 停止，下次用同一命令恢复。想重新初始化时，先停止试用，将试用目录改名留存，再运行命令。

试用环境有独立的账号库、Chrome 配置和 tmux 服务。终端和浏览器仍在当前系统账户下运行，执行命令或访问文件会作用于真实主机。下载授权默认关闭。若已在同一源码目录运行服务，建议将源码解压至另一个目录试用，避免重装共享依赖。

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

按提示输入设备名称、账号、端口和10–128 个字符的密码。密码必须包含大写字母、小写字母、数字和特殊字符，首尾不能有空格。首次使用建议保留浏览器和文件下载为关闭，选择不自动启动，然后运行：

```sh
npm run doctor
npm start
```

在**部署主机**访问 [http://127.0.0.1:8750/desk/](http://127.0.0.1:8750/desk/)。若更换端口，请使用终端打印的地址。必须保留末尾的斜线。默认只监听本机。跨设备访问请阅读[远程部署](docs/deployment.md)。无需注册云端账号。

如果初始化时已选择自动启动，请直接运行 `npm run status`。再次启动会占用同一端口。

## 日常使用

- 拖选终端文字自动复制，Shift+Enter 或 Ctrl+Enter 发送换行，单按 Enter 保持原有行为。macOS 和 Linux 默认使用独立的 tmux 服务。按 Ctrl+B 后松开，再按 c 新建窗口、数字切换窗口、% 左右分屏、双引号上下分屏、方向键切换窗格或 z 缩放窗格。窄屏可横向滚动底栏查看快捷键。
- 终端右侧拖动滚动条查看当前 tmux 窗格历史，拖到底部恢复实时输出。接管鼠标的全屏程序不报告总行数，拖离中点可连续滚动，松手停止。按住 Alt（Mac 上为 Option）拖动可进入 tmux 历史。
- 启用浏览器后输入端口、主机名或网址。localhost 指部署主机。浏览器有自己的用户目录，同一账号的客户端共用该目录。
- 启用文件功能后，本次登录首次打开时需复验密码。支持普通文件、单段续传、文件夹及多选 ZIP。文件模块和网页的上传下载是独立功能。
- 通过「设置 → 账号安全」修改密码、管理会话、查看事件。忘记密码可在部署主机运行 `npm run reset-password`，已登录设备将下线。

- 「设置 → 工作台」可修改设备名、终端字号、模块开关、快捷服务和登录限制。复验密码后立即生效。新增下载目录或远程模式下新增访问权限需在部署主机配置。
- 「设置 → 运行状态」展示服务 CPU、内存、事件循环占用、画面帧率与带宽、画面确认耗时、请求往返耗时、运行时长和端口。展开「指标说明与异常统计」可查看合并帧、编码错误和超时。仅在此页可见时每 2 秒刷新，关闭设置或切换标签时停止请求。

### 管理下载目录

在部署主机打开本机地址，进入「设置 → 工作台 → 下载目录」，点击「添加目录」，填写显示名和主机上的真实绝对路径。文件下载只授权具体文件夹，不允许授权系统或磁盘根目录。勾选「只读下载」并验证密码保存。也可从「文件 → 管理目录」进入。公网登录可查看名称和撤销授权。移除不会删除主机文件，变更后须重新验证文件访问权限。

### 添加快捷服务

在「设置 → 工作台」点击「添加服务」，输入名称、主机和端口。例如将「项目预览」设为 `localhost` 和 `8765`，勾选「首页」并保存。打开 MiniDesk 浏览器，点击该按钮或在地址栏输入 `8765` 即可访问部署主机上的应用。快捷服务不会启动目标应用，也不会新增公网监听端口。

[查看快捷服务设置截图](docs/images/services.png) · [生效范围和会话说明](docs/configuration.md)

## 从外网访问

默认只在部署主机上运行。通过公网登录后可在「远程访问」查看隧道状态。本机登录后打开「系统设置 → 远程访问」，选择 ECS / VPS 的 SSH 反向隧道、Cloudflare Tunnel、FRP 或已有 HTTPS 代理。家中主机主动连接中转服务器，公司电脑只需浏览器访问固定地址。先按[远程访问指南](docs/remote.md)配置域名、证书和中转端，再启用入口。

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
