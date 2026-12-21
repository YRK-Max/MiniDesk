# 本地发布流程

使用独立测试账号。先检查版本号、CHANGELOG、平台支持范围、第三方许可和截图。确认当前树和 Git 历史都适合公开，离线仓库包包含 main 的提交历史。

1. 在 main 上更新版本号和变更记录。同步 package.json 与 package-lock.json。
2. 运行下列命令。需要可用的主机浏览器和对应系统终端。

```sh
npm ci
npm run format:check
npm run typecheck
npm test
npm run test:deploy
npm run test:browser
# macOS 和 Linux 另测中转切换
npm run test:relay
```

3. 在有权管理自启任务的测试环境执行 `npm run test:deploy -- --agent`。核实临时任务已卸载。使用独立目录运行 `npm run launch`，确认初始化和再次启动正常。
4. 提交改动后，为当前版本创建新标签。确认版本号尚未使用，保留已有标签。打包脚本拒绝未提交的变更与已有同名文件。

```sh
version=$(node -p "require('./package.json').version")
git tag "v$version" && npm run release:local
```

5. 在 `dist/` 中核验 SHA-256，核对 ZIP 内容。使用 `git clone "dist/MiniDesk-OSS-v$version.bundle" ../MiniDesk-check` 测试离线克隆。依赖安装仍需网络或可用的 npm 缓存。

以上操作只生成本地文件。发布到外部仓库由维护者单独决定。
