from __future__ import annotations

import socket
import sys
import threading
import time
import urllib.request
import webbrowser
import uvicorn

from backend.main import app

DEFAULT_PORT = 8765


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
