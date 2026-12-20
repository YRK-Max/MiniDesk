# 远程部署

优先使用[系统设置管理远程访问](remote.md)。以下为独立维护隧道或已有固定 server.origin 的手动部署方式。两种方式择一使用。

先完成本机登录测试。仅供自己使用时可直接用 SSH 本地转发，在客户端运行：

```sh
ssh -N -L 127.0.0.1:8750:127.0.0.1:8750 user@host
```

这里需要客户端已经可以通过 SSH 连接主机。保持 server.origin 为 null，客户端浏览器使用 http://127.0.0.1:8750/desk/ 。本机模式严格校验端口，转发两端端口应一致。

## 使用独立 HTTPS 域名

1. 为 MiniDesk 分配专用域名，并在反向代理上配置有效证书。优先限制到自己的私有网络。
2. 在当前用户配置中将 server.origin 设为实际域名，例如 `https://desk.example.org`。重启 MiniDesk。访问时使用 `https://desk.example.org/desk/`。
3. 在该域名的 Nginx TLS server 块中引入 [location 模板](../deploy/nginx/minidesk.conf)。代理与服务同机时，将 proxy_pass 指向实际的回环端口。保留 /desk/ 前缀、原始 Host 和 Origin、WebSocket 升级头。
4. 若代理在另一台主机上，可以通过受控 SSH 反向转发连接。仅在代理主机回环地址监听。例如从部署主机运行 `ssh -NT -o ExitOnForwardFailure=yes -R 127.0.0.1:18750:127.0.0.1:8750 user@proxy`，并将模板的上游端口改为 18750。SSH 连接需单独维护。
5. 使用 `nginx -t` 检查配置后重载。浏览器测试未登录拒绝、登录、WebSocket 和退出。设置 HTTPS 源后直接用本机 HTTP 访问会被拒绝。

不要直接公开 Node 端口、SSH 转发端口或 Chrome 调试接口。不要允许代理缓存登录响应、终端数据或下载链接。模板假设边缘代理直接接收客户端连接，多层代理需另行核实真实来源地址。服务启动时会请求已配置的 HTTPS 入口检查代理头。未核实时仍有全局请求限流，但无法可靠按客户端 IP 进行长时间限制。
