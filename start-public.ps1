# WorldView Public Start Script
# Starts backend server, frontend dev server, and Cloudflare tunnel

Set-Location $PSScriptRoot

Write-Host "[WORLDVIEW] Stopping existing processes..." -ForegroundColor Cyan
Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*worldview*' } | Stop-Process -Force -ErrorAction SilentlyContinue

Write-Host "[WORLDVIEW] Building production bundle..." -ForegroundColor Cyan
$build = Start-Process -FilePath "npm" -ArgumentList "run", "build" -WorkingDirectory $PSScriptRoot -Wait -PassThru -NoNewWindow
if ($build.ExitCode -ne 0) {
    Write-Host "[WORLDVIEW] Build failed! Trying to use existing dist..." -ForegroundColor Yellow
}

Write-Host "[WORLDVIEW] Starting backend server on port 3001..." -ForegroundColor Green
$serverJob = Start-Job -ScriptBlock {
    param($dir)
    Set-Location $dir
    node --env-file=server/.env server/index.js 2>&1
} -ArgumentList $PSScriptRoot

Write-Host "[WORLDVIEW] Waiting for server to start..." -ForegroundColor Cyan
Start-Sleep -Seconds 4

# Check server is running
try {
    $health = Invoke-WebRequest -Uri "http://localhost:3001/api/health" -TimeoutSec 5 -ErrorAction Stop
    Write-Host "[WORLDVIEW] Server is UP: $($health.StatusCode)" -ForegroundColor Green
} catch {
    Write-Host "[WORLDVIEW] Server health check failed, continuing anyway..." -ForegroundColor Yellow
}

Write-Host "[WORLDVIEW] Starting Cloudflare tunnel to port 3001..." -ForegroundColor Cyan
$tunnelOutput = [System.Collections.Generic.List[string]]::new()
$tunnelUrl = $null

$process = Start-Process -FilePath "cloudflared" `
    -ArgumentList "tunnel", "--url", "http://localhost:3001" `
    -RedirectStandardError "$PSScriptRoot\tunnel.log" `
    -NoNewWindow -PassThru

Write-Host "[WORLDVIEW] Waiting for tunnel URL..." -ForegroundColor Cyan
while (-not $process.HasExited) {
    Start-Sleep -Seconds 1
    if (Test-Path "$PSScriptRoot\tunnel.log") {
        $logContent = Get-Content "$PSScriptRoot\tunnel.log" -Raw -ErrorAction SilentlyContinue
        if ($logContent -match 'https://([a-z0-9\-]+\.trycloudflare\.com)') {
            $tunnelUrl = "https://$($Matches[1])"
            break
        }
    }
}

if ($tunnelUrl) {
    Write-Host "`n========================================" -ForegroundColor Cyan
    Write-Host "  WORLDVIEW PUBLIC URL:" -ForegroundColor White
    Write-Host "  $tunnelUrl" -ForegroundColor Green
    Write-Host "  Open on phone: $tunnelUrl" -ForegroundColor Yellow
    Write-Host "========================================" -ForegroundColor Cyan
    $tunnelUrl | Out-File -FilePath "$PSScriptRoot\tunnel-url.txt" -Encoding utf8
    Write-Host "[WORLDVIEW] URL saved to tunnel-url.txt" -ForegroundColor Green
} else {
    Write-Host "[WORLDVIEW] Could not get tunnel URL. Check tunnel.log" -ForegroundColor Red
}

Write-Host "`n[WORLDVIEW] Running. Press Ctrl+C to stop." -ForegroundColor Cyan
Write-Host "[WORLDVIEW] Backend logs:" -ForegroundColor Gray

# Keep script alive and show server logs
while ($true) {
    $output = Receive-Job $serverJob 2>&1
    if ($output) { Write-Host $output }
    Start-Sleep -Seconds 2
    if (-not $process.HasExited) { continue }
    Write-Host "[WORLDVIEW] Tunnel process exited!" -ForegroundColor Red
    break
}
