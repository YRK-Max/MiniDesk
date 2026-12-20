# Windows、Linux 与 macOS 部署

v0.5.0 已在 macOS 和 Debian 13 ARM64 虚拟机上验证。Debian 使用 Node.js 24.24、tmux 3.5a、systemd 用户服务及无头 Chromium 156。Windows 原生部署为预览功能，尚待真机验证。跨平台测试中，路径解析和按键转换用各系统的样例验证，真实终端、浏览器和权限测试使用运行测试的主机。

所有平台使用 Node.js 24.24+ 和 npm。用普通账号把仓库放在本机可写目录。每台主机单独执行安装，避免跨平台复用 node_modules、账号库或 Chrome 用户目录。

有桌面的主机可在项目目录执行 `npm run launch`，自动安装 npm 依赖并启动网页向导。下面的分步命令适合手动安装和无桌面环境，两种流程任选一种。

## Windows 11 x64

使用普通权限的 PowerShell 或命令提示符。终端优先使用默认安装位置的 PowerShell 7，其次使用 Windows PowerShell。Windows PowerShell 5.1 还用于目录权限检查、Chrome 监听检查和任务计划。浏览器功能可选，使用已登录桌面的 Chrome。

在项目目录运行以下命令。使用 npm.cmd 可以直接调用 Windows 命令文件。

```powershell
npm.cmd ci
npm.cmd run setup
npm.cmd run doctor
npm.cmd start
```

首次验证请选择不自动启动。默认数据目录为 `%USERPROFILE%\.minidesk`，使用本机 NTFS。让向导创建目录并设置访问权限。自定义路径请在每次运行命令前设置 `$env:MINIDESK_HOME = 'D:\MiniDeskData'`。JSON 中使用双反斜杠，如 `"D:\\SharedFiles"`。不支持 UNC 共享路径。若找不到终端，可在 terminal.executable 中指定 pwsh.exe 的完整路径。

原生终端由 ConPTY 提供，连接关闭会结束该 PowerShell，重新连接将启动新会话。需要 tmux 分屏与断线恢复时，可在 WSL2 中按下面的 Linux 步骤安装。此时浏览器和目录都在 Linux 环境内。建议在 Linux 家目录内保存项目和运行数据。

后台模式使用当前用户的任务计划，登录后运行。可在任务计划程序中按 npm run status 输出的任务名查看状态。系统策略禁止创建任务时，使用前台启动。退出或重启前请保存工作。

## Linux

建议先用 Ubuntu 或 Debian。安装 Node.js 和 npm 后，准备 tmux 与 node-pty 编译依赖。启用浏览器还需要 lsof 和 Chrome 或 Chromium。

```sh
sudo apt-get update
sudo apt-get install -y tmux python3 build-essential lsof
npm ci
npm run setup
npm run doctor
npm start
```

Debian 13 可运行 `sudo apt-get install -y chromium chromium-sandbox` 安装可选浏览器。只有安装系统依赖需要管理员权限。不要以 root 身份运行 MiniDesk。安装向导默认使用当前账号的 ~/.minidesk。未发现 DISPLAY 和 WAYLAND_DISPLAY 时，浏览器使用无头模式。若浏览器包受沙箱限制无法访问用户目录，请使用可访问该目录的 Chrome 安装并指定 browser.executable。请保留浏览器沙箱。

支持 systemd 用户服务的环境可运行 npm run autostart。可用 `systemctl --user list-units 'minidesk-*'` 查看服务，使用 `journalctl --user -u 服务名` 查看日志。没有用户服务管理器时运行 npm start。断开网页不影响 tmux 会话，但重启服务或退出系统账号时系统可能会清理关联进程。

## macOS

安装 tmux，例如 `brew install tmux`。需要浏览器时安装 Chrome 并登录桌面。使用与 Linux 相同的四条 npm 命令。后台模式由用户 LaunchAgent 管理。

## 验证和后台运行

先在部署主机打开 [默认工作台](http://127.0.0.1:8750/desk/)，登录并执行 `echo MiniDesk`。若已选择自动启动，跳过 doctor 和 start，直接用 npm run status 查看。前台验证完成后按 Ctrl+C 关闭，再按需运行 npm run autostart。更新 Node.js 路径或移动仓库后重新运行该命令。可用 npm run uninstall 移除自启任务，账号和配置保留。

跨设备使用请按[远程部署指南](deployment.md)配置 HTTPS 入口。
