from __future__ import annotations

import os
import sys
from pathlib import Path
from dotenv import load_dotenv

if getattr(sys, "frozen", False):
    # Running inside a PyInstaller standalone bundle:
    # - writable data & .env live next to the .exe
    # - bundled frontend assets live under sys._MEIPASS
    BASE_DIR = Path(sys.executable).resolve().parent
    BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", BASE_DIR))
    FRONTEND_DIR = BUNDLE_DIR / "frontend"
else:
    BASE_DIR = Path(__file__).resolve().parent.parent
    FRONTEND_DIR = BASE_DIR / "frontend"

DATA_DIR = BASE_DIR / "data"
AUDIO_CACHE_DIR = DATA_DIR / "audio_cache"
DB_PATH = DATA_DIR / "studio.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
AUDIO_CACHE_DIR.mkdir(parents=True, exist_ok=True)

load_dotenv(BASE_DIR / ".env")

PUBLIC_FREE_API_KEY = os.getenv("PUBLIC_FREE_API_KEY", "").strip()
PUBLIC_FREE_BASE_URL = os.getenv("PUBLIC_FREE_BASE_URL", "https://api.siliconflow.cn/v1").strip()
PUBLIC_FREE_MODEL = os.getenv("PUBLIC_FREE_MODEL", "Qwen/Qwen2.5-7B-Instruct").strip()
PUBLIC_FREE_LABEL = os.getenv("PUBLIC_FREE_LABEL", "Qwen2.5-7B 开源免费通道").strip()
PUBLIC_FREE_DAILY_LIMIT = int(os.getenv("PUBLIC_FREE_DAILY_LIMIT", "100"))

PROVIDER_PRESETS = {
    "public_free": {
        "name": "🆓 站内免费开源模型（免填 Key，开箱即用）",
        "base_url": "__PUBLIC_FREE__",
        "default_model": PUBLIC_FREE_MODEL,
        "models": [PUBLIC_FREE_MODEL],
        "hint": "由站长在服务器后台托管的开源大模型公共免费通道（如硅基流动永久免费 Qwen2.5-7B / Groq 免费 Llama-3.3-70B），访客无需填写任何 API Key 即可体验；若提示未开启，可在下方切换自己的 API Key。",
    },
    "deepseek": {
        "name": "DeepSeek 官方 API",
        "base_url": "https://api.deepseek.com",
        "default_model": "deepseek-chat",
        "models": ["deepseek-chat", "deepseek-reasoner"],
        "hint": "性价比极高，新账号通常含免费体验额度；前往 platform.deepseek.com 申请 Key。",
    },
    "gemini": {
        "name": "Google Gemini API（推荐 Flash，OpenAI 兼容）",
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/",
        "default_model": "gemini-2.5-flash",
        "models": ["gemini-2.5-flash", "gemini-2.5-flash-lite"],
        "hint": "前往 aistudio.google.com/apikey 获取免费或付费 Key；英文地道度与响应速度俱佳（需海外云端如 Render 或代理环境）。",
    },
    "siliconflow": {
        "name": "硅基流动 SiliconFlow（含永久免费开源模型）",
        "base_url": "https://api.siliconflow.cn/v1",
        "default_model": "Qwen/Qwen2.5-7B-Instruct",
        "models": [
            "Qwen/Qwen2.5-7B-Instruct",
            "deepseek-ai/DeepSeek-R1-Distill-Qwen-7B",
            "deepseek-ai/DeepSeek-V3",
        ],
        "hint": "Qwen2.5-7B 等开源模型永久免费，注册即送额度，非常适合用来开启站内公共免费通道或个人自用。",
    },
    "groq": {
        "name": "Groq 开源高速通道（Llama 3.3 70B 免费额度）",
        "base_url": "https://api.groq.com/openai/v1",
        "default_model": "llama-3.3-70b-versatile",
        "models": ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
        "hint": "海外极速开源推理平台（Render 云端访问速度 <1 秒），每日提供慷慨免费额度。",
    },
    "openrouter": {
        "name": "OpenRouter（含免费开源模型 :free）",
        "base_url": "https://openrouter.ai/api/v1",
        "default_model": "meta-llama/llama-3.3-70b-instruct:free",
        "models": [
            "meta-llama/llama-3.3-70b-instruct:free",
            "deepseek/deepseek-chat-v3-0324:free",
        ],
        "hint": "提供带 :free 后缀的免费开源模型端点，适合全球开源用户零成本试用。",
    },
    "dashscope": {
        "name": "阿里云百炼 DashScope",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "default_model": "qwen-plus",
        "models": ["qwen-plus", "qwen-flash", "deepseek-v3"],
        "hint": "阿里云百炼 OpenAI 兼容接口，支持千问与 DeepSeek 系列模型。",
    },
    "ollama": {
        "name": "Ollama 本地纯开源模型（100% 离线免 Key）",
        "base_url": "http://127.0.0.1:11434/v1",
        "default_model": "qwen2.5:7b",
        "models": ["qwen2.5:7b", "llama3.1:8b", "deepseek-r1:7b"],
        "hint": "适合本地部署玩家：安装 Ollama 并拉取开源模型即可完全离线、零成本、无需任何 API Key 运行。",
    },
    "custom": {
        "name": "自定义 / 高校免费 API（OpenAI 兼容）",
        "base_url": "",
        "default_model": "",
        "models": [],
        "hint": "可自由填入高校免费大模型端点（如天大校园内部 API）或任意 OpenAI 兼容中转地址。",
    },
}

