# 用固定网址访问家里的 MiniDesk

MiniDesk 在家中电脑上运行。电脑须保持联网、唤醒并运行服务。外部电脑使用浏览器打开 `https://desk.example.org/desk/`，用 MiniDesk 账号登录。请在允许远程访问的网络和设备上使用。

本机打开 `http://127.0.0.1:8750/desk/`，登录后进入「系统设置 → 远程访问」。端口按实际安装值调整。默认关闭，一次只启用一种方式。公网地址只填 `https://desk.example.org`，不带路径或末尾斜杠。首套配置的公网入口默认监听 `127.0.0.1:8751`，本机管理仍走 8750。所有模式都需要专用 HTTPS 域名和 WebSocket 支持。

| 已有条件 | 选择 | 需要事先准备 |
| --- | --- | --- |
| 一台 ECS 或 VPS | SSH 反向隧道 | DNS、HTTPS、Nginx、专用 SSH 账号及密钥 |
| 域名由 Cloudflare 管理 | Cloudflare Tunnel | 专用隧道和 Token |
| 已维护 frps | FRP | 可信 TLS 证书、Token、HTTPS 反向代理 |
| 同机已有 HTTPS 网关 | 自定义反向代理 | 将 /desk/ 转发到 8751 |

## ECS / VPS 中转

```text
浏览器 → HTTPS 443 → ECS Nginx → ECS 127.0.0.1:18750
                                      ↓ SSH 反向隧道
本机浏览器 → 127.0.0.1:8750      家中 127.0.0.1:8751
                └──────────── MiniDesk ───────────┘
```

