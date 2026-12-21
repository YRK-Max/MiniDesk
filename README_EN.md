# MiniDesk

[简体中文](README.md) · [Quick start](#quick-start) · [Remote access](#remote-access) · [Configuration](docs/configuration.md) · [Troubleshooting](docs/troubleshooting.md) · [Security](SECURITY.md)

MiniDesk is a self-hosted workspace for one person. Run it on your own computer and connect from a desktop or mobile browser to use a terminal, preview local web apps and download files from selected folders. The interface and setup prompts are in Chinese.

![Example workspace with two tmux panes and a dedicated Chrome session](docs/images/workspace.png)

Start a development server in the terminal, then enter `5173` in the browser pane to open it on the host. Save frequently used ports as shortcuts on the browser start page.

> [!IMPORTANT]
> Run MiniDesk as a regular user. The terminal has the same permissions as that user. Folder restrictions apply only to the download module. Keep your credentials and data directory private. The default configuration listens on loopback and enables only the terminal.

## Quick start

Install Git, Node.js **24.24.0 or newer** and npm on the host. See [platform instructions](docs/platforms.md) for system packages. The optional remote browser requires Chrome or a supported Chromium installation on the host.

| Host | Terminal | Start at login | Status |
| --- | --- | --- | --- |
| macOS | tmux (`brew install tmux`) | LaunchAgent | Tested locally |
| Linux | tmux | systemd user service | An earlier version was tested on Debian 13 ARM64 |
| Windows 11 | PowerShell / ConPTY | Task Scheduler | Preview, pending native verification |

### Get the source

```sh
git clone https://github.com/shaneworld/MiniDesk.git
cd MiniDesk
```

Alternatively, extract a source ZIP and open the directory containing `package.json`. Choose one of the following ways to start. In Windows PowerShell, use `npm.cmd` if script execution is restricted.

### Set up a persistent workspace

```sh
npm run launch
```

1. The launcher installs dependencies from the lockfile. Open the one-time URL printed by the terminal on the host within ten minutes. Treat this link as a credential.
2. [Create your account](docs/images/setup.png), choose a host name and port, and enable the features you need. Use a 10–128 character password containing uppercase and lowercase letters, a digit and a special character, with no leading or trailing spaces.
3. Click **打开 MiniDesk** and sign in. The default URL is [http://127.0.0.1:8750/desk/](http://127.0.0.1:8750/desk/). Use the port printed by the service and keep the trailing slash.

Press Ctrl+C to stop. Running `npm run launch` again resumes your installation. For automatic startup, stop the foreground process and run `npm run autostart`.

### Try it locally

```sh
npm run trial -- --open
```

The trial picks a free port starting at 9750. It uses separate credentials, Chrome data and a tmux server. Remote access and automatic startup are disabled. Press Ctrl+C to stop and repeat the command to resume. The terminal still operates on your real files. Use a separate checkout if another instance is running.

### Headless installation

```sh
npm ci
npm run setup
npm run doctor
npm start
```

Decline automatic startup for this sequence. If you enabled it, check `npm run status` instead of starting a second instance. Linux can run Chrome headlessly. Use [SSH local forwarding](docs/deployment.md) to reach the host from another computer.

## Using MiniDesk

- **Terminal.** Drag to copy. In tmux, selection stays within the pane where the drag began. Shift+Enter and Ctrl+Enter send a line break. Use the scrollbar or Shift+PageUp / PageDown to browse history and Shift+End to return to live output.
- **tmux.** Press and release Ctrl+B, then use `c` for a new window, a number to switch, `%` or `"` to split, an arrow to change panes or `z` to toggle zoom.
- **Mobile.** Tap the keyboard button to toggle text input. Hold an arrow to repeat, or tap Ctrl before a letter. The split icon opens shortcuts and tmux controls. Hold a window name to rename or close it. Swipe vertically to scroll, swipe horizontally with two fingers to switch windows, tap a pane to select it or double-tap to zoom. Hold and drag to copy.
- **Reconnection.** Desktop browsers share the configured tmux session. Phones and tablets share a separate session ending in `~mobile`, so phone rotation leaves desktop dimensions unchanged. Native Windows starts a new PowerShell process after disconnection. Use WSL2 for tmux persistence.
- **Browser.** The dedicated host profile retains website logins and tabs. Opening the remote browser on another device transfers control to it. In the address bar, `localhost` refers to the host.
- **Downloads.** On the host, open [设置 → 工作台](docs/images/services.png) to add specific absolute folder paths and enable read-only downloads. Disk roots are excluded. The first access in a login session requires password confirmation. Files support resumable downloads. Select multiple files or a folder for a ZIP.
- **Diagnostics.** Click the host name for [connection quality](docs/images/connection.png) and per-client quality settings. [设置 → 运行状态](docs/images/status.png) shows CPU, memory, frame rate, bandwidth and latency. History covers up to five minutes and clears on restart.

## Remote access

First verify local access. On the host, open [设置 → 远程访问](docs/images/remote.png). Choose a dedicated HTTPS hostname and configure WebSocket forwarding. Keep the local management port, relay port and Chrome debugging interface private.

| Available infrastructure | Setup guide in Chinese |
| --- | --- |
| ECS or VPS | [SSH reverse tunnel](docs/remote.md#ecs--vps-中转) and [Nginx template](deploy/nginx/ecs.conf) |
| Cloudflare-managed domain | [Cloudflare Tunnel](docs/remote.md#cloudflare-tunnel) |
| Existing FRP server | [FRP instructions](docs/remote.md#frp-和同机代理) and [server template](deploy/frp/frps.toml.example) |
| HTTPS reverse proxy on the host | [Custom proxy](README.md#4-已有同机-https-反向代理) |

Save and test a profile before enabling it. Verify HTTPS, WebSocket and [client IP forwarding](docs/remote.md#来源地址验证), then try `https://desk.example.org/desk/` using your hostname from another network. Profile switching may briefly interrupt connections. For a manually managed `server.origin`, follow the [manual deployment guide](docs/deployment.md).

## Maintenance

Normal data lives in `~/.minidesk/` and trial data in `~/.minidesk-trial/`. To relocate normal data, set `MINIDESK_HOME` to a dedicated absolute path outside the source tree. Stop the service before backing up or upgrading. Keep the database, browser profile and tunnel credentials out of Git.

| Command | Purpose |
| --- | --- |
| `npm run doctor` | Check dependencies, configuration and port availability before startup |
| `npm run reset-password` | Reset the account password on the host and revoke logins |
| `npm run autostart` | Install or update the background task and start it |
| `npm run status` | Check the background task |
| `npm run stop` / `npm run restart` | Stop or restart the background task |
| `npm run uninstall` | Remove the task while keeping user data |

To upgrade, save unfinished browser work, stop the service, update the source, run `npm ci` and start again. Reinstall the background task if the project or Node.js path changed.

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE) · [Font licenses](docs/fonts.md)
