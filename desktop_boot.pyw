from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
LOG_PATH = DATA_DIR / "local_service.log"
WATCHDOG_PID_FILE = DATA_DIR / "watchdog.pid"
STOP_FLAG_FILE = DATA_DIR / ".stop_requested"
PORT = 8765
URL = f"http://127.0.0.1:{PORT}"


def is_port_open(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.4):
            return True
    except OSError:
        return False


def is_server_healthy(port: int) -> bool:
    if not is_port_open(port):
        return False
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/bootstrap")
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(req, timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


def _pythonw_exe() -> str:
    py_dir = Path(sys.executable).resolve().parent
    pythonw = py_dir / "pythonw.exe"
    return str(pythonw if pythonw.exists() else sys.executable)


def _win_creation_flags() -> int:
    if sys.platform != "win32":
        return 0
    return getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000) | getattr(
        subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200
    )


def _rotate_log_if_large() -> None:
    try:
        if LOG_PATH.exists() and LOG_PATH.stat().st_size > 5 * 1024 * 1024:
            bak = DATA_DIR / "local_service.log.old"
            if bak.exists():
                bak.unlink()
            LOG_PATH.replace(bak)
    except OSError:
        pass


def run_watchdog_daemon() -> None:
    """
    Persistent background supervisor:
    - Runs uvicorn on 127.0.0.1:8765 with clean keep-alive settings.
    - If uvicorn exits unexpectedly (e.g., sleep/wake socket hiccup), restarts it automatically.
    - Exits cleanly when data/.stop_requested is created by 停止本地后台服务.bat.
    """
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    try:
        if STOP_FLAG_FILE.exists():
            STOP_FLAG_FILE.unlink()
    except OSError:
        pass

    WATCHDOG_PID_FILE.write_text(str(os.getpid()), encoding="utf-8")
    exe = _pythonw_exe()
    flags = _win_creation_flags()

    try:
        while not STOP_FLAG_FILE.exists():
            if is_port_open(PORT):
                # Another instance is already serving on this port; monitor gently
                time.sleep(3.0)
                continue

            _rotate_log_if_large()
            with open(LOG_PATH, "a", encoding="utf-8") as log_file:
                log_file.write(
                    f"\n[{time.strftime('%Y-%m-%d %H:%M:%S')}] Starting NH English server on {URL}\n"
                )
                log_file.flush()
                proc = subprocess.Popen(
                    [
                        exe,
                        "-m",
                        "uvicorn",
                        "backend.main:app",
                        "--host",
                        "127.0.0.1",
                        "--port",
                        str(PORT),
                        "--timeout-keep-alive",
                        "75",
                        "--no-use-colors",
                        "--log-level",
                        "warning",
                    ],
                    cwd=str(ROOT),
                    stdin=subprocess.DEVNULL,
                    stdout=log_file,
                    stderr=log_file,
                    creationflags=flags,
                    close_fds=True,
                )
                ret = proc.wait()
                log_file.write(
                    f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] Server exited (code={ret})\n"
                )
                log_file.flush()

            if STOP_FLAG_FILE.exists():
                break
            time.sleep(2.0)
    finally:
        try:
            if WATCHDOG_PID_FILE.exists() and WATCHDOG_PID_FILE.read_text(encoding="utf-8").strip() == str(os.getpid()):
                WATCHDOG_PID_FILE.unlink()
        except OSError:
            pass


def start_detached_watchdog() -> None:
    if is_port_open(PORT):
        return
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    try:
        if STOP_FLAG_FILE.exists():
            STOP_FLAG_FILE.unlink()
    except OSError:
        pass

    exe = _pythonw_exe()
    flags = _win_creation_flags()
    subprocess.Popen(
        [exe, str(Path(__file__).resolve()), "--daemon"],
        cwd=str(ROOT),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=flags,
        close_fds=True,
    )


def main() -> None:
    if "--daemon" in sys.argv:
        run_watchdog_daemon()
        return

    open_browser = "--no-browser" not in sys.argv
    already_up = is_server_healthy(PORT)
    if not already_up:
        start_detached_watchdog()
        for _ in range(40):
            time.sleep(0.25)
            if is_port_open(PORT):
                break
    if open_browser:
        webbrowser.open(URL)


if __name__ == "__main__":
    main()