1. 让 desk.example.org 和 relay.example.org 解析到 ECS。为前者配置有效 HTTPS 证书，在对应 Nginx TLS server 块中引入 [ecs.conf](../deploy/nginx/ecs.conf)。检查 `nginx -t` 后重载。允许访问 443，尽量仅向家中出口开放 SSH。**不要在安全组开放 18750、8750、8751 或 Chrome 调试端口。**
2. 在 ECS 创建专用非管理员账号 relay，仅写入配对的公钥。以下为 [OpenSSH 服务端配置](https://man.openbsd.org/sshd_config.5)示例，放在 sshd_config 末尾。保留现有管理连接，用 `sshd -t` 和 `sshd -T -C user=relay,host=relay.example.org,addr=192.0.2.1` 检查实际策略再重载。

```text
Match User relay
    AuthenticationMethods publickey
    AllowTcpForwarding remote
    AllowStreamLocalForwarding no
    GatewayPorts no
    PermitListen 127.0.0.1:18750
    MaxSessions 0
    PermitTTY no
    AllowAgentForwarding no
    X11Forwarding no
```

3. 在运行 MiniDesk 的账户下安装 OpenSSH。将专用私钥保存在 ~/.ssh/，Unix 权限设为 600。首次连接时用 ECS 控制台提供的指纹独立核对服务器身份，确认后按 Ctrl+C。下例使用默认 SSH 端口，其他端口需加 `-p`。

```sh
ssh -NT -o StrictHostKeyChecking=ask -o IdentitiesOnly=yes -i ~/.ssh/id_ed25519 relay@relay.example.org
```

4. 选「ECS / VPS · SSH 反向隧道」。填写外网地址、中转主机 relay.example.org、SSH 端口 22、账号 relay、密钥文件名 id_ed25519、本机入口 8751 和中转回环端口 18750。确认密码后启用。网页无需私钥内容。使用独立的 SSH 主机指纹文件时，在可选字段填写 ~/.ssh/ 下的文件名。留空使用 OpenSSH 默认设置。内置 [SSH 客户端调用](https://man.openbsd.org/ssh.1)忽略自定义 SSH 配置，要求已核验的主机指纹和非交互式密钥认证。加密密钥需保证服务能访问已解锁的代理。
5. 等待 HTTPS 和 WebSocket 通过，再从外部网络实际登录并测试终端。若同时保留旧部署，请使用独立数据目录、独立域名和空闲端口，例如本机 9750、入口 9751、中转 19750，同步修改 Nginx 和 PermitListen。不要让两个隧道占用同一中转端口。

## Cloudflare Tunnel

在自己的 Cloudflare 账户创建专用远程管理隧道，添加公网主机名，将服务设为 `http://127.0.0.1:8751`，保留原 Host，强制 HTTPS 并禁用 /desk/ 缓存。只粘贴对应的 Tunnel Token。具有隧道管理权限的人能够更改路由，请勿使用他人提供的隧道。客户端通过 [token-file](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/cloudflared-parameters/run-parameters/) 读取凭据。额外的交互式网关可能会拦截自动检测。

## FRP 和同机代理

FRP 在 ECS 使用 [frps 示例](../deploy/frp/frps.toml.example)，启动前给服务环境设置独立随机的 FRP_MINIDESK_TOKEN，例如用 `openssl rand -hex 32` 生成。配置与中转主机名匹配的证书链和私钥。仅允许部署主机访问 7000。[代理监听地址](https://gofrp.org/en/docs/reference/server-configures/)限制到回环，Nginx 复用 ECS 模板。表单填写 frps 主机、7000、18750 和相同 Token。客户端使用[系统信任的 CA](https://gofrp.org/en/docs/features/common/network/network-tls/)校验证书。如启动后立即退出，请检查证书、端口、Token 和服务环境中的 HTTP_PROXY 或 http_proxy 是否支持该连接。

同机代理直接采用 ECS 模板，将上游改为 `127.0.0.1:8751`。保留原始 Host、Origin 和升级头。代理需覆盖来自客户端的来源地址头。

## 来源地址验证

此项检查用于判断代理转发的客户端 IP 能否用于登录失败限流和安全记录。它不会要求用户发送验证码或把办公网络 IP 加入白名单。

1. 在部署主机登录「系统设置 → 远程访问」。启用入口后点击「测试连接」，等待检测完成。公网访问页面只能查看结果。未启用配置的「测试」仅检查 HTTPS 和 WebSocket。
2. MiniDesk 自动回访公网域名，在请求中携带随机标识和测试 IP。它会依次检查 X-Real-IP、X-Forwarded-For 的最后一项，查找与测试值不同且非本机回环地址的有效 IP。若未验证，来源显示为未知，仍有全局限流。先检查 HTTPS 回访、代理缓存和前置登录页。
3. 若 Nginx 直接接收公网请求，在 `location /desk/` 中按[模板](../deploy/nginx/ecs.conf)覆盖来源头，运行 `nginx -t` 检查配置，重载后重新测试。[Nginx 代理头说明](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header)

```nginx
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr;
```

通过只说明本次探测收到了符合条件的地址。若前方还有 CDN 或负载均衡器，结果可能是中间代理的 IP。按[可信代理链说明](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-For#security_and_privacy_concerns)核对代理范围，并用已知出口的外网设备登录，对照「账号安全 → 在线设备」显示的来源。不要直接信任客户端传来的地址头。

## 更换接入方式

部署方式随时可以改，无需重新初始化。用部署主机上的浏览器登录「系统设置 → 远程访问」。通过公网登录只能查看当前连接状态。

1. 先配置新域名、证书和中转端。选择「新建配置」，给入口命名并保存。最多保存 32 套。新增时推荐的本机转发端口会避开已有配置，请让上游指向表单显示的端口。
2. 点击「测试」并验证密码。测试入口只响应随机检测请求。独立入口可并行测试。共用本机端口、同一中转主机的同一转发端口，或两套 Cloudflare 隧道时，确认后会短暂断开原连接，测试完成再恢复。
3. 点击「切换」或「启用」。MiniDesk 先两次检测 HTTPS 和 WebSocket，再断开原公网会话、启用新入口并复查。复查通过后才保存启用状态。检测失败时会保留或尝试重启原入口。请从外网重新登录验证。切换完成后遇到故障会重试当前连接，不自动切到其他配置。
4. 编辑使用中的配置后，保存的参数会标记为待应用。可先测试，再选择「应用修改」或「撤销修改」。服务重启仍使用上一次生效的参数。

MiniDesk 不修改 DNS、证书或外部代理。保留原域名时，请自行协调上游切换和回退。若网关要求交互登录，或部署主机无法回访公网域名，自动检测可能失败。可在本机运行 `npm run test:relay` 验证切换与回退流程，需安装 OpenSSL，仅使用临时本机测试入口。

## 运维与迁移

- 安装 Cloudflare 或 FRP 客户端可在页面复验密码操作，也可在主机运行 `npm run tunnel:install -- cloudflare` 或 `npm run tunnel:install -- frp`。安装程序需要 curl，归档包还需要 tar。它从官方 GitHub Release 下载指定版本，核对[固定 SHA-256](../src/remote/releases.json)后放入数据目录的 bin。系统已有兼容版本时也能直接使用。
- 入口随 MiniDesk 恢复。子进程退出后按 2 至 60 秒间隔退避重试。检测从家中主机访问公网域名，使用一次性路径，无登录 Cookie。HTTPS 失败先查 DNS、证书和上游端口，WebSocket 失败查升级头。来源地址未验证时，不能依赖按真实 IP 限流。代理或回环测试环境可能出现此提示。
- 「停止并保留配置」会断开公网会话。删除未启用的配置会清理不再引用的托管令牌。第三方隧道、DNS、ECS 和 SSH 密钥需自行撤销。
- 旧版单入口配置会自动识别，首次更改配置时写入新版 `remote.json`。新令牌分别保存在 `~/.minidesk/tunnel-<UUID>/` 下，旧版凭据可能仍在数据目录顶层。`minidesk-cloudflare.token` 和 `minidesk-frpc.toml` 中的令牌以明文存放，依赖文件权限保护，禁止分享或提交。同类型编辑时留空可沿用原令牌，更换 FRP 主机或连接端口需重新填写。
- 远程终端拥有运行账号的系统权限。管理接口仅接受本机登录，但拥有终端的人也可能直接控制主机。请使用独立低权限账户、唯一长密码，按需关闭模块并限制入口来源。
- 已配置 server.origin 的[手动部署](deployment.md)保持原有行为，隐藏远程设置。切换时先确保可以在主机操作，停用原隧道，把 server.origin 改回 null，重启后从本机登录。确认新入口可用后再移除旧服务。
