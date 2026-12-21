# 一键打开 OBS

在 DeepSeek Harness 侧边栏的“设置”上方增加一个带 OBS 屏幕录制图标的「打开 OBS」按钮。点击即可启动 OBS-Studio-Rust；如果 OBS 已经运行，则恢复并尝试把已有窗口切到前台。

## 功能

- **一键启动**：读取 `cordis.patch.yml` 的 `config.executable` / `workingDirectory`，把工作目录设为 OBS 的 `bin/64bit`（便携配置以它为基础）。没有配置时明确提示找不到 OBS。
- **复用已运行实例**：点击前查找 `obs64.exe` 窗口（含隐藏到托盘的窗口），优先响应正常的窗口并恢复/尝试聚焦，不再启动第二个实例。
- **等待窗口就绪**：最多等待 20 秒，直到主窗口真正出现才返回成功；若进程仍存活但窗口没有出现，返回 `window-timeout`，不会把仅有进程当作成功。
- **无响应检测**：已有 OBS 的窗口响应超时即报告 `unresponsive`；本次新启动的窗口首次无响应会再探测确认一次，避免初始化短暂繁忙误报。所有路径都不强制关闭或重启 OBS。
- **安全降级**：主程序或主目录缺失时按顺序尝试 `fallbackExecutables`；全部不可用则给出缺失路径错误。主程序启动后自行崩溃/卡死不会自动强杀重试。
- **清楚的状态**：按钮显示“正在打开 OBS… / OBS 已启动 / 已切换到 OBS / OBS 已在运行 / 失败原因”。成功提示保留 4 秒，错误保留 8 秒；收起为图标栏时，用不同形状的勾选/感叹号状态标记替换主图标。
- **安全边界**：Host 仅注册 `POST /obs-studio-rust/open`；`auth: 'required'` 且再次检查 `owner`。请求 JSON、限制体积、响应 `no-store`。OBS 子进程只继承系统环境白名单，不继承 DSH 或模型服务密钥。

## 配置

Host 行写在 `cordis.patch.yml` 的 `config`：

- `executable`：OBS `obs64.exe` 的绝对路径。
- `workingDirectory`：启动时的工作目录，通常是 `executable` 所在目录（`bin/64bit`）。
- `args`：传给 OBS 的参数；本机 RX 580 等 D3D11 不兼容环境可用 `--allow-opengl` 配合 OpenGL 渲染器。
- `fallbackExecutables`：主程序或工作目录缺失时按顺序尝试的备用绝对路径数组，默认空。

仓库自带示例路径；使用前请改成自己的安装位置。修改配置后让 DSH profile 重新组合即可生效，无需修改 JavaScript。

## 使用限制

- 仅 Windows；切前台使用 Windows 窗口 API。若前台锁定阻止切换仍会报告「OBS 已在运行」，但不影响 OBS 实际存在且可见。
- 按 `obs64.exe` 进程名查找已有实例，所以其它安装位置的 OBS 也会被识别和尝试聚焦。
- 最多等待 OBS 主窗口出现 20 秒；客户端请求 35 秒超时。超时或无法检查进程状态都会显示失败原因并解除忙碌状态。
- 同一 Host 内重复点击共用 in-flight 请求；不同 DSH Host 之间用 Windows 命名管道独占监听锁。持锁进程退出/崩溃时命名空间由系统自动释放。
- 点击只负责启动或唤起 OBS，不操作 OBS 的录制、推流、场景或任何内部设置。
