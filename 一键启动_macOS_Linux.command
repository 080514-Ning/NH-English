#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "========================================================"
echo "   NH English · 本地英语书房（macOS / Linux 一键启动）"
echo "========================================================"

if ! command -v python3 >/dev/null 2>&1; then
  echo "[提示] 未检测到 python3，请先安装 Python 3.10+ 后重试。"
  exit 1
fi

if [ ! -d ".venv" ]; then
  echo "[1/3] 首次运行：创建独立虚拟环境 .venv ..."
  python3 -m venv .venv
fi

if [ ! -f ".venv/.deps_ok" ]; then
  echo "[2/3] 首次运行：通过清华镜像高速安装依赖..."
  .venv/bin/python -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple || .venv/bin/python -m pip install -r requirements.txt
  echo "ok" > .venv/.deps_ok
fi

[ ! -f ".env" ] && [ -f ".env.example" ] && cp .env.example .env

echo "[启动中] 打开浏览器访问 http://127.0.0.1:8765（按 Ctrl+C 停止）"
(sleep 2 && (open http://127.0.0.1:8765 2>/dev/null || xdg-open http://127.0.0.1:8765 2>/dev/null || true)) &
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8765
