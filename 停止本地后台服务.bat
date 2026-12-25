@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在停止后台运行的 NH English (端口 8765)...
if not exist "data" mkdir "data"
echo stop > "data\.stop_requested"
if exist "data\watchdog.pid" (
    set /p WPID=<"data\watchdog.pid"
    if not "%WPID%"=="" taskkill /F /PID %WPID% >nul 2>nul
    del /f /q "data\watchdog.pid" >nul 2>nul
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8765" ^| findstr "LISTENING"') do (
    taskkill /F /PID %%a >nul 2>nul
)
echo 已停止 NH English 本地后台服务。
timeout /t 2 >nul
