# OBS 场景 → Windows 11 Media Foundation 虚拟摄像头

把 OBS 正在输出的场景／来源接到 **Windows 11 Media Foundation Virtual Camera API**，让系统里的 Media Foundation / WinRT 客户端（Windows 相机应用、Windows 设置里的摄像头列表、使用 `Windows.Media.Capture.MediaCapture` 的软件）把 `OBS推流` 当成一台真正的 Windows 虚拟摄像头。

- 设备名：`OBS推流 (Windows 虚拟摄像头)`（括号里的后缀由 Windows 自动追加）
- 摄像头类型：`MFVirtualCameraType_SoftwareCameraSource`
- 视频：NV12，分辨率／帧率跟随 OBS 虚拟摄像机输出（本次实测 360×640 @ 30 fps）
- 这不是 OBS 自带的 DirectShow `OBS Virtual Camera`；两者可以同时存在，客户端里请选带 **Windows 虚拟摄像头** 的那个。

## 已实测（Windows 11 10.0.26300，x64）

- `Windows.Devices.Enumeration.DeviceInformation.FindAllAsync(VideoCapture)` 能看到 `OBS推流 (Windows 虚拟摄像头)`。
- `Windows.Media.Capture.MediaCapture.InitializeAsync` 按该设备 id 初始化成功；`MediaFrameReader` 3 秒收到 83～90 帧。
- 用 Media Foundation `IMFSourceReader` 读取 120 帧成功，约 30 fps，帧时间戳约每 33 ms 一帧。
- 结束 `obs-mf-vcam-host.exe` 后设备从枚举里消失；重新启动宿主后恢复。
- 宿主运行中先停止再启动 OBS 内置虚拟摄像机，以及关闭并重启整个 OBS：OBS 都能重新启动虚拟摄像机，宿主会自动输出 `已重新连接到 OBS 虚拟摄像机` 并继续发送帧（MediaCapture 重连后仍读到 90 帧 / 3 秒）。此前宿主一直持有旧 `OBSVirtualCamVideo` 映射会让 OBS 报 `starting virtual-output failed`，现已修复。
- 修复上游 `MediaStream::SetStreamState` 的 `if (_state = value)`（赋值而不是比较）后，`直播伴侣` 的 `MediaSDK_Server.exe` 不再反复重试初始化；实测 0.7 秒内预览区约 50% 的非黑像素发生变化，说明直播伴侣已收到连续更新的画面。
- 用 `FrameServer` 崩溃转储定位并修掉了两个问题：只读映射上做 `InterlockedCompareExchange64` 导致访问冲突；以及示例里 `PKSIDENTIFIER_ToString` 对 Frame Server 查询的属性缓冲区不安全。修复后的 DLL 已通过上述测试。

## 工作原理

```
OBS「启动虚拟摄像机」输出 (输出类型：场景／来源)
        │  OBSVirtualCamVideo 共享内存（OBS 自带）
        ▼
obs-mf-vcam-host.exe  把最新帧复制到公共目录下的三缓冲文件
        │  C:\Users\Public\Documents\OBSMFVirtualCamera\frame_feed.bin
        ▼
OBSMFVirtualCameraSource.dll  (Media Foundation MediaSource / NV12，读最新帧并按新帧节流)
        │  MFCreateVirtualCamera(SoftwareCameraSource, Session, CurrentUser, "OBS推流", CLSID)
        ▼
svchost.exe_FrameServer → Windows 相机应用 / Windows 设置 / 其它 MF 客户端
```

OBS 仍然负责「场景／来源」选择。这里复用 OBS 内置虚拟摄像机输出，是因为它已经解决了场景、来源、画面缩放和 30 fps 输出；本项目的宿主只负责把它的共享帧转给 Media Foundation Virtual Camera API。`frame_feed.bin` 采用只写者/多读者三缓冲和 64 位发布序号；读端永远只读映射。

