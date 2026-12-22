# dsh-obs-studio-rust

A self-contained Windows launcher plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness): put an **OBS Streaming** entry beside **Freeform Canvas** in the sidebar and start (or focus) [OBS-Studio-Rust](https://github.com/obs-rust/obs-studio) — **an external OBS installation is not required**.

这是一个自带 OBS-Studio-Rust 运行时的 DeepSeek Harness 侧边栏插件。安装后，侧边栏的「自由画布」旁会出现「OBS推流」；点击进入会自动启动插件内置的 OBS，若 OBS 已经运行则恢复并尝试切到前台。无需另装 OBS。

## 功能

- **自带完整 OBS 运行时**：仓库内置 OBS-Studio-Rust 1.1.1 的 Windows x64 运行文件（约 519 MiB，省略 515 MiB 调试符号）。路径相对插件自身解析，克隆到任意目录都可用；不需要外部 OBS 安装目录。
- **零额外环境**：窗口探测/恢复/聚焦/无响应判断由随插件提供的静态链接原生助手 `helper/obs-window-helper.exe` 完成。不需要 PowerShell、.NET、Python、单独安装的 Node、VC++ 运行库或其它工具；运行时只使用 DSH 自带 Node 内置模块与 Windows API。
- **首启自动拼装 CEF**：为满足 GitHub 单文件 100 MB 限制，`libcef.dll` 无损拆为 3 个 90 MB 以内的分块；首次点击时由插件原子拼回并校验完整 SHA-256，失败会明确报错且不留下半成品。
- **一键启动 / 复用窗口**：没有 OBS 时启动内置 `obs64.exe`，最多等待 20 秒直到主窗口真正出现才显示「OBS 已启动」；已有实例（包括隐藏到托盘的窗口）会被恢复并尝试切到前台。
- **不误报成功**：启动后轮询窗口状态；超时返回 `window-timeout`，不会把“进程还活着”当成成功。错误提示保留 8 秒，成功提示保留 4 秒。
- **不重复启动**：同一 Host 内共用一个 in-flight 操作；不同 DSH Host 进程之间用当前用户专属的 Windows 命名管道独占监听锁，持锁进程退出时由系统自动释放。
- **OBS 卡死时明确说明**：识别没有响应的 OBS 窗口并提示原因；新启动窗口的第一次无响应会再次确认，避免初始化短暂繁忙被误判。绝不关闭、强杀或自动重启 OBS。
- **不把密钥传给 OBS**：OBS 子进程只继承 Windows 运行所需的环境变量白名单，不继承 DSH、模型服务或 GitHub 的 token。
- **安全的 Host 接口**：只注册 `POST /obs-studio-rust/open`，要求 DSH 已认证访问并再次校验 `owner` 身份；请求体需为 JSON 且限制长度。
- **入口移到自由画布旁**：通过 `sidebar.panellist` 在全局导航的「自由画布」旁添加「OBS推流」入口，并注册同键 `main` 面板。进入后自动唤起 OBS，页面提供状态、重试和再次唤起按钮；不再占用侧边栏底部。
- **中文 / English** 界面文案。

## 环境要求

- Windows 10/11 64 位
- DeepSeek Harness，已验证版本：`0.3.0-rc.4`（Desktop / Web 的 `sidebar.panellist`、`main` 槽位与 Host `webServer`）
- **不需要**另装 OBS-Studio-Rust、PowerShell、.NET、Python、Node 或 VC++ 运行库：OBS 运行时和原生窗口助手都已随插件提供

当前未在其它 DSH 版本、Windows 版本或 Node 运行时上验证过。

## 安装

1. 克隆本仓库到一个**可写、长期保留**的位置。仓库内含约 519 MiB 运行文件，首次克隆会比普通小插件慢：

   ```powershell
   git clone https://github.com/Bigdusk/dsh-obs-studio-rust.git
   ```

2. **无需修改任何配置**：默认执行文件就是相对插件解析的 `runtime/obs-studio-rust/bin/64bit/obs64.exe`，默认参数已内置。仓库 [`cordis.patch.yml`](cordis.patch.yml) 只需插入 Host 行，不包含任何路径或开关：

   ```yaml
   - insert:
       - id: obs-studio-rust
         name: '@local/obs-studio-rust'
   ```

3. 在 DSH 的插件页面添加这个本地目录，或让 Agent 调用 `plugin_manager` 的 `install_bundle`（绝对路径 `...\dsh-obs-studio-rust`）。启用后即可在侧边栏「自由画布」旁看到「OBS推流」。

4. 第一次点击时，插件会把 3 个 CEF 分块拼回 `runtime/obs-studio-rust/core/obs-browser/libcef.dll` 并校验 SHA-256。本机实测首次拼装+打开约 **12 秒**（当时仍在用 PowerShell 探测；现已改为原生助手）；拼装完成后冷启动约 **2.3 秒**，复用/恢复已有窗口约 **0.2 秒**。若页面里还没出现按钮，刷新一次 DSH 页面。

> 克隆必须完整。若 `runtime` 文件缺失或下载损坏，点击会明确提示 `runtime-integrity` / 找不到 OBS，而不是悄悄启动一个残缺实例。

### 可选配置

正常使用无需设置以下字段；需要改用外部 OBS 或排查问题时可在 [`cordis.patch.yml`](cordis.patch.yml) 的 `config` 覆盖：

| 字段 | 默认值 | 作用 |
|---|---|---|
| `executable` | 插件内 `runtime/obs-studio-rust/bin/64bit/obs64.exe` | OBS 可执行文件绝对路径；留空则使用内置 |
| `workingDirectory` | 同上的 `bin/64bit` | OBS 启动工作目录，使 `../..` 便携模式配置生效 |
| `fallbackExecutables` | `[]` | 主程序/主目录缺失时依次尝试的绝对路径；主程序启动后崩溃/卡死不会自动切换 |
| `args` | `["--allow-opengl"]` | 传给 OBS 的参数；RX 580 等 D3D11 不兼容环境可用 OpenGL。普通显卡可自行调整 |

默认内置运行时的便携配置使用 OpenGL 渲染器（`runtime/obs-studio-rust/config/obs-studio-rust/global.ini`）；首次运行会创建用户配置、日志、场景等本地文件，它们不会被提交到 Git。

## 工作方式

- Client 半部通过 `ctx.slots.inject('main', ...)` 注册 key 为 `obs-stream` 的主面板，并通过 `ctx.slots.inject('sidebar.panellist', ...)` 在「自由画布」旁注册同名入口；所有样式在组件内注入，只引用宿主主题令牌。
- Host 半部在 `webServer` 上注册命名路由 `POST /obs-studio-rust/open`，`auth: 'required'`，并检查 `peer.principal.kind === 'owner'`。
- 默认 `executable` 通过 `import.meta.url` 解析为插件自身目录下的 `runtime/obs-studio-rust/bin/64bit/obs64.exe`，与克隆位置、用户名和外部 OBS 安装无关。
- 窗口探测/聚焦由随插件分发的静态 Win32 助手 `helper/obs-window-helper.exe` 完成；它的源码 `helper/obs-window-helper.c` 与构建说明在同一目录。助手只输出 `none`、`starting:<pid>`、`focused:<pid>`、`running:<pid>` 或 `unresponsive:<pid>`；同时枚举隐藏窗口，优先选择响应正常的 OBS 窗口并尝试恢复/聚焦。
- 当 OBS 已存在时只恢复/聚焦；不存在时用 `spawn(..., { detached: true, stdio: 'ignore', windowsHide: false })` 启动，避免 Shell 注入并确保 GUI 窗口可见。
- 选中「OBS推流」后主区显示专用状态页，并在挂载后自动请求一次启动；页面按钮可再次唤起或重试。页面只使用 `--dsw-alias-*` 主题令牌，适配浅色/深色与窄屏。

## 灾难性场景

| 场景 | 行为 |
|---|---|
| 内置运行文件/分块损坏或不完整 | `runtime-integrity` 明确报错，不启动、不留下半成品 DLL |
| OBS 已有进程但无响应 | 提示 `unresponsive`，不关闭/强杀/自动重启；新启动窗口首次无响应会再确认一次 |
| 启动 20 秒内没有窗口 | 返回 `window-timeout`，不误报成功，也不终止仍存活的 OBS |
| 主路径丢失/想用外部 OBS | 按顺序尝试 `fallbackExecutables`；全部失败给出明确错误 |
| 窗口助手探测失败/输出异常 | 直接报错，不在无法确认是否已有 OBS 时再启动第二个 |
| 同时点击 | 同 Host 共用一个操作；跨 Host 由 Windows 命名管道互斥，另一个点击返回「OBS 正在启动…」 |
| 插件 Host 未加载 | 客户端把 404/405 显示为「OBS 插件服务不可用，请在插件页面重新启用」 |
| 客户端请求悬挂 | 60 秒后 abort，恢复按钮可点击并提示超时；错误不会无限停留 |
| 启动的 OBS 退出 | 提示启动后退出；不自动重试（避免对正在录制的会话造成影响） |
| 环境中有 DSH/API 密钥 | 仅传系统环境白名单给 OBS 子进程，密钥不继承 |

更完整的设计与限制见 [`docs/DETAIL.md`](docs/DETAIL.md)。

## 文件结构

```text
index.js                Host 插件：注册所有者路由
client.js               Client 插件：自由画布旁入口、OBS推流主面板、状态、样式、本地化
lib/launcher.js         启动、窗口探测、环境清洗、命名管道锁、内置运行时拼装/校验
helper/obs-window-helper.c   原生 Win32 窗口探测/聚焦助手源码
helper/obs-window-helper.exe 静态链接、随插件分发的助手（无 VC++ 运行库依赖）
cordis.patch.yml        Bundle 补丁与默认参数
package.json            DSH bundle / client / locale / icon 声明
locale/                 插件管理器显示用的中英文元数据
docs/DETAIL.md          插件详情页文档
icon.svg                原创 OBS 屏幕录制图标
runtime/obs-studio-rust/  内置的 OBS-Studio-Rust 1.1.1 运行时（含 GPL-2.0 COPYING 与说明）
test/                   Node 内置 test runner 测试
```

## Windows 11 Media Foundation 虚拟摄像头（可选）

[`mfvcam/`](mfvcam/README.md) 是同一仓库附带的一套独立 Microsoft Media Foundation 虚拟摄像头中继（x64）：OBS 的自带虚拟摄像机负责输出指定场景／来源，`obs-mf-vcam-host.exe` 将共享帧转给 `MFCreateVirtualCamera` 注册的 `OBS推流 (Windows 虚拟摄像头)`。Windows 相机应用、Windows 设置和任意 `Windows.Media.Capture.MediaCapture` 客户端都能把它当普通摄像头枚举／取帧。

它目前是独立安装的手动流程（`mfvcam/install.ps1`，需要一次 UAC；宿主常驻后，在 Windows 相机应用里「更改相机」选择 `OBS推流 (Windows 虚拟摄像头)`），**尚未并入本插件「OBS推流」面板的一键启动按钮**。安装、构建和已知限制见 [`mfvcam/README.md`](mfvcam/README.md)。

## 开发与验证

```powershell
npm test
# 或
node --test test/*.test.mjs
```

测试使用 Node 内置 `node:test`，无第三方依赖。当前共 **26 项**测试，覆盖全局面板入口/主面板注册与旧底部入口移除、OBS推流主面板的无浏览器渲染冒烟测试、配置归一化、环境清洗、窗口等待/复用、无响应判定与确认、超时、fallback、原生窗口助手与无 PowerShell 依赖、Windows 命名管道跨进程锁、CEF 分块拼装/哈希校验/损坏失败闭环，以及 owner-only 路由处理。

真实启动验证包括：在没有外部 OBS 目录的情况下，从内置运行时的 CEF 分块重新拼装（哈希与 `runtime-manifest.json` 一致）并启动 OBS；主窗口可见且只有一个 `obs64`；再次点击复用同一实例；隐藏窗口可恢复。改用原生窗口助手后实测冷启动 **2.3 秒**、热复用 **0.2 秒**、隐藏窗口恢复 **0.2 秒**。由于交互界面在 DSH 页面里，当前维护环境未执行“认证页面真实点击 + 截图”的端到端验收；这属于已知验证边界。

## 已知限制

- 只支持 Windows；`obs64.exe` 按进程名查找，因此也会识别其它安装位置的 OBS 实例。
- 首次点击需要拼装 CEF 并校验（本机约 12 秒）；拼装完成后冷启动约 2.3 秒、复用/恢复约 0.2 秒；客户端最长等待 60 秒。
- 仓库包含约 519 MiB 运行文件，远大于普通插件；克隆时请确保完整下载。运行文件仅去除了 PDB 调试符号，功能组件（含浏览器）均保留。
- 前台切换是尽力而为；Windows 前台锁定可能只把结果降级为 `running`（「OBS 已在运行」）。
- 不控制 OBS 的录制、推流、场景或内部设置。
- 如果主程序能启动但自身崩溃或卡死，不会自动强杀/重启/切备用，以免影响正在录制或已有场景。
- 修改 `cordis.patch.yml` 后需要让 DSH profile 重新组合（重载插件）才会重新读取配置。

## License

- 插件胶水代码（本仓库的 JavaScript、文档、图标等）：**MIT**，见 [`LICENSE`](LICENSE)。
- 内置 OBS-Studio-Rust 运行时：**GPL-2.0**，见 [`runtime/obs-studio-rust/COPYING`](runtime/obs-studio-rust/COPYING) 与 [`runtime/obs-studio-rust/README.md`](runtime/obs-studio-rust/README.md)。对应源码为 [obs-rust/obs-studio@44280162](https://github.com/obs-rust/obs-studio/tree/44280162addc277bb01f02b03b3135dab5416fda)。
