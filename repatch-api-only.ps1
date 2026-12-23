param(
    [switch]$Auto,
    [switch]$Detached,
    [switch]$ApplyOnly,
    [int]$DelaySeconds = 0
)

$ErrorActionPreference = 'Stop'
$patchDir = Join-Path $PSScriptRoot 'api_model_integration'
$agyExe = Join-Path $env:LOCALAPPDATA 'Programs\antigravity\Antigravity.exe'
$logDir = Join-Path $env:USERPROFILE '.gemini\antigravity'
$logPath = Join-Path $logDir 'patch-install.log'

function Write-Log {
    param([string]$Message, [string]$Color = 'White')
    Write-Host $Message -ForegroundColor $Color
    try {
        if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
        Add-Content -LiteralPath $logPath -Value ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message) -Encoding UTF8
    } catch {
        # Best-effort logging only
    }
}

function Exit-WithPause {
    param([int]$Code)
    if (-not $Auto) {
        Write-Host ''
        Read-Host '按回车键退出'
    }
    exit $Code
}

function Test-InsideAntigravityProcessTree {
    $curPid = $PID
    for ($i = 0; $i -lt 12; $i++) {
        $p = Get-CimInstance Win32_Process -Filter "ProcessId=$curPid" -ErrorAction SilentlyContinue
        if (-not $p) { break }
        if ($p.Name -match '^(Antigravity|language_server).*\.exe$') { return $true }
        if (-not $p.ParentProcessId -or $p.ParentProcessId -eq $curPid) { break }
        $curPid = $p.ParentProcessId
    }
    return $false
}

Write-Log '========================================================' 'Cyan'
Write-Log '  Antigravity 仅重打 API 模型补丁（纯净 API 版）' 'Cyan'
Write-Log '========================================================' 'Cyan'
Write-Host ''

if (-not (Test-Path (Join-Path $patchDir 'scripts\deploy.mjs'))) {
    Write-Log "[错误] 找不到补丁目录：$patchDir" 'Red'
    Exit-WithPause 1
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Log '[错误] 未检测到 Node.js，请先安装 Node.js (>= 22.12.0) 后重试。' 'Red'
    Exit-WithPause 1
}

Set-Location $patchDir

if (-not $ApplyOnly) {
    if (-not (Test-Path (Join-Path $patchDir 'node_modules\@electron\asar'))) {
        Write-Log '[0/4] 首次运行检测到缺少依赖，正在安装 npm 依赖 (npm ci --ignore-scripts)...' 'Yellow'
        if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
            Write-Log '[错误] 未检测到 npm，请确认 Node.js 安装完整后重试。' 'Red'
            Exit-WithPause 1
        }
        if (Test-Path (Join-Path $patchDir 'package-lock.json')) {
            & npm ci --ignore-scripts
        } else {
            & npm install --ignore-scripts
        }
        if ($LASTEXITCODE -ne 0) {
            Write-Log '[失败] npm 依赖安装失败，请检查网络连接后重试。' 'Red'
            Exit-WithPause 1
        }
        Write-Host ''
    }

    Write-Log '[预检] 正在进行只读兼容性预检（不会关闭或修改 Antigravity）...' 'Yellow'
    & node scripts/deploy.mjs --check --patch-language-server
    if ($LASTEXITCODE -ne 0) {
        Write-Log '[中止] 预检未通过，可能新版 Antigravity 存在不兼容改动，未修改任何文件。' 'Red'
        Exit-WithPause 1
    }
    Write-Log '[预检] 兼容性预检通过！' 'Green'

    $shouldDetach = $Detached -or ($Auto -and (Test-InsideAntigravityProcessTree))
    if ($shouldDetach) {
        $delay = if ($DelaySeconds -gt 0) { $DelaySeconds } else { 3 }
        $psExe = Join-Path $PSHOME 'powershell.exe'
        $argList = @(
            '-NoProfile',
            '-ExecutionPolicy', 'Bypass',
            '-File', ('"' + $PSCommandPath + '"'),
            '-Auto',
            '-ApplyOnly',
            '-DelaySeconds', "$delay"
        )
        Write-Log "[后台接管] 已启动独立后台安装进程，将在 $delay 秒后自动关闭 Antigravity、注入补丁并重新打开。" 'Cyan'
        Write-Log "[日志路径] $logPath" 'DarkGray'
        Start-Process -FilePath $psExe -ArgumentList $argList | Out-Null
        exit 0
    }
}

if ($DelaySeconds -gt 0) {
    Write-Log "[等待] 将在 $DelaySeconds 秒后关闭 Antigravity 并开始注入补丁..." 'Yellow'
    Start-Sleep -Seconds $DelaySeconds
}

Write-Log '[1/3] 正在关闭 Antigravity 及 language_server 进程...' 'Yellow'
Get-Process | Where-Object { $_.ProcessName -match 'antigravity|language_server' } | Stop-Process -Force -ErrorAction SilentlyContinue
for ($i = 0; $i -lt 20; $i++) {
    $alive = Get-Process | Where-Object { $_.ProcessName -match 'antigravity|language_server' }
    if (-not $alive) { break }
    Start-Sleep -Milliseconds 500
}

Write-Host ''
Write-Log '[2/3] 正在仅注入 API 模型补丁...' 'Yellow'
& node scripts/deploy.mjs --patch-language-server
if ($LASTEXITCODE -ne 0) {
    Write-Log '[失败] 补丁注入失败，请确认 Antigravity 已完全退出后重试。' 'Red'
    Exit-WithPause 1
}

Write-Host ''
Write-Log '[3/3] 补丁安装完成！' 'Green'
if (Test-Path $agyExe) {
    Write-Log '正在重新启动 Antigravity Desktop...' 'Green'
    Start-Process -FilePath $agyExe
} else {
    Write-Log '请手动重新打开 Antigravity Desktop。' 'Yellow'
}

if ($Auto) {
    Start-Sleep -Seconds 2
    exit 0
}

Write-Host ''
Read-Host '全部完成，按回车键关闭窗口'