OBS 创建 `OBSVirtualCamVideo` 前会先用 `OpenFileMapping` 检查同名 section，只要还有任何读者持有它就会启动失败。宿主在 OBS 虚拟摄像机进入 stopping、几何变化或 writer 1.5 秒没有推进时立刻 `UnmapViewOfFile` / `CloseHandle`，随后等待新的 mapping 并自动重连；虚拟摄像头对象和 `frame_feed.bin` 在等待期间保持存在，所以旧画面不会让 OBS 重启被阻塞。

虚拟摄像头对象使用 `MFVirtualCameraLifetime_Session`，所以**只有宿主进程存活时才会出现在系统里**；不需要为每次会话写注册表。COM source DLL 本身注册一次即可（`HKLM\SOFTWARE\Classes\CLSID\{60C1F5D9-FD2E-425B-A023-6FAF86ADF87C}`），由 Frame Server（LocalService）加载。

## 本机已经完成的状态

以下内容已在 2026-12-22 的这台机器上手工执行并验证：

- 二进制安装到 `C:\Users\Public\Documents\OBSMFVirtualCamera\`：
  - `OBSMFVirtualCameraSource.dll`（COM source）
  - `obs-mf-vcam-host.exe`（中继宿主）
  - `frame_feed.bin`（宿主运行时刷新）
- `HKLM\SOFTWARE\Classes\CLSID\{60C1F5D9-FD2E-425B-A023-6FAF86ADF87C}\InprocServer32` 指向公共目录的 DLL。
- 已给公共目录授予 SYSTEM、LocalService、Users、Authenticated Users 所需 ACL。
- OBS 的 64 位／32 位 `OBS Virtual Camera` COM 注册已补齐（OBS 的 win-dshow 模块只有检测到 32 位注册才会注册「虚拟摄像机」输出）。OBS 当前虚拟摄像机输出为 **场景输出 → 场景**。
- OBS 内置「虚拟摄像头」配置窗口的音频选项已汉化：补了 `frontend` 与 `win-dshow` 的中文语言键，并把写死的 `Audio Backend` 及下拉选项改成可翻译的 `obs_module_text` key，然后重新构建了 `win-dshow.dll`。OBS 源码补丁在 `patches/obs-vcam-zh-CN.patch`。
- OBS 主窗口标题改为 `DSH-OBS Studio`，标题栏/任务栏/EXE 图标换成 `assets/dsh-obs-icon.ico`（由 `assets/dsh-obs-icon.png` / `.jpg` 生成，含 16–256 多尺寸）；补丁在 `patches/obs-dsh-branding.patch`。DSH 窗口助手也已更新为识别新标题，否则改名后「OBS推流」页探测不到 OBS。
- 已完成全量中文审计：补齐主程序 440 条缺键、插件 38 条缺键，并新建 4 个插件的 `zh-CN.ini`（共 21 条）；30 个语言模块全部 `missing=0`。同时修复托盘菜单显示语言键名、VST 插件占位文字、AV1 CPU 使用档位、更新内容与授权登录窗口标题等硬编码英文。完整源码补丁见 `patches/obs-zh-CN-complete.patch`。
- 默认界面字体改为随包内置的 **JetBrains Mono**（Regular/Medium/SemiBold/Bold 及对应斜体，OFL 许可证在 `assets/fonts/JetBrainsMono/OFL.txt`）：注册到 OBS 的 Qt 资源，并将默认 Yami 主题的全局界面字体族设为 `JetBrains Mono`；中文使用微软雅黑回退，避免缺字。源码补丁见 `patches/obs-jetbrains-mono.patch`。
- 新增并启用 **DSH Dark** 主题（Yami 派生变体 `com.obsproject.Yami.DSH`），参考 IntelliJ 深色界面：主背景 `#181A1C`、顶栏 `#26282C`、选中态 `#2A4372`、中性灰边框与柔和文字。主题文件 `assets/themes/Yami_DSH.ovt`，源码补丁 `patches/obs-dsh-dark-theme.patch`；可在 设置 → 外观 → 主题 切回内置的“默认”。`user.ini` 的 `[Appearance] Theme=com.obsproject.Yami.DSH` 记录当前选择。
- OBS 和 `obs-mf-vcam-host.exe` 正在运行。宿主默认常驻，直到进程被结束或系统重启。

