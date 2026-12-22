[CmdletBinding()]
param(
    [string] $OBSRuntimeRoot,
    [switch] $NoStart
)

$ErrorActionPreference = 'Stop'

function Test-Administrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-Administrator)) {
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'))
    if ($OBSRuntimeRoot) { $arguments += @('-OBSRuntimeRoot', ('"' + $OBSRuntimeRoot + '"')) }
    if ($NoStart) { $arguments += '-NoStart' }
    try {
        $process = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $arguments -Wait -PassThru
        exit $process.ExitCode
    } catch {
        Write-Error ('需要管理员权限安装 COM source: ' + $_.Exception.Message)
        exit 1
    }
}

$root = $PSScriptRoot
$dist = Join-Path $root 'dist\x64'
$hostSource = Join-Path $dist 'obs-mf-vcam-host.exe'
$dllSource = Join-Path $dist 'OBSMFVirtualCameraSource.dll'
$dest = Join-Path ([Environment]::GetFolderPath('CommonDocuments')) 'OBSMFVirtualCamera'
$dll = Join-Path $dest 'OBSMFVirtualCameraSource.dll'
$hostExe = Join-Path $dest 'obs-mf-vcam-host.exe'

if (-not (Test-Path $hostSource) -or -not (Test-Path $dllSource)) {
    throw ('找不到构建产物，请先运行 build.ps1: ' + $dist)
}

Write-Host '停止旧的宿主 ...'
Get-Process 'obs-mf-vcam-host' -ErrorAction SilentlyContinue | Stop-Process -Force

# 旧的 DLL 由 FrameServer 加载；停掉服务后可替换。没有相机在用时该服务会自动停止。
$frameserver = Get-Service -Name FrameServer -ErrorAction SilentlyContinue
if ($frameserver -and $frameserver.Status -ne 'Stopped') {
    Write-Host '短暂停止 FrameServer 以释放旧 DLL ...'
    try {
        Stop-Service -Name FrameServer -Force -ErrorAction Stop
        $frameserver.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(10))
    } catch {
        Write-Warning ('FrameServer 停止失败: ' + $_.Exception.Message)
    }
}

New-Item -ItemType Directory -Force -Path $dest | Out-Null

# 设置目录 ACL；SYSTEM / LocalService 可读，当前用户可写 frame_feed.bin。
$aclArgs = @($dest, '/grant', '*S-1-5-18:(OI)(CI)F', '/grant', '*S-1-5-19:(OI)(CI)RX',
             '/grant', '*S-1-5-32-545:(OI)(CI)RX', '/grant', '*S-1-5-11:(OI)(CI)RX',
             '/grant', "$($env:USERDOMAIN)\$($env:USERNAME):(OI)(CI)F", '/T', '/Q')
& icacls.exe @aclArgs
if ($LASTEXITCODE -ne 0) { throw 'icacls 设置目录权限失败。' }

Copy-Item -LiteralPath $hostSource -Destination $hostExe -Force
Copy-Item -LiteralPath $dllSource -Destination $dll -Force

Write-Host '注册 Media Foundation virtual-camera source DLL ...'
$reg = Start-Process -FilePath (Join-Path $env:WINDIR 'System32\regsvr32.exe') -ArgumentList @('/s', ('"' + $dll + '"')) -Wait -PassThru
if ($reg.ExitCode -ne 0) { throw ('regsvr32 失败，exit=' + $reg.ExitCode) }

if ($OBSRuntimeRoot) {
    $module64 = Join-Path $OBSRuntimeRoot 'core\win-dshow\data\obs-virtualcam-module64.dll'
    $module32 = Join-Path $OBSRuntimeRoot 'core\win-dshow\data\obs-virtualcam-module32.dll'
    if (-not (Test-Path $module64) -or -not (Test-Path $module32)) {
        throw ('OBSRuntimeRoot 不正确，找不到 64/32 位 obs-virtualcam-module: ' + $OBSRuntimeRoot)
    }

    $obsClsid = '{A3FCE0F5-3493-419F-958A-ABA1250EC20B}'
    $owners = @(
        @{ Class = "HKCU:\Software\Classes\CLSID\$obsClsid"; Module = $module64 },
        @{ Class = "HKCU:\Software\Classes\WOW6432Node\CLSID\$obsClsid"; Module = $module32 }
    )
    foreach ($owner in $owners) {
        $server = Join-Path $owner.Class 'InprocServer32'
        New-Item -Path $server -Force | Out-Null
        Set-Item -LiteralPath $owner.Class -Value 'OBS Virtual Camera'
        Set-Item -LiteralPath $server -Value $owner.Module
        New-ItemProperty -LiteralPath $server -Name 'ThreadingModel' -Value 'Both' -PropertyType String -Force | Out-Null
    }
    Write-Host '已补齐 OBS 内置虚拟摄像机的 64/32 位 per-user COM 注册。'
}

if (-not $NoStart) {
    Write-Host '启动 Media Foundation 虚拟摄像头宿主 ...'
    $stdout = Join-Path $dest 'host.stdout.log'
    $stderr = Join-Path $dest 'host.stderr.log'
    $hostProcess = Start-Process -FilePath $hostExe -PassThru -WindowStyle Hidden `
        -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    Set-Content -LiteralPath (Join-Path $dest 'host.pid') -Value $hostProcess.Id -Encoding ASCII
    Start-Sleep -Seconds 2
    if ($hostProcess.HasExited) {
        Get-Content -LiteralPath $stderr -Encoding UTF8 -ErrorAction SilentlyContinue | Write-Host
        throw 'obs-mf-vcam-host.exe 启动后立即退出，请查看上面的错误。'
    }
    Write-Host ('宿主运行中，PID=' + $hostProcess.Id + '。在 Windows 相机应用里选择“OBS推流 (Windows 虚拟摄像头)”。')
} else {
    Write-Host '安装完成（未启动宿主）。'
}

Write-Host ('安装目录: ' + $dest)
