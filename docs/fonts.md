# 字体及第三方资源

代码采用 MIT。以下资源保留各自的许可。

- 界面采用 [Geist](https://vercel.com/font) 拉丁字符可变字体，来自 @fontsource-variable/geist 5.3.1。[OFL](../public/fonts/Geist-OFL.txt)
- 终端采用 [JetBrainsMono Nerd Font 3.5.1](https://github.com/ryanoasis/nerd-fonts/releases/tag/v3.5.1)。本项目把 Regular 和 Bold 转换成 WOFF2 并分离图标与正文。[JetBrains Mono OFL](../public/fonts/JetBrains-OFL.txt) · [Nerd Fonts 许可](Nerd-Fonts-LICENSE.txt)
- 中文终端默认使用 @fontsource-variable/noto-sans-sc 提供的 Noto Sans SC。字体和 OFL 由 npm 安装，从同源 /desk/noto/ 加载，许可文件路径为 /desk/noto/LICENSE.txt。
- 源码不包含 MiSans。需要时请自行阅读[小米官方许可](https://hyperos.mi.com/font/download)，获取官方 MiSans-Regular.woff2。确认自己的使用方式符合许可后执行 `npm run font -- /absolute/path/MiSans-Regular.woff2`。仅支持校验通过的原版文件。重启后已登录的终端可使用它。执行 `npm run font -- --remove` 并重启可恢复默认字体。

其他依赖版本见 package-lock.json，其许可证随 npm 包安装。分发打包好的应用时请一并检查相关声明。
