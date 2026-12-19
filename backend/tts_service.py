from __future__ import annotations

import asyncio
import hashlib
from pathlib import Path
import edge_tts

from .config import AUDIO_CACHE_DIR


def _rate_to_edge_str(rate: float) -> str:
    clamped = max(0.65, min(1.4, rate))
    pct = round((clamped - 1.0) * 100)
    return f"+{pct}%" if pct >= 0 else f"{pct}%"


async def synthesize_speech(text: str, voice: str = "en-GB-SoniaNeural", rate: float = 1.0) -> Path:
    clean_text = " ".join(text.strip().split())
    if not clean_text:
        raise ValueError("Empty text for TTS")

    rate_str = _rate_to_edge_str(rate)
    cache_key = hashlib.sha256(f"{voice}|{rate_str}|{clean_text}".encode("utf-8")).hexdigest()[:24]
    out_path = AUDIO_CACHE_DIR / f"{cache_key}.mp3"

    if out_path.exists() and out_path.stat().st_size > 256:
        return out_path

    tmp_path = AUDIO_CACHE_DIR / f"{cache_key}.tmp.mp3"
    communicate = edge_tts.Communicate(clean_text, voice=voice, rate=rate_str)
    try:
        await asyncio.wait_for(communicate.save(str(tmp_path)), timeout=8.0)
        tmp_path.replace(out_path)
    except Exception:
        try:
            if tmp_path.exists():
                tmp_path.unlink()
        except OSError:
            pass
        raise
    return out_path