### 正常使用

1. 启动 OBS（`OBS推流` 页面或直接运行 OBS）。在 OBS 里确认「启动虚拟摄像机」已经启用；要改变画面，点「配置虚拟摄像头」把输出类型设为 `场景` / `来源` 并选择目标，然后重启虚拟摄像机输出。
2. 运行 `C:\Users\Public\Documents\OBSMFVirtualCamera\obs-mf-vcam-host.exe`（双击即可，保持窗口运行；会显示 `已就绪: 名称=... 画面=...`）。本机已有后台宿主在跑，不用重复启动。
3. 打开 Windows「相机」应用，点右上角的「更改相机」，选 **OBS推流 (Windows 虚拟摄像头)**。Windows 设置 → 蓝牙和其他设备 → 摄像头 / 隐私和安全性 → 相机里也能看到它（系统枚举名为 `OBS推流 (Windows 虚拟摄像头)`）。
4. 结束宿主进程（关闭控制台窗口，或 `Stop-Process -Name obs-mf-vcam-host`）后设备会从系统枚举里消失。

> OBS 的 `--startvirtualcam` 命令行参数在此版本的 OBS-Studio-Rust 里会在配置加载前启动，把输出类型改成 Program；推荐在 OBS 的界面里按「启动虚拟摄像机」。`install.ps1` 只补 OBS DirectShow virtualcam 的 COM 注册，不改 OBS 的场景配置。

## 从源码构建

要求：Windows 11 x64、Visual Studio 2022 C++ Build Tools（v143）、Windows SDK 10.0.26100、网络（首次用 NuGet 还原 CppWinRT / WIL）。

```powershell
.\build.ps1
```

脚本会用 NuGet 还原 `Microsoft.Windows.CppWinRT 3.0.260818.1` 和 `Microsoft.Windows.ImplementationLibrary 1.0.260126.7`，用 MSBuild 构建 `VCamSampleSource.dll`，用 MSVC 构建宿主，并把成品放到 `dist\x64\`。

只手工构建时：

```bat
nuget restore src\VCamSampleSource\VCamSampleSource.vcxproj -PackagesDirectory src\packages
msbuild src\VCamSampleSource\VCamSampleSource.vcxproj /p:Configuration=Release /p:Platform=x64
cl /EHsc /std:c++20 /O2 /utf-8 /DUNICODE /D_UNICODE src\host\obs-mf-vcam-host.cpp ^
   mfplat.lib mfsensorgroup.lib ole32.lib advapi32.lib /Fe:dist\x64\obs-mf-vcam-host.exe
```

## 安装／卸载

```powershell
# 重新构建并安装（会请求 UAC；会先结束旧宿主并短暂停止 FrameServer 以替换 DLL）
.\install.ps1

# 第一次安装时如 OBS 的内置虚拟摄像机还不可用，可以让它顺手补齐 OBS 的 32/64 位注册：
.\install.ps1 -OBSRuntimeRoot "C:\Users\hhzx\Desktop\HOBS\dsh-obs-studio-rust\runtime\obs-studio-rust"

