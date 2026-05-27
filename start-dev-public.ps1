# WorldView DEV Public Start Script  
Set-Location $PSScriptRoot

Write-Host "[WORLDVIEW DEV] Starting server + frontend + tunnel..." -ForegroundColor Cyan

# Start backend
$serverJob = Start-Job -ScriptBlock {
    param($dir)
    Set-Location $dir
    node --env-file=server/.env server/index.js 2>&1
} -ArgumentList $PSScriptRoot

Start-Sleep -Seconds 3

# Start Vite dev server
$viteJob = Start-Job -ScriptBlock {
    param($dir)
    Set-Location $dir
    npm run dev 2>&1
} -ArgumentList $PSScriptRoot

Start-Sleep -Seconds 5

# Start tunnel to Vite (port 5173)
$process = Start-Process -FilePath "cloudflared" `
    -ArgumentList "tunnel", "--url", "http://localhost:5173" `
    -RedirectStandardError "$PSScriptRoot\tunnel-dev.log" `
    -NoNewWindow -PassThru

Start-Sleep -Seconds 5

if (Test-Path "$PSScriptRoot\tunnel-dev.log") {
    $log = Get-Content "$PSScriptRoot\tunnel-dev.log" -Raw
    if ($log -match 'https://([a-z0-9\-]+\.trycloudflare\.com)') {
        $url = "https://$($Matches[1])"
        Write-Host "`n=== DEV URL: $url ===" -ForegroundColor Green
        $url | Out-File "$PSScriptRoot\tunnel-dev-url.txt"
    }
}

Write-Host "Press Ctrl+C to stop all." -ForegroundColor Yellow
wait-job $serverJob, $viteJob
