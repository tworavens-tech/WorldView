@echo off
title WORLDVIEW — Starting...
color 0A

echo.
echo  ██╗    ██╗ ██████╗ ██████╗ ██╗     ██████╗ ██╗   ██╗██╗███████╗██╗    ██╗
echo  ██║    ██║██╔═══██╗██╔══██╗██║     ██╔══██╗██║   ██║██║██╔════╝██║    ██║
echo  ██║ █╗ ██║██║   ██║██████╔╝██║     ██║  ██║██║   ██║██║█████╗  ██║ █╗ ██║
echo  ██║███╗██║██║   ██║██╔══██╗██║     ██║  ██║╚██╗ ██╔╝██║██╔══╝  ██║███╗██║
echo  ╚███╔███╔╝╚██████╔╝██║  ██║███████╗██████╔╝ ╚████╔╝ ██║███████╗╚███╔███╔╝
echo   ╚══╝╚══╝  ╚═════╝ ╚═╝  ╚═╝╚══════╝╚═════╝   ╚═══╝  ╚═╝╚══════╝ ╚══╝╚══╝
echo.
echo  Tactical Intelligence Dashboard
echo  ─────────────────────────────────────────────────────
echo.

:: Kill any existing server on port 3001
echo  [1/3] Stopping old instances...
for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":3001 " ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F >nul 2>&1
)
ping 127.0.0.1 -n 2 >nul

:: Start the server in a minimized background window
echo  [2/3] Starting server on port 3001...
cd /d "%~dp0"
start "WORLDVIEW Server" /min cmd /c "node --env-file=server/.env server/index.js 2>&1 | tee server\worldview.log"

:: Wait for server to be ready
echo  [3/3] Waiting for server...
:WAIT
ping 127.0.0.1 -n 2 >nul
curl -s http://localhost:3001/api/health >nul 2>&1
if errorlevel 1 goto WAIT

:: Open browser
echo.
echo  ✓ Server ready — opening browser
echo  ─────────────────────────────────────────────────────
echo  Dashboard:  http://localhost:3001
echo  Network:    http://192.168.1.109:3001
echo  RTMP:       rtmp://192.168.1.109:1935/live/dji
echo  ─────────────────────────────────────────────────────
echo.
start "" "http://localhost:3001"

echo  Press any key to stop the server...
pause >nul

:: Cleanup on exit
echo  Stopping server...
for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":3001 " ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F >nul 2>&1
)
echo  Done.
