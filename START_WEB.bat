@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Chess Bot Minimax - Local Server

echo ==================================================
echo   Chess Bot Minimax ^& Alpha-Beta (Local Server)
echo ==================================================
echo.

where python >nul 2>nul
if %errorlevel%==0 (
  echo Dang khoi dong server bang Python tai http://localhost:8080 ...
  echo Nhan Ctrl+C hoac dong cua so nay khi ban muon tat web.
  echo.
  start "" "http://localhost:8080"
  python -m http.server 8080
  goto :end
)

where py >nul 2>nul
if %errorlevel%==0 (
  echo Dang khoi dong server bang Python Launcher tai http://localhost:8080 ...
  echo Nhan Ctrl+C hoac dong cua so nay khi ban muon tat web.
  echo.
  start "" "http://localhost:8080"
  py -m http.server 8080
  goto :end
)

where npx >nul 2>nul
if %errorlevel%==0 (
  echo Dang khoi dong server bang Node.js (npx serve) tai http://localhost:8080 ...
  echo Nhan Ctrl+C hoac dong cua so nay khi ban muon tat web.
  echo.
  start "" "http://localhost:8080"
  npx serve -l 8080 .
  goto :end
)

echo [!] Khong tim thay Python hoac Node.js tren may.
echo.
echo Ban co the mo web bang 1 trong 2 cach sau:
echo   1. Mo thu muc nay bang VS Code va bam "Go Live" (Live Server).
echo   2. Keo tha thu muc nay len https://app.netlify.com/drop de chay online.
echo.
pause

:end
