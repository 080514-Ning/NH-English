@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==================================================
echo   NH English (CET-6 / IELTS / Academic Studio)
echo   Local URL: http://127.0.0.1:8765
echo ==================================================

if not exist ".env" (
    copy ".env.example" ".env" >nul
    echo [Init] 已从 .env.example 创建 .env，可在网页右上角【设置】中填入 DeepSeek 或高校免费 API Key。
)

start "" http://127.0.0.1:8765
python -m uvicorn backend.main:app --host 0.0.0.0 --port 8765
pause
