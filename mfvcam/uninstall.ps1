[CmdletBinding()]
param([switch] $NoElevate)

$ErrorActionPreference = 'Stop'

function Test-Administrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-Administrator)) {
    if ($NoElevate) { throw '需要管理员权限才能反注册 COM source。' }
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'))
    $process = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $arguments -Wait -PassThru
    exit $process.ExitCode
}

$dest = Join-Path ([Environment]::GetFolderPath('CommonDocuments')) 'OBSMFVirtualCamera'
$dll = Join-Path $dest 'OBSMFVirtualCameraSource.dll'

Get-Process 'obs-mf-vcam-host' -ErrorAction SilentlyContinue | Stop-Process -Force

$frameserver = Get-Service -Name FrameServer -ErrorAction SilentlyContinue
if ($frameserver -and $frameserver.Status -ne 'Stopped') {
    try {
        Stop-Service -Name FrameServer -Force -ErrorAction Stop
        $frameserver.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(10))
    } catch {
        Write-Warning ('FrameServer 停止失败: ' + $_.Exception.Message)
    }
}

if (Test-Path -LiteralPath $dll) {
    $reg = Start-Process -FilePath (Join-Path $env:WINDIR 'System32\regsvr32.exe') -ArgumentList @('/u', '/s', ('"' + $dll + '"')) -Wait -PassThru
    if ($reg.ExitCode -ne 0) { Write-Warning ('regsvr32 /u 返回 ' + $reg.ExitCode) }
}

if (Test-Path -LiteralPath $dest) {
    Remove-Item -LiteralPath $dest -Recurse -Force
}
Write-Host '已卸载 OBSMFVirtualCamera 的 COM source 和安装文件。'
Write-Host 'OBS 自身的 64/32 位 OBS Virtual Camera 注册未改动。'
