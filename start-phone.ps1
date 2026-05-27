$ErrorActionPreference = "Stop"

$projectDir = "C:\Users\Simon\Documents\GitHub\worldview"
$urlFile = Join-Path $projectDir "phone-url.txt"
$cfLog = Join-Path $projectDir "cloudflared-phone.log"

Set-Location $projectDir

Write-Host "[PHONE] Stop old processes..." -ForegroundColor Cyan
Get-CimInstance Win32_Process | Where-Object {
  $_.Name -eq 'node.exe' -and $_.CommandLine -match 'server/index.js|telegram-bot.js'
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

Write-Host "[PHONE] Start WorldView backend..." -ForegroundColor Green
Start-Process -FilePath "powershell" -ArgumentList "-NoProfile","-WindowStyle","Hidden","-Command","cd '$projectDir'; node --env-file=server/.env server/index.js"

Write-Host "[PHONE] Wait for backend health..." -ForegroundColor Cyan
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
  try {
    $null = Invoke-RestMethod -Uri "http://localhost:3001/api/health" -TimeoutSec 2
    $ok = $true
    break
  } catch {
    Start-Sleep -Milliseconds 500
  }
}
if (-not $ok) {
  Write-Host "[PHONE] Backend not reachable on :3001" -ForegroundColor Red
  exit 1
}

Write-Host "[PHONE] Start Cloudflare tunnel..." -ForegroundColor Green
if (Test-Path $cfLog) { Remove-Item $cfLog -Force }
Start-Process -FilePath "C:\Program Files (x86)\cloudflared\cloudflared.exe" `
  -ArgumentList "tunnel","--url","http://localhost:3001","--logfile",$cfLog,"--loglevel","info" `
  -WindowStyle Hidden

Write-Host "[PHONE] Wait for public URL..." -ForegroundColor Cyan
$publicUrl = $null
for ($i = 0; $i -lt 90; $i++) {
  if (Test-Path $cfLog) {
    $log = Get-Content $cfLog -Raw -ErrorAction SilentlyContinue
    if ($log -match 'https://([a-z0-9\-]+\.trycloudflare\.com)') {
      $publicUrl = "https://$($Matches[1])"
      break
    }
  }
  Start-Sleep -Seconds 1
}

if (-not $publicUrl) {
  Write-Host "[PHONE] No public URL found. Check log: $cfLog" -ForegroundColor Red
  exit 1
}

$publicUrl | Out-File -FilePath $urlFile -Encoding utf8
Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "PHONE URL:" -ForegroundColor White
Write-Host $publicUrl -ForegroundColor Yellow
Write-Host "Saved to: $urlFile" -ForegroundColor Gray
Write-Host "Install on Android: Chrome > Menu > Add to Home screen" -ForegroundColor White
Write-Host "==========================================" -ForegroundColor Cyan
