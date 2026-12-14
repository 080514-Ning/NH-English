@echo off
chcp 65001 >nul
title NH English - 本地英语书房（一键启动）
cd /d "%~dp0"

echo ========================================================
echo    NH English · 本地英语书房（六级 / 雅思 / 学术英语）
echo    支持直连天津大学校园网免费 API（零费用 / 秒级响应）
echo ========================================================
echo.

:: 1. Detect Python
set "PY_CMD="
where python >nul 2>nul && set "PY_CMD=python"
if "%PY_CMD%"=="" (
    where py >nul 2>nul && set "PY_CMD=py -3"
)

if "%PY_CMD%"=="" (
    echo [提示] 未检测到 Python 3 环境！
    echo 请先安装 Python 3.10+（安装界面最底部务必勾选 "Add Python to PATH"）。
    echo 即将为你打开 Python 官方下载页，装完重新双击本文件即可...
    start https://www.python.org/downloads/
    pause
    exit /b 1
)

:: 2. Create isolated venv on first run
if not exist ".venv\Scripts\python.exe" (
    echo [1/3] 首次运行：正在创建独立运行环境 .venv ...
    %PY_CMD% -m venv .venv
    if errorlevel 1 (
        echo [警告] 创建 venv 失败，将直接使用系统 Python 运行。
        set "VENV_PY=%PY_CMD%"
    ) else (
        set "VENV_PY=.venv\Scripts\python.exe"
    )
) else (
    set "VENV_PY=.venv\Scripts\python.exe"
)

:: 3. Install dependencies once using fast domestic Tsinghua PyPI mirror
if not exist ".venv\.deps_ok" (
    echo [2/3] 首次运行：正在通过清华镜像高速安装依赖（约 15~30 秒）...
    "%VENV_PY%" -m pip install --upgrade pip -i https://pypi.tuna.tsinghua.edu.cn/simple >nul 2>nul
    "%VENV_PY%" -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
    if errorlevel 1 (
        echo [重试] 正在切换默认官方源安装依赖...
        "%VENV_PY%" -m pip install -r requirements.txt
        if errorlevel 1 (
            echo [错误] 依赖安装失败，请检查网络连接后重试。
            pause
            exit /b 1
        )
    )
    if exist ".venv" echo ok > ".venv\.deps_ok"
) else (
    echo [1/2] 依赖已就绪，跳过安装...
)

:: 4. Init .env if missing
if not exist ".env" (
    if exist ".env.example" copy /y ".env.example" ".env" >nul
)

echo.
echo [启动中] 正在启动 NH English 本地服务 (http://127.0.0.1:8765) ...
echo [提示] 网页将自动在浏览器打开；学习期间请保持本窗口开启，关闭即停止服务。
echo [天大同学] 打开网页后点右上角 ⚙ - AI 模型与密钥，填入天大免费 API 即可零成本无限用！
echo.

:: Open browser automatically after 2 seconds
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8765"

"%VENV_PY%" -m uvicorn backend.main:app --host 127.0.0.1 --port 8765
pause
