# AI Space 作品维护

- 用户要求更新 AI Space 时，由代理在仓库根目录执行 `npm run aispace -- --publish`，无需用户运行命令。仅要求 GitHub 发布时不要额外提交 AI Space。用户要求不跟踪时不轮询构建。
- 先核对 `package.json` 是用户指定的正式版。脚本会校验 GitHub 安装包与更新清单，打包后编辑原作品并核实详情页。仅需本地打包时使用 `npm run aispace`。
- 使用 Python 3.10+、Python Playwright 和 Chrome。配置和专用浏览器目录在 Windows 的 `%LOCALAPPDATA%/AtHandPublisher` 或其他系统的 `$HOME/.local/share/AtHandPublisher`。不得提交私有地址、登录数据和交付包。
- 首次发布会打开专用窗口。如登录过期，由代理启动 `npm run aispace -- --login`。只有需要本人验证时才请用户登录。提交结果不明时先核对详情页，避免重复提交。
- 仅在新机器或依赖变化时，核对许可后用 `npm run aispace -- --setup "<HTTPS 作品详情页>" "<已有交付 ZIP>"` 配置。模板需含 `00-使用说明.txt`、`示例文件/`、`第三方许可/`。不要新建作品或覆盖已有媒体。
- 修改发布脚本后执行 `python -X utf8 tests/test_aispace.py -v`，测试仅使用模拟作品表单。
