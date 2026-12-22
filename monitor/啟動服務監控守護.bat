@echo off
chcp 65001 >nul
title Admin Share Folder 服務監控守護啟動器

set "ROOT_DIR=%~dp0.."
set "WATCHDOG_JS=%ROOT_DIR%\scripts\service-watchdog.js"
set "MONITOR_HTML=%~dp0Admin_Share_Monitor.html"

REM 若 127.0.0.1:3998 尚未啟動，則在背景靜默啟動 Node.js 5分鐘排程守護程式
powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 3998 -State Listen -ErrorAction SilentlyContinue)) { $n = (Get-Command node -ErrorAction SilentlyContinue).Source; if (-not $n) { $n = 'C:\Users\Administrator\AppData\Local\hermes\node\node.exe' }; Start-Process -FilePath $n -ArgumentList '\"%WATCHDOG_JS%\"' -WindowStyle Hidden }"

timeout /t 2 /nobreak >nul
start "" "%MONITOR_HTML%"
exit
