@echo off
chcp 65001 >nul
echo 正在停止后台运行的 NH English (端口 8765)...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8765" ^| findstr "LISTENING"') do (
    taskkill /F /PID %%a >nul 2>nul
)
echo 已停止 NH English 本地后台服务。
timeout /t 2 >nul
