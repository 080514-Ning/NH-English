from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = 8765
URL = f"http://127.0.0.1:{PORT}"


def is_port_open(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.4):
            return True
    except OSError:
        return False


def start_detached_server() -> None:
    if is_port_open(PORT):
        return
    py_dir = Path(sys.executable).resolve().parent
    pythonw = py_dir / "pythonw.exe"
    exe = str(pythonw if pythonw.exists() else sys.executable)

    flags = 0
    if sys.platform == "win32":
        # Note: CREATE_NO_WINDOW and DETACHED_PROCESS are mutually exclusive on Windows!
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000) | getattr(
            subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200
        )

    log_dir = ROOT / "data"
    log_dir.mkdir(parents=True, exist_ok=True)
    log_file = open(log_dir / "local_service.log", "a", encoding="utf-8")

    subprocess.Popen(
        [
            exe,
            "-m",
            "uvicorn",
            "backend.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(PORT),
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


def main() -> None:
    open_browser = "--no-browser" not in sys.argv
    already_up = is_port_open(PORT)
    if not already_up:
        start_detached_server()
        for _ in range(30):
            time.sleep(0.25)
            if is_port_open(PORT):
                break
    if open_browser:
        webbrowser.open(URL)


if __name__ == "__main__":
    main()