TTS_VOICES = [
    {"id": "en-GB-LibbyNeural", "label": "英音 · 拟人女声 (Libby · 温和自然)", "accent": "UK"},
    {"id": "en-GB-SoniaNeural", "label": "英音 · 播音女声 (Sonia · 雅思经典)", "accent": "UK"},
    {"id": "en-GB-RyanNeural", "label": "英音 · 播音男声 (Ryan · 雅思男声)", "accent": "UK"},
    {"id": "en-US-AvaNeural", "label": "美音 · 拟人女声 (Ava · 温暖表达)", "accent": "US"},
    {"id": "en-US-AndrewNeural", "label": "美音 · 拟人男声 (Andrew · 沉稳播客)", "accent": "US"},
    {"id": "en-US-EmmaNeural", "label": "美音 · 对话女声 (Emma · 清晰自然)", "accent": "US"},
    {"id": "en-US-BrianNeural", "label": "美音 · 对话男声 (Brian · 亲和自然)", "accent": "US"},
    {"id": "en-US-AriaNeural", "label": "美音 · 播音女声 (Aria · 六级经典)", "accent": "US"},
    {"id": "en-US-GuyNeural", "label": "美音 · 播音男声 (Guy · 新闻男声)", "accent": "US"},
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
    "asr_provider": os.getenv("ASR_PROVIDER", "auto"),
    "asr_base_url": os.getenv("ASR_BASE_URL", ""),
    "asr_api_key": os.getenv("ASR_API_KEY", ""),
    "tts_voice": os.getenv("DEFAULT_TTS_VOICE", "en-GB-LibbyNeural"),
    "user_discipline": "general",
    "custom_discipline_name": "",
    "theme": "paper",
}

ASR_PROVIDER_PRESETS = {
    "auto": {
        "name": "跟随主 AI 接口（DeepSeek 为纯文本模型，不含语音转写）",
        "base_url": "",
        "hint": "主接口为 Groq / 硅基流动 / 阿里云百炼 / Gemini 时自动复用；若主接口为 DeepSeek，可任选下方免费语音转写通道，或直接录音回放 + Win+H 语音输入后由 DeepSeek 评分。",
    },
    "siliconflow": {
        "name": "硅基流动 SenseVoiceSmall（国内直连 · 免费额度）",
        "base_url": "https://api.siliconflow.cn/v1",
        "hint": "国内免代理直连，FunAudioLLM/SenseVoiceSmall 语音转写极快且免费，前往 cloud.siliconflow.cn 获取 Key。",
    },
    "groq": {
        "name": "Groq Whisper-large-v3-turbo（极速高精度 · 免费额度）",
        "base_url": "https://api.groq.com/openai/v1",
        "hint": "英文发音识别准确度极高（Whisper v3 turbo），需海外网络或代理；前往 console.groq.com 获取免费 Key。",
    },
    "dashscope": {
        "name": "阿里云百炼 Qwen3-ASR（国内直连）",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "hint": "国内免代理直连，支持 qwen3-asr-flash / qwen-audio-turbo，前往 bailian.console.aliyun.com 获取 Key。",
    },
    "custom": {
        "name": "自定义 OpenAI 兼容语音转写接口",
        "base_url": "",
        "hint": "支持任意提供 /audio/transcriptions 接口的 OpenAI 兼容服务。",
    },
}

HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", "8765"))
