# OBS推流

在 DeepSeek Harness 侧边栏的「自由画布」旁增加带 OBS 屏幕录制图标的「OBS推流」入口。选中后主区会打开 OBS推流 状态页，并自动启动插件**内置**的 OBS-Studio-Rust 1.1.1；如果 OBS 已经运行，则恢复并尝试把已有窗口切到前台。无需外部 OBS 安装，也无需 PowerShell、.NET、Python、单独安装的 Node 或 VC++ 运行库。

## 功能

- **入口位置**：Client 半部通过 `sidebar.panellist` 注册 `obs-stream`（标签「OBS推流」，order 19，位于「自由画布」前），并通过 `main` 槽位的同 key 注册专用状态页。旧的 `sidebar.footer.action` 入口已移除，不再占用侧边栏底部。
- **进入即启动**：选择「OBS推流」后，主面板自动请求 `POST /obs-studio-rust/open` 一次并显示进度/结果。页面上的按钮可再次唤起或重试；由于 Host 有并发去重，重复触发不会启动第二个 OBS。
- **内置 OBS 运行时**：`runtime/obs-studio-rust/` 内含完整 Windows x64 运行文件（约 519 MiB，仅省略 PDB 调试符号）。默认路径通过 `import.meta.url` 相对插件自身解析，因此克隆到任何可写目录都可用。
- **零额外环境**：`helper/obs-window-helper.exe` 是随插件分发的静态链接 Win32 小工具，完成窗口枚举、响应检查、恢复与聚焦；仅依赖 Windows 系统 DLL，不需要 PowerShell 或其它脚本运行时。
- **首启自动拼装 CEF**：`core/obs-browser/libcef.dll` 被无损拆成 3 个小于 100 MB 的分块（GitHub 单文件上限）；首次启动时原子拼回原文件、校验完整 SHA-256 并写入标记。损坏或不完整会返回 `runtime-integrity`，不启动且不留下半成品 DLL。后续启动只做快速检查。
- **复用已运行实例**：点击前查找 `obs64.exe` 窗口（含隐藏到托盘的窗口），优先响应正常的窗口并恢复/尝试聚焦，不再启动第二个实例。
- **等待窗口就绪**：最多等待 20 秒，直到主窗口真正出现才返回成功；若进程仍存活但窗口没有出现，返回 `window-timeout`，不会把仅有进程当作成功。
- **无响应检测**：已有 OBS 的窗口响应超时即报告 `unresponsive`；本次新启动的窗口首次无响应会再探测确认一次，避免初始化短暂繁忙误报。所有路径都不强制关闭或重启 OBS。
- **安全降级**：主程序或主目录缺失时按顺序尝试 `fallbackExecutables`（可选，默认空）；全部不可用则给出缺失路径错误。主程序启动后自行崩溃/卡死不会自动强杀重试。
- **清楚的状态**：状态页显示“正在打开 OBS… / OBS 已启动 / 已切换到 OBS / OBS 已在运行 / 失败原因”。成功提示保留 4 秒，错误保留 8 秒；页面使用宿主主题令牌，适配浅色/深色与窄屏。
- **安全边界**：Host 仅注册 `POST /obs-studio-rust/open`；`auth: 'required'` 且再次检查 `owner`。请求 JSON、限制体积、响应 `no-store`。OBS 子进程只继承系统环境白名单，不继承 DSH 或模型服务密钥。

## 配置

默认无需任何配置：`cordis.patch.yml` 只插入一行 Host，不包含路径或开关。需要排查或改用外部 OBS 时才在 `config` 里使用以下可选字段：

- `executable`：覆盖内置 OBS 路径，填写外部 `obs64.exe` 的绝对路径。
- `workingDirectory`：与 `executable` 对应的 `bin/64bit` 目录（便携模式以 `../..` 为根）。
- `args`：传给 OBS 的参数；RX 580 等 D3D11 不兼容环境可用 `--allow-opengl` 配合 OpenGL 渲染器（内置便携配置已设为 OpenGL）。
- `fallbackExecutables`：主程序或工作目录缺失时按顺序尝试的备用绝对路径数组，默认空。

内置运行时的 `config/obs-studio-rust/global.ini` 只包含初始 OpenGL 设置。运行后生成的用户配置、日志与场景保存在本地，不回写 Git。修改 `cordis.patch.yml` 后需重载插件/profile。

## 使用限制

- 仅 Windows；切前台使用 Windows 窗口 API。若前台锁定阻止切换仍会报告「OBS 已在运行」，但不影响 OBS 实际存在且可见。
- 按 `obs64.exe` 进程名查找已有实例，所以其它安装位置的 OBS 也会被识别和尝试聚焦。
- 首次点击需拼装 CEF 并哈希校验（本机首次约 12 秒）；拼装完成后，用原生助手冷启动约 2.3 秒、复用/恢复约 0.2 秒。最多再等 OBS 主窗口出现 20 秒；客户端请求 60 秒超时。
- 同一 Host 内重复点击共用 in-flight 请求；不同 DSH Host 之间用 Windows 命名管道独占监听锁。持锁进程退出/崩溃时命名空间由系统自动释放。
- 窗口操作依赖内置 Win32 助手；若其缺失或输出异常会报错，不会在不确定是否已有 OBS 时再启动第二个。
- 仓库约 519 MiB 运行文件；必须完整克隆。运行文件来自 OBS-Studio-Rust（GPL-2.0），见 `runtime/obs-studio-rust/COPYING`；对应源码为 obs-rust/obs-studio@44280162。
- 「OBS推流」入口需要 DSH 的 `sidebar.panellist` 与 `main` 槽位（已验证 DSH `0.3.0-rc.4`）。点击只负责启动或唤起 OBS，不操作 OBS 的录制、推流、场景或任何内部设置。
