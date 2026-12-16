from __future__ import annotations

import os
import pathlib
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
import uvicorn

from backend.main import app

DEFAULT_PORT = 8765


def _sync_desktop_shortcut_for_frozen_exe() -> None:
    """
    When running as the standalone Windows EXE from any folder (e.g. D:\\NH_English),
    record the real install directory under %LOCALAPPDATA%\\NH_English and automatically
    create/update a clean purple-icon 'NH English' Desktop shortcut so users can always
    launch directly from the Desktop with zero console window.
    """
    if sys.platform != "win32" or not getattr(sys, "frozen", False):
        return
    try:
        exe_path = pathlib.Path(sys.executable).resolve()
        app_dir = exe_path.parent
        internal_dir = app_dir / "_internal"
        vbs_path = internal_dir / "run_silent.vbs"
        ico_path = internal_dir / "frontend" / "nh_english.ico"

        # 1. Persist current install directory & icon in %LOCALAPPDATA%\NH_English
        local_app = pathlib.Path(os.environ.get("LOCALAPPDATA") or pathlib.Path.home() / "AppData" / "Local")
        meta_dir = local_app / "NH_English"
        meta_dir.mkdir(parents=True, exist_ok=True)
        (meta_dir / "install_dir.txt").write_text(str(app_dir), encoding="utf-8")
        if ico_path.exists():
            try:
                shutil.copy2(ico_path, meta_dir / "nh_english.ico")
            except Exception:
                pass

        # 2. Auto-create or refresh Desktop shortcut ('NH English.lnk') pointing to current real folder
        if not vbs_path.exists():
            return
        ps_cmd = (
            "$ws = New-Object -ComObject WScript.Shell; "
            "$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'NH English.lnk'; "
            "$s = $ws.CreateShortcut($lnk); "
            "$s.TargetPath = 'wscript.exe'; "
            f"$s.Arguments = '\"{vbs_path}\"'; "
            f"$s.WorkingDirectory = '{app_dir}'; "
            + (f"$s.IconLocation = '{ico_path},0'; " if ico_path.exists() else "")
            + "$s.Description = 'NH English 本地英语书房（无黑框一键秒开）'; "
            "$s.Save()"
        )
        subprocess.Popen(
            ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps_cmd],
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except Exception:
        pass


def _is_nh_english_running(port: int) -> bool:
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/bootstrap")
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(req, timeout=0.8) as resp:
            return resp.status == 200
    except Exception:
        return False


def _find_free_port(preferred: int = DEFAULT_PORT) -> int:
    for port in range(preferred, preferred + 30):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return preferred


def _open_browser_when_ready(url: str, port: int) -> None:
    for _ in range(40):
        time.sleep(0.25)
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                webbrowser.open(url)
                return
        except OSError:
            continue
    webbrowser.open(url)


def main() -> None:
    no_browser = "--no-browser" in sys.argv
    skip_shortcut = "--no-shortcut" in sys.argv

    if not skip_shortcut:
        _sync_desktop_shortcut_for_frozen_exe()

    # If NH English is already running in background on default port, just open browser & exit cleanly!
    if _is_nh_english_running(DEFAULT_PORT):
        if not no_browser:
            webbrowser.open(f"http://127.0.0.1:{DEFAULT_PORT}")
        return

    if sys.platform == "win32" and sys.stdout is not None:
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass

    port = _find_free_port(DEFAULT_PORT)
    url = f"http://127.0.0.1:{port}"

    if sys.stdout is not None:
        print("=" * 60)
        print("   NH English · 本地英语书房（六级 / 雅思 / 学术英语）")
        print("=" * 60)
        print(f"  本地访问地址：{url}")
        if not no_browser:
            print("  浏览器将在 2 秒内自动打开，学习期间请保留此窗口。")
        print("  提示：双击同目录「一键配置_桌面图标与开机自启.bat」可无黑框常驻！")
        print("-" * 60)
        print("  [天大同学免费 AI 速配] 右上角 ⚙ -> AI 模型与密钥：")
        print("    预设：自定义 / 高校免费 API")
        print("    Base URL：https://ai.tju.edu.cn/api/v3/")
        print("    模型名称：tju-llm")
        print("    API Key ：填入个人天大免费密钥 (tk-- 开头)")
        print("=" * 60)
        print()

    if not no_browser:
        threading.Thread(target=_open_browser_when_ready, args=(url, port), daemon=True).start()

    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning", use_colors=False)


if __name__ == "__main__":
    main()
