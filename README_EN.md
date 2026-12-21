# MiniDesk

Run `npm run trial -- --open` from a separate checkout for a local trial. It uses `~/.minidesk-trial`, suggests a free port starting at 9750 and disables relay activation. Stop with Ctrl+C and run the command again to resume. The terminal still runs with your actual system permissions.

[简体中文](README.md)

MiniDesk is a single-user, self-hosted workspace for macOS, Windows 11 and Linux. Tested on macOS and a Debian 13 ARM64 VM. Native Windows remains a preview target. It provides a terminal, an optional dedicated Chrome session and opt-in read-only downloads.

Install Node.js 24.24 or newer and npm. Use tmux on macOS and Linux. On Debian or Ubuntu install tmux, python3, build-essential and lsof. Linux uses headless Chrome when no desktop display is detected. On Windows use a local NTFS data directory and npm.cmd. The native PowerShell session ends on disconnect. Install inside WSL2 for persistent tmux sessions. Background startup uses LaunchAgent, systemd user services or Windows Task Scheduler. Chrome is optional for normal use. Open the repository or extracted source directory in a terminal as a non-root user.

Run `npm run launch` to install project dependencies and start the workspace. On first use open the private one-time link on the host within ten minutes. Existing installations start directly. The Settings dialog includes account security, workspace configuration and runtime metrics. Runtime shows service CPU and RSS, event loop utilization, browser frame rate, payload bandwidth, frame acknowledgement time, request latency and connection counts. It refreshes every two seconds while visible. Polling does not extend the login session. Select a one-minute or five-minute chart and hover for samples. History stays in memory until restart. A dedicated worker encodes browser frames. Frame pacing, scaling and compression adapt to acknowledgement time, with a full-resolution refresh after motion stops. Workspace edits take effect after password confirmation. Add a service name, host and unique port under Settings to route numeric input in the built-in browser. The home checkbox adds a shortcut to the start page. Disabling a module closes its active connections. Direct edits to config.json still require a restart. Manage shared folders and new remote access permissions on the host.

Click the host name for connection diagnostics and per-browser quality settings. Frame rate, bandwidth and acknowledgement time use the last five samples from the active preview connection. Reconnecting resets these samples. In tmux, Shift+PageUp and Shift+PageDown navigate history and Shift+End returns to live output. Desktop browsers use the configured tmux session. Phones and tablets share a separate session with the suffix `~mobile`, so their input and window sizes do not affect desktop terminals. Reconnecting resumes the corresponding session.

On mobile, the keyboard button toggles text input. Hold an arrow to repeat it or tap Ctrl before a letter. Open the split icon beside the keyboard for shortcuts and tmux window management. Tap a pane in the preview to select it. Hold a window name or tap its menu to rename or close it. Closing a window can terminate its processes. The panel keeps the last window open.

With split tmux panes, mouse and touch selections stay within the pane where the drag began. In a mobile tmux terminal, swipe vertically to scroll, swipe horizontally with two fingers to switch windows, tap a pane to select it, or double-tap to toggle zoom. Hold and drag to copy text on release if clipboard access is allowed.

For a headless installation use the CLI wizard.

```sh
npm ci
npm run setup
npm run doctor
npm start
```

The setup prompts are in Chinese. Enter a device name, username, port and a 10–128 character password containing uppercase and lowercase letters, a digit and a special character, without leading or trailing whitespace. For the sequence above decline automatic startup. If you choose automatic startup, use `npm run status` instead of running another server. Open [the local workspace](http://127.0.0.1:8750/desk/) on the host. Use the URL printed by the service if you selected another port.

Private state is stored in `~/.minidesk`. Use `npm run reset-password` on the host to change a forgotten password. The host binds only to 127.0.0.1. On the host, open Settings → 远程访问 to manage an SSH reverse tunnel to an ECS/VPS, Cloudflare Tunnel, FRP or a custom proxy. Configure the dedicated HTTPS hostname and relay first. See the [remote access guide](docs/remote.md) and [ECS Nginx example](deploy/nginx/ecs.conf). The terminal runs with your host account's privileges. Never share credentials or publish the data directory.

Follow the [four setup walkthroughs](README.md#四种接入方式的操作步骤) and the [client IP verification guide](docs/remote.md#来源地址验证). Share specific folders only. Disk roots are excluded.

Save and test multiple profiles on the host. Edits stay pending until applied. MiniDesk checks HTTPS and WebSocket before and after switching and tries to restore the previous connection on failure. Shared ports or tunnels require a brief interruption and confirmation.

[Configuration example](config/example.json) · [Nginx template](deploy/nginx/minidesk.conf) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Third-party fonts](docs/fonts.md)
