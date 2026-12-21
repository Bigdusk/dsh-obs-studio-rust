# dsh-obs-studio-rust

A Windows launcher plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness): put an **Open OBS** button above **Settings** in the sidebar and start (or focus) [OBS-Studio-Rust](https://github.com/obs-rust/obs-studio) with one click.

这是一个 DeepSeek Harness 侧边栏启动插件。安装后，侧边栏底部、设置按钮上方会出现「打开 OBS」；点击即可启动 OBS-Studio-Rust，若 OBS 已经运行则恢复并尝试切到前台。

## 功能

- **一键启动 / 复用窗口**：没有 OBS 时启动 `obs64.exe` 并最多等待 20 秒，直到主窗口真正出现才显示「OBS 已启动」；已有实例（包括隐藏到托盘的窗口）会被恢复并尝试切到前台。
- **不误报成功**：启动后轮询窗口状态；超时返回 `window-timeout`，不会把“进程还活着”当成成功。错误提示保留 8 秒，成功提示保留 4 秒。
- **不重复启动**：同一 Host 内共用一个 in-flight 操作；不同 DSH Host 进程之间用当前用户专属的 Windows 命名管道独占监听锁，持锁进程退出时由系统自动释放。
- **OBS 卡死时明确说明**：识别没有响应的 OBS 窗口并提示原因；新启动窗口的第一次无响应会再次确认，避免初始化短暂繁忙被误判。绝不关闭、强杀或自动重启 OBS。
- **可降级的路径**：主程序或主目录缺失时，按顺序尝试 `fallbackExecutables`；全部失败时提示检查配置。
- **不把密钥传给 OBS**：OBS 子进程只继承 Windows 运行所需的环境变量白名单，不继承 DSH、模型服务或 GitHub 的 token。
- **安全的 Host 接口**：只注册 `POST /obs-studio-rust/open`，要求 DSH 已认证访问并再次校验 `owner` 身份；请求体需为 JSON 且限制长度。
- **适配侧边栏**：宽栏显示「打开 OBS」，收起后的 36×36 图标栏显示 OBS 图标；成功/失败会以不同形状的勾选/感叹号状态标记反馈。布局兼容原有 `cordis-panel` 动作，不会互相挤压。
- **中文 / English** 界面文案。

## 环境要求

- Windows 10/11 64 位
- DeepSeek Harness，已验证版本：`0.3.0-rc.4`（Desktop / Web 的 `sidebar.footer.action` 槽位与 Host `webServer`）
- 已安装 OBS-Studio-Rust，或从源码构建好的 `obs64.exe`
- Host 进程里可运行 Windows PowerShell（用于枚举 OBS 窗口、恢复窗口和检查无响应状态）

当前未在其它 DSH 版本、Windows 版本或 Node 运行时上验证过。

## 安装

1. 克隆本仓库到一个长期保留的位置：

   ```powershell
   git clone https://github.com/Bigdusk/dsh-obs-studio-rust.git
   ```

2. 按你的 OBS 安装位置编辑 [`cordis.patch.yml`](cordis.patch.yml) 的 `config`（仓库里是示例路径）：

   ```yaml
   executable: 'C:/Tools/OBS-Studio-Rust/bin/64bit/obs64.exe'
   workingDirectory: 'C:/Tools/OBS-Studio-Rust/bin/64bit'
   fallbackExecutables: []
   args:
     - '--allow-opengl'
   ```

   - `executable` / `workingDirectory` 必须填写**绝对路径**；建议将工作目录设为 `bin/64bit`，这样 OBS 的 `../..` 便携模式标记和配置才会生效。
   - `fallbackExecutables` 是可选的绝对路径数组。只有主程序或主目录缺失时才会尝试，主程序已经启动后崩溃/卡死不会自动切换。
   - 如使用 RX 580 等在本机 Direct3D 11 初始化失败的显卡，可保留 `--allow-opengl` 并同时设置 OpenGL 渲染器；普通显卡可删去该参数或换成自己的参数。

3. 在 DSH 的插件页面添加这个本地目录，或让 Agent 调用 `plugin_manager` 的 `install_bundle`（绝对路径 `...\dsh-obs-studio-rust`）。启用后即可在侧边栏看到「打开 OBS」。

4. 如果页面里还没出现按钮，刷新一次 DSH 页面。

> 仓库中的 [`cordis.patch.yml`](cordis.patch.yml) 是**模板配置**，示例路径可能不存在；不修改会明确提示找不到 OBS，而不是悄悄失败。

## 工作方式

- Client 半部通过 `ctx.slots.inject('sidebar.footer.action', ...)` 注册 id 为 `open-obs` 的按钮；所有样式在组件内注入，只引用宿主主题令牌与侧边栏尺寸变量。
- Host 半部在 `webServer` 上注册命名路由 `POST /obs-studio-rust/open`，`auth: 'required'`，并检查 `peer.principal.kind === 'owner'`。
- 窗口探测/聚焦由占位 PowerShell 脚本完成，脚本只输出 `none`、`starting:<pid>`、`focused:<pid>`、`running:<pid>` 或 `unresponsive:<pid>`。它同时枚举隐藏窗口，优先选择响应正常的 OBS 窗口。
- 当 OBS 已存在时只恢复/聚焦；不存在时用 `spawn(..., { detached: true, stdio: 'ignore', windowsHide: false })` 启动，避免 Shell 注入并确保 GUI 窗口可见。
- `.footerActions` 与插件根之间有 `[data-slot]`、`[data-slot-item]` 两层 `display:contents` 包裹；用 `div:has(> [data-slot='sidebar.footer.action'] > [data-slot-item] > .obs-open-root)` 精确选中真正的 flex 父级并改为纵向排列。

## 灾难性场景

| 场景 | 行为 |
|---|---|
| OBS 已有进程但无响应 | 提示 `unresponsive`，不关闭/强杀/自动重启；新启动窗口首次无响应会再确认一次 |
| 启动 20 秒内没有窗口 | 返回 `window-timeout`，不误报成功，也不终止仍存活的 OBS |
| 主路径丢失 | 按顺序尝试 `fallbackExecutables`；全部失败给出明确错误 |
| PowerShell 探测失败/输出异常 | 直接报错，不在无法确认是否已有 OBS 时再启动第二个 |
| 同时点击 | 同 Host 共用一个操作；跨 Host 由 Windows 命名管道互斥，另一个点击返回「OBS 正在启动…」 |
| 插件 Host 未加载 | 客户端把 404/405 显示为「OBS 插件服务不可用，请在插件页面重新启用」 |
| 客户端请求悬挂 | 35 秒后 abort，恢复按钮可点击并提示超时；错误不会无限停留 |
| 启动的 OBS 退出 | 提示启动后退出；不自动重试（避免对正在录制的会话造成影响） |
| 环境中有 DSH/API 密钥 | 仅传系统环境白名单给 OBS 子进程，密钥不继承 |

更完整的设计与限制见 [`docs/DETAIL.md`](docs/DETAIL.md)。

## 文件结构

```text
index.js                Host 插件：注册所有者路由
client.js               Client 插件：侧边栏按钮、状态、样式、本地化
lib/launcher.js         启动、窗口探测、环境清洗、命名管道锁
cordis.patch.yml        Bundle 补丁与配置模板
package.json            DSH bundle / client / locale / icon 声明
locale/                 插件管理器显示用的中英文元数据
docs/DETAIL.md          插件详情页文档
icon.svg                原创 OBS 屏幕录制图标
test/                   Node 内置 test runner 测试
```

## 开发与验证

```powershell
npm test
# 或
node --test test/*.test.mjs
```

测试使用 Node 内置 `node:test`，无第三方依赖。当前共 22 项测试，覆盖配置归一化、环境清洗、窗口等待/复用、无响应判定与确认、超时、主路径缺失、fallback、PowerShell 探测失败、Windows 命名管道跨进程锁，以及 owner-only 路由处理。

本机真实启动验证包括：冷启动返回 `started` 时 OBS 主窗口已经可见、再次点击聚焦同一实例且只有 1 个 `obs64`、隐藏到托盘可恢复。由于本仓库的交互界面在 DSH 页面里，当前维护环境未执行“认证页面真实点击 + 截图”的端到端验收；这属于已知验证边界。

## 已知限制

- 只支持 Windows；`obs64.exe` 按进程名查找，因此也会识别其它安装位置的 OBS 实例。
- 前台切换是尽力而为；Windows 前台锁定可能只把结果降级为 `running`（「OBS 已在运行」）。
- 最多等 20 秒窗口；浏览器/Electron 客户端等待 35 秒后中止请求。
- 不控制 OBS 的录制、推流、场景或内部设置。
- 如果主程序能启动但自身崩溃或卡死，不会自动强杀/重启/切备用，以免影响正在录制或已有场景。
- 修改 `cordis.patch.yml` 后需要让 DSH profile 重新组合（重载插件）才会重新读取配置。

## License

MIT。见 [`LICENSE`](LICENSE)。