.\uninstall.ps1
```

安装目标固定为 `C:\Users\Public\Documents\OBSMFVirtualCamera`（Frame Server 和不同会话都需要能读这里的 DLL）。`install.ps1` 会：

1. 结束旧 `obs-mf-vcam-host.exe`，必要时停止 `FrameServer` 服务；
2. 复制 `dist\x64` 下的两个文件，设置目录 ACL；
3. 用管理员权限运行 `regsvr32 /s OBSMFVirtualCameraSource.dll`；
4. 以隐藏窗口启动宿主，并写 `host.pid` / `host.stdout.log`；
5. 若给了 `-OBSRuntimeRoot`，在 `HKCU\Software\Classes` 下补 64 位和 `WOW6432Node` 的 `OBS Virtual Camera` CLSID。

`uninstall.ps1` 会反注册 DLL、结束宿主并删除安装目录里的文件。

## 参数（宿主）

```
obs-mf-vcam-host.exe [--name 显示名称] [--wait-ms 30000] [--seconds 0]
```

- `--name`：传给 `MFCreateVirtualCamera` 的 FriendlyName，默认 `OBS推流`；Windows 会追加 `(Windows 虚拟摄像头)`。
- `--wait-ms`：等待 OBS `OBSVirtualCamVideo` 共享内存就绪的最长毫秒数，默认 30000。
- `--seconds 0`：默认 0 表示一直运行；测试时可用 `--seconds 300` 让宿主自动退出并自动调用 `IMFVirtualCamera::Remove`。

## 源码位置

| 文件 | 作用 |
|---|---|
| `src/host/obs-mf-vcam-host.cpp` | 打开 OBS 共享帧、写 `frame_feed.bin`、用 `MFCreateVirtualCamera` 注册会话虚拟摄像头 |
| `src/VCamSampleSource/frame_feed.h` | 三缓冲文件头格式和只读读取器（跨 Session 的 LocalService/用户进程共享） |
| `src/VCamSampleSource/FrameGenerator.h` | 从 feed 取最新 NV12 帧、按新帧序号等待节流、写入 Frame Server 提供的 sample buffer |
| `src/VCamSampleSource/MediaStream.cpp` | 只暴露 NV12 类型（动态宽高／帧率）、采样分配器和 Frame Server 交互 |
| `src/VCamSampleSource/MediaSource.cpp`、`dllmain.cpp` 等 | Media Foundation MediaSource 框架，CLSID `60C1F5D9-FD2E-425B-A023-6FAF86ADF87C` |

许可：`VCamSampleSource` 来自 MIT 许可的 [smourier/VCamSample](https://github.com/smourier/VCamSample)，见 `LICENSE-VCamSample-MIT.txt`。

## 已知限制／排错

- 宿主必须一直运行；会话 lifetime 的虚拟摄像头在宿主退出／重启后消失，需要重新运行宿主。
- 宿主启动时从 OBS 共享头读取一次宽高和帧率，所以**修改 OBS 虚拟摄像机输出分辨率／帧率之后要重启 `obs-mf-vcam-host.exe`**，必要时重开相机应用。
- 退出 OBS 或停止 OBS 虚拟摄像机后，宿主不会退出，会保留最后一个画面并等待；OBS 重启虚拟摄像机后宿主自动重新连接。若 OBS 输出宽／高／帧率改变，宿主会提示并退出，需重新启动宿主以重建 MediaSource 类型。
- 若在 Windows 相机 app 里没看到新相机：先确认 `Get-Process obs-mf-vcam-host` 还在，然后在相机里点「更改相机」；必要时完全关闭并重开相机应用。
- 当前虚拟摄像机输出是 360×640。在「直播伴侣」的竖屏画布中，来源可能按原生像素摆放而只占左上角一小块黑底（这是缩放问题，不是停帧）：在直播伴侣里把该来源放大／适配画布，或把 OBS 视频画布与虚拟摄像头输出提高（如 1080×1920）后重新启动 `obs-mf-vcam-host.exe`。
- 目前这是独立的安装／宿主，尚未把「启动宿主」和「启动 OBS 内置虚拟摄像机」并入 DSH 的 `OBS推流` 页面；那部分仍是 OBS UI 点「启动虚拟摄像机」＋宿主常驻。
