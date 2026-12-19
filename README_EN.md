# MiniDesk

[简体中文](README.md)

MiniDesk is a single-user, self-hosted workspace for macOS, Windows 11 and Linux. Tested on macOS and a Debian 13 ARM64 VM. Native Windows remains a preview target. It provides a terminal, an optional dedicated Chrome session and opt-in read-only downloads.

Install Node.js 24.24 or newer and npm. Use tmux on macOS and Linux. On Debian or Ubuntu install tmux, python3, build-essential and lsof. Linux uses headless Chrome when no desktop display is detected. On Windows use a local NTFS data directory and npm.cmd. The native PowerShell session ends on disconnect. Install inside WSL2 for persistent tmux sessions. Background startup uses LaunchAgent, systemd user services or Windows Task Scheduler. Chrome is optional for normal use. Open the repository or extracted source directory in a terminal and run the following as a non-root user.

```sh
npm ci
npm run setup
npm run doctor
npm start
```

The setup prompts are in Chinese. Enter a device name, username, port and password of at least 15 characters. For the sequence above decline automatic startup. If you choose automatic startup, use `npm run status` instead of running another server. Open [the local workspace](http://127.0.0.1:8750/desk/) on the host. Use the URL printed by the service if you selected another port.

Private state is stored in `~/.minidesk`. Use `npm run reset-password` on the host to change a forgotten password. The host binds only to 127.0.0.1. For remote access use a dedicated HTTPS origin and a WebSocket-capable proxy. The terminal runs with your host account's privileges. Never share credentials or publish the data directory.

[Configuration example](config/example.json) · [Nginx template](deploy/nginx/minidesk.conf) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Third-party fonts](docs/fonts.md)
