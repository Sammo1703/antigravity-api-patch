$ErrorActionPreference = 'Stop'
$patchDir = Join-Path $PSScriptRoot 'api_model_integration'
$agyExe = Join-Path $env:LOCALAPPDATA 'Programs\antigravity\Antigravity.exe'

Write-Host '========================================================' -ForegroundColor Cyan
Write-Host '  Antigravity 仅重打 API 模型补丁（不装主题与汉化）' -ForegroundColor Cyan
Write-Host '========================================================' -ForegroundColor Cyan
Write-Host ''

if (-not (Test-Path (Join-Path $patchDir 'scripts\deploy.mjs'))) {
    Write-Host "[错误] 找不到补丁目录：$patchDir" -ForegroundColor Red
    Read-Host '按回车键退出'
    exit 1
}

Set-Location $patchDir

Write-Host '[1/4] 正在关闭 Antigravity 及 language_server 进程...' -ForegroundColor Yellow
Get-Process | Where-Object { $_.ProcessName -match 'antigravity|language_server' } | Stop-Process -Force -ErrorAction SilentlyContinue
for ($i = 0; $i -lt 15; $i++) {
    $alive = Get-Process | Where-Object { $_.ProcessName -match 'antigravity|language_server' }
    if (-not $alive) { break }
    Start-Sleep -Milliseconds 500
}

Write-Host '[2/4] 正在进行只读兼容性预检...' -ForegroundColor Yellow
& node scripts/deploy.mjs --check --patch-language-server
if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Write-Host '[中止] 预检未通过，可能新版 Antigravity 存在不兼容改动，未修改任何文件。' -ForegroundColor Red
    Read-Host '按回车键退出'
    exit 1
}

Write-Host ''
Write-Host '[3/4] 预检通过，正在仅注入 API 模型补丁...' -ForegroundColor Yellow
& node scripts/deploy.mjs --patch-language-server
if ($LASTEXITCODE -ne 0) {
    Write-Host ''
    Write-Host '[失败] 补丁注入失败，请确认 Antigravity 已完全退出后重试。' -ForegroundColor Red
    Read-Host '按回车键退出'
    exit 1
}

Write-Host ''
Write-Host '[4/4] 补丁安装完成！' -ForegroundColor Green
if (Test-Path $agyExe) {
    Write-Host '正在重新启动 Antigravity Desktop...' -ForegroundColor Green
    Start-Process -FilePath $agyExe
} else {
    Write-Host '请手动重新打开 Antigravity Desktop。' -ForegroundColor Yellow
}

Write-Host ''
Read-Host '全部完成，按回车键关闭窗口'