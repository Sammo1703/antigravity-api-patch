<#
.SYNOPSIS
  Antigravity API Patch 一键全自动下载与安装脚本（支持 AI 代理直接调用，无需手动双击）
.EXAMPLE
  irm https://raw.githubusercontent.com/Sammo1703/antigravity-api-patch/main/install.ps1 | iex
#>
param(
    [string]$InstallDir = (Join-Path $env:USERPROFILE 'antigravity-api-patch'),
    [string]$RepoUrl = 'https://github.com/Sammo1703/antigravity-api-patch.git',
    [string]$ZipUrl = 'https://github.com/Sammo1703/antigravity-api-patch/archive/refs/heads/main.zip'
)

$ErrorActionPreference = 'Stop'

Write-Host '========================================================' -ForegroundColor Cyan
Write-Host '  Antigravity API 模型补丁 · 全自动安装/更新器' -ForegroundColor Cyan
Write-Host '========================================================' -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw '未检测到 Node.js，请先安装 Node.js (>= 22.12.0)：https://nodejs.org/'
}

$hasGit = [bool](Get-Command git -ErrorAction SilentlyContinue)
$gitDir = Join-Path $InstallDir '.git'

if ($hasGit -and (Test-Path $gitDir)) {
    Write-Host "[1/2] 正在通过 git 更新现有仓库：$InstallDir" -ForegroundColor Yellow
    & git -C $InstallDir pull --ff-only origin main
    if ($LASTEXITCODE -ne 0) {
        Write-Host '[提示] git pull 未快进，改为重置同步到最新 origin/main...' -ForegroundColor Yellow
        & git -C $InstallDir fetch origin main
        & git -C $InstallDir reset --hard origin/main
        if ($LASTEXITCODE -ne 0) { throw 'git 同步最新代码失败' }
    }
} elseif ($hasGit -and -not (Test-Path $InstallDir)) {
    Write-Host "[1/2] 正在克隆仓库到：$InstallDir" -ForegroundColor Yellow
    & git clone --depth 1 $RepoUrl $InstallDir
    if ($LASTEXITCODE -ne 0) { throw 'git clone 失败，请检查网络连接' }
} else {
    Write-Host "[1/2] 正在下载最新源码压缩包到：$InstallDir" -ForegroundColor Yellow
    $tmpZip = Join-Path $env:TEMP ("antigravity-api-patch-" + [guid]::NewGuid().ToString('N') + ".zip")
    $tmpExtract = Join-Path $env:TEMP ("antigravity-api-patch-" + [guid]::NewGuid().ToString('N'))
    try {
        Invoke-WebRequest -UseBasicParsing -Uri $ZipUrl -OutFile $tmpZip
        Expand-Archive -LiteralPath $tmpZip -DestinationPath $tmpExtract -Force
        $inner = Get-ChildItem -LiteralPath $tmpExtract -Directory | Select-Object -First 1
        if (-not $inner) { throw '压缩包解压结果为空' }
        # Preserve existing node_modules to avoid re-downloading when updating without git
        $savedNodeModules = $null
        $oldNm = Join-Path $InstallDir 'api_model_integration\node_modules'
        if (Test-Path $oldNm) {
            $savedNodeModules = Join-Path $env:TEMP ("agy-nm-" + [guid]::NewGuid().ToString('N'))
            Move-Item -LiteralPath $oldNm -Destination $savedNodeModules -Force
        }
        if (Test-Path $InstallDir) {
            Remove-Item -LiteralPath $InstallDir -Recurse -Force
        }
        Move-Item -LiteralPath $inner.FullName -Destination $InstallDir -Force
        if ($savedNodeModules -and (Test-Path $savedNodeModules)) {
            Move-Item -LiteralPath $savedNodeModules -Destination (Join-Path $InstallDir 'api_model_integration\node_modules') -Force
        }
    } finally {
        Remove-Item -LiteralPath $tmpZip -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $tmpExtract -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$repatchScript = Join-Path $InstallDir 'repatch-api-only.ps1'
if (-not (Test-Path $repatchScript)) {
    throw "未找到安装脚本：$repatchScript"
}

Write-Host '[2/2] 正在启动全自动补丁预检与安装...' -ForegroundColor Yellow
& $repatchScript -Auto
if ($LASTEXITCODE -ne 0) { throw "补丁安装失败 (exit code $LASTEXITCODE)" }