from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
AUDIO_CACHE_DIR = DATA_DIR / "audio_cache"
DB_PATH = DATA_DIR / "studio.db"
FRONTEND_DIR = BASE_DIR / "frontend"

DATA_DIR.mkdir(parents=True, exist_ok=True)
AUDIO_CACHE_DIR.mkdir(parents=True, exist_ok=True)

load_dotenv(BASE_DIR / ".env")

PROVIDER_PRESETS = {
    "deepseek": {
        "name": "DeepSeek 官方 API",
        "base_url": "https://api.deepseek.com",
        "default_model": "deepseek-chat",
        "models": ["deepseek-chat", "deepseek-reasoner"],
        "hint": "性价比极高，新账号通常含免费体验额度；前往 platform.deepseek.com 申请 Key。",
    },
    "siliconflow": {
        "name": "硅基流动 SiliconFlow（含免费 DeepSeek）",
        "base_url": "https://api.siliconflow.cn/v1",
        "default_model": "deepseek-ai/DeepSeek-V3",
        "models": [
            "deepseek-ai/DeepSeek-V3",
            "deepseek-ai/DeepSeek-R1-Distill-Qwen-7B",
            "Qwen/Qwen2.5-7B-Instruct",
        ],
        "hint": "注册即送免费额度且部分开源小模型永久免费，完全兼容 OpenAI 格式。",
    },
    "openrouter": {
        "name": "OpenRouter（含免费 DeepSeek 模型）",
        "base_url": "https://openrouter.ai/api/v1",
        "default_model": "deepseek/deepseek-chat-v3-0324:free",
        "models": [
            "deepseek/deepseek-chat-v3-0324:free",
            "deepseek/deepseek-r1:free",
        ],
        "hint": "提供带 :free 后缀的免费 DeepSeek 模型端点，适合全球开源用户零成本试用。",
    },
    "dashscope": {
        "name": "阿里云百炼 DashScope",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "default_model": "qwen-plus",
        "models": ["qwen-plus", "qwen-flash", "deepseek-v3"],
        "hint": "阿里云百炼 OpenAI 兼容接口，支持千问与 DeepSeek 系列模型。",
    },
    "custom": {
        "name": "自定义 / 高校免费 API（OpenAI 兼容）",
        "base_url": "",
        "default_model": "",
        "models": [],
        "hint": "可自由填入高校免费大模型端点（如校园内部 API）、Ollama 本地模型或任意中转地址。",
    },
}

TTS_VOICES = [
    {"id": "en-GB-SoniaNeural", "label": "英音 · 女声 (Sonia)", "accent": "UK"},
    {"id": "en-GB-RyanNeural", "label": "英音 · 男声 (Ryan)", "accent": "UK"},
    {"id": "en-US-AriaNeural", "label": "美音 · 女声 (Aria)", "accent": "US"},
    {"id": "en-US-GuyNeural", "label": "美音 · 男声 (Guy)", "accent": "US"},
    {"id": "en-AU-NatashaNeural", "label": "澳音 · 女声 (Natasha)", "accent": "AU"},
]

DISCIPLINES = [
    {"id": "all", "label": "全部领域", "en": "All Disciplines"},
    {"id": "general", "label": "通用学术与社科", "en": "General Academic"},
    {"id": "cs_ai", "label": "计算机与人工智能", "en": "CS & AI"},
    {"id": "bio_med", "label": "生命科学与医学", "en": "Biology & Medicine"},
    {"id": "econ_fin", "label": "经济与商科金融", "en": "Economics & Finance"},
    {"id": "env_energy", "label": "环境与能源科学", "en": "Environment & Energy"},
    {"id": "phys_eng", "label": "物理与工程材料", "en": "Physics & Engineering"},
    {"id": "humanities", "label": "人文心理与教育", "en": "Humanities & Psychology"},
]

DEFAULT_SETTINGS = {
    "llm_provider": os.getenv("LLM_PROVIDER", "deepseek"),
    "llm_base_url": os.getenv("LLM_BASE_URL", "https://api.deepseek.com"),
    "llm_api_key": os.getenv("LLM_API_KEY", ""),
    "llm_model": os.getenv("LLM_MODEL", "deepseek-chat"),
    "tts_voice": os.getenv("DEFAULT_TTS_VOICE", "en-GB-SoniaNeural"),
    "user_discipline": "general",
    "custom_discipline_name": "",
    "theme": "paper",
}

HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", "8765"))
