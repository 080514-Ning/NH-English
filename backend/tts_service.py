from __future__ import annotations

import asyncio
import hashlib
import json
import re
from pathlib import Path
from typing import Any

import edge_tts

from .config import AUDIO_CACHE_DIR

# Cache version bump so newly calibrated natural audio replaces old robotic/fast MP3s cleanly
TTS_ENGINE_VERSION = "v2_natural"

# Calibrate each Edge neural voice so 1.0x corresponds to a natural ~142 WPM listening pace
# (Measured empirically: Ava/Andrew/Emma/Brian/Guy speak 157-180 WPM at +0%, whereas
# official CET-6 is ~130-145 WPM and IELTS is ~142-158 WPM.)
VOICE_BASE_RATE_PCT: dict[str, int] = {
    "en-GB-LibbyNeural": 0,
    "en-GB-SoniaNeural": -2,
    "en-GB-RyanNeural": -6,
    "en-GB-HollieNeural": -2,
    "en-GB-OliverNeural": -6,
    "en-GB-MaisieNeural": 0,
    "en-GB-ThomasNeural": -4,
    "en-US-AvaNeural": -10,
    "en-US-AndrewNeural": -15,
    "en-US-EmmaNeural": -11,
    "en-US-BrianNeural": -11,
    "en-US-JennyNeural": -4,
    "en-US-AriaNeural": -5,
    "en-US-GuyNeural": -10,
    "en-AU-NatashaNeural": -4,
}

# Fallback voices if a requested voice hits transient Microsoft edge-tts error
VOICE_FALLBACKS: dict[str, str] = {
    "en-GB-LibbyNeural": "en-GB-SoniaNeural",
    "en-GB-SoniaNeural": "en-GB-LibbyNeural",
    "en-GB-RyanNeural": "en-GB-SoniaNeural",
    "en-US-AvaNeural": "en-US-JennyNeural",
    "en-US-AndrewNeural": "en-US-BrianNeural",
    "en-US-EmmaNeural": "en-US-AvaNeural",
    "en-US-BrianNeural": "en-US-GuyNeural",
    "en-US-AriaNeural": "en-US-AvaNeural",
    "en-US-GuyNeural": "en-US-AndrewNeural",
    "en-AU-NatashaNeural": "en-GB-LibbyNeural",
}

# Dialogue speaker voice palettes (female, male, third speaker)
DIALOGUE_PALETTE_US = ("en-US-AvaNeural", "en-US-AndrewNeural", "en-US-EmmaNeural")
DIALOGUE_PALETTE_UK = ("en-GB-LibbyNeural", "en-GB-RyanNeural", "en-GB-SoniaNeural")
DIALOGUE_PALETTE_AU = ("en-AU-NatashaNeural", "en-GB-RyanNeural", "en-GB-LibbyNeural")

_FEMALE_LABELS = {
    "w", "woman", "female", "girl", "mother", "mom", "wife", "sister",
    "receptionist", "librarian", "chloe", "sarah", "emma", "alice", "lisa",
    "claire", "anna", "emily", "maria", "sophie", "rachel", "susan", "amy",
    "hostess", "interviewer", "ms", "mrs", "miss",
}
_MALE_LABELS = {
    "m", "man", "male", "boy", "father", "dad", "husband", "brother",
    "liam", "daniel", "david", "john", "tom", "mark", "alex", "ben",
    "michael", "james", "peter", "sam", "jack", "chris", "paul", "kevin",
    "mr", "professor", "dr",
}

_SPEAKER_LINE_RE = re.compile(r"^\s*([A-Za-z][A-Za-z0-9 ._-]{0,18})\s*[:：]\s*(.+)$")

# Per-key single-flight locks so duplicate requests wait on one active synthesis instead of double-hitting Edge
_INFLIGHT_LOCKS: dict[str, asyncio.Lock] = {}
# Bound concurrent Edge TTS WebSockets to avoid Microsoft throttling
_EDGE_SEMAPHORE = asyncio.Semaphore(3)


def _get_lock(key: str) -> asyncio.Lock:
    lock = _INFLIGHT_LOCKS.get(key)
    if lock is None:
        if len(_INFLIGHT_LOCKS) > 512:
            # Prune unlocked entries
            for k in list(_INFLIGHT_LOCKS.keys()):
                if not _INFLIGHT_LOCKS[k].locked():
                    _INFLIGHT_LOCKS.pop(k, None)
        lock = asyncio.Lock()
        _INFLIGHT_LOCKS[key] = lock
    return lock


def _make_mp3_silence(duration_ms: int) -> bytes:
    """
    Pure-Python MPEG-2 Layer III silence frames matching Edge TTS exact format
    (24kHz, 48kbps, Mono -> 144 bytes per frame = 24ms per frame).
    Zero external ffmpeg/pydub dependency.
    """
    if duration_ms <= 0:
        return b""
    frame = bytes([0xFF, 0xF3, 0x64, 0xC4]) + (b"\x00" * 140)
    count = max(1, round(duration_ms / 24.0))
    return frame * count


def measure_mp3_duration_sec(data: bytes) -> float:
    """Accurately compute MP3 duration in seconds by walking MPEG frame headers."""
    pos = 0
    n = len(data)
    if n >= 10 and data[:3] == b"ID3":
        sz = (
            ((data[6] & 0x7F) << 21)
            | ((data[7] & 0x7F) << 14)
            | ((data[8] & 0x7F) << 7)
            | (data[9] & 0x7F)
        )
        pos = 10 + sz

    br_v1 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0)
    br_v2 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0)
    sr_v1 = (44100, 48000, 32000, 0)
    sr_v2 = (22050, 24000, 16000, 0)
    sr_v25 = (11025, 12000, 8000, 0)

    total_sec = 0.0
    frames = 0
    while pos + 4 <= n:
        if data[pos] == 0xFF and (data[pos + 1] & 0xE0) == 0xE0:
            b1, b2 = data[pos + 1], data[pos + 2]
            ver = (b1 >> 3) & 0x03
            layer = (b1 >> 1) & 0x03
            br_i = (b2 >> 4) & 0x0F
            sr_i = (b2 >> 2) & 0x03
            pad = (b2 >> 1) & 0x01
            if layer == 1 and ver != 1 and br_i not in (0, 15) and sr_i != 3:
                if ver == 3:
                    br = br_v1[br_i] * 1000
                    sr = sr_v1[sr_i]
                    spf = 1152
                    fsize = (144 * br) // sr + pad
                else:
                    br = br_v2[br_i] * 1000
                    sr = (sr_v2 if ver == 2 else sr_v25)[sr_i]
                    spf = 576
                    fsize = (72 * br) // sr + pad
                if fsize > 0 and pos + fsize <= n:
                    frames += 1
                    total_sec += spf / sr
                    pos += fsize
                    continue
        pos += 1

    if frames == 0:
        return round(n / 6000.0, 3)
    return round(total_sec, 3)


def _effective_rate_str(voice: str, rate: float) -> str:
    clamped = max(0.65, min(1.4, float(rate)))
    user_pct = round((clamped - 1.0) * 100)
    base_pct = VOICE_BASE_RATE_PCT.get(voice, -4)
    total_pct = max(-42, min(40, user_pct + base_pct))
    return f"+{total_pct}%" if total_pct >= 0 else f"{total_pct}%"


def _clean_spoken_text(text: str) -> str:
    s = str(text or "").strip()
    # Replace underscores used for cloze blanks or visual markers
    s = re.sub(r"_{2,}\(\d+\)_{2,}", " blank ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _parse_dialogue_turns(text: str, default_voice: str) -> list[tuple[str, str]] | None:
    """
    Detect multi-speaker scripts (e.g., 'W: ... / M: ...', 'Receptionist: ... / Student: ...').
    Returns a list of (voice, spoken_line) with speaker labels stripped so Edge TTS never reads 'W colon'.
    Returns None if the text is a regular monologue/passage.
    """
    raw_lines = [ln.strip() for ln in str(text or "").splitlines() if ln.strip()]
    if len(raw_lines) < 2:
        return None

    matched_turns: list[tuple[str, str]] = []
    speakers_seen: list[str] = []
    for ln in raw_lines:
        m = _SPEAKER_LINE_RE.match(ln)
        if m:
            spk = m.group(1).strip()
            body = _clean_spoken_text(m.group(2))
            if body:
                matched_turns.append((spk, body))
                if spk.lower() not in speakers_seen:
                    speakers_seen.append(spk.lower())
        elif matched_turns:
            # Continuation line for previous speaker
            prev_spk, prev_body = matched_turns[-1]
            extra = _clean_spoken_text(ln)
            if extra:
                matched_turns[-1] = (prev_spk, f"{prev_body} {extra}")

    # Require at least 2 turns and 2 distinct speakers (or explicit W:/M: labels)
    if len(matched_turns) < 2 or len(speakers_seen) < 2:
        return None

    if default_voice.startswith("en-GB"):
        palette = DIALOGUE_PALETTE_UK
    elif default_voice.startswith("en-AU"):
        palette = DIALOGUE_PALETTE_AU
    else:
        palette = DIALOGUE_PALETTE_US

    spk_voice_map: dict[str, str] = {}
    used_idx = 0
    for spk_low in speakers_seen:
        first_tok = spk_low.split()[0].rstrip(".")
        if first_tok in _FEMALE_LABELS:
            spk_voice_map[spk_low] = palette[0]
        elif first_tok in _MALE_LABELS:
            spk_voice_map[spk_low] = palette[1]
        else:
            # Assign distinct alternating voices
            assigned = [v for v in palette if v not in spk_voice_map.values()]
            if assigned:
                spk_voice_map[spk_low] = assigned[0]
            else:
                spk_voice_map[spk_low] = palette[used_idx % len(palette)]
        used_idx += 1

    # Ensure if two speakers accidentally got the same voice (e.g. 2 females), differentiate them
    if len(speakers_seen) >= 2 and len(set(spk_voice_map.values())) == 1:
        spk_voice_map[speakers_seen[1]] = palette[2] if palette[2] != spk_voice_map[speakers_seen[0]] else palette[1]

    return [(spk_voice_map[spk.lower()], body) for spk, body in matched_turns]


def _split_long_monologue(text: str, max_chars: int = 340) -> list[str]:
    """
    Split long monologues cleanly along paragraph / sentence boundaries into ~250-350 char chunks
    so multiple chunks can be synthesized concurrently (cutting wait time ~2.5x) and given subtle breathing pauses.
    """
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", str(text or "")) if p.strip()]
    if not paragraphs:
        return []

    chunks: list[str] = []
    for para in paragraphs:
        clean_p = _clean_spoken_text(para)
        if not clean_p:
            continue
        if len(clean_p) <= max_chars:
            chunks.append(clean_p)
            continue
        # Split by sentence endings while keeping decimals intact
        sents = re.split(r"(?<=[.!?])\s+(?=[A-Z\"'“])", clean_p)
        buf = ""
        for s in sents:
            s = s.strip()
            if not s:
                continue
            if buf and len(buf) + 1 + len(s) > max_chars:
                chunks.append(buf)
                buf = s
            else:
                buf = f"{buf} {s}".strip() if buf else s
        if buf:
            chunks.append(buf)
    return chunks


async def _synthesize_chunk_bytes(text: str, voice: str, rate: float, timeout_s: float = 16.0) -> bytes:
    """Synthesize a single clean text chunk to MP3 bytes with retry and voice fallback."""
    clean = _clean_spoken_text(text)
    if not clean:
        return b""

    voices_to_try = [voice]
    fb = VOICE_FALLBACKS.get(voice)
    if fb and fb not in voices_to_try:
        voices_to_try.append(fb)
    if "en-US-AvaNeural" not in voices_to_try:
        voices_to_try.append("en-US-AvaNeural")

    last_exc: Exception | None = None
    for v in voices_to_try:
        rate_str = _effective_rate_str(v, rate)
        for attempt in range(2):
            try:
                async with _EDGE_SEMAPHORE:
                    comm = edge_tts.Communicate(
                        clean,
                        voice=v,
                        rate=rate_str,
                        connect_timeout=10,
                        receive_timeout=25,
                    )
                    buf = bytearray()

                    async def _collect() -> None:
                        async for ch in comm.stream():
                            if ch["type"] == "audio" and ch.get("data"):
                                buf.extend(ch["data"])

                    await asyncio.wait_for(_collect(), timeout=timeout_s)
                    if len(buf) > 256:
                        return bytes(buf)
                    raise RuntimeError("Empty audio received from Edge TTS")
            except Exception as exc:
                last_exc = exc
                if attempt == 0:
                    await asyncio.sleep(0.35)
    raise RuntimeError(f"Edge TTS 合成失败：{last_exc}")


async def synthesize_speech(text: str, voice: str = "en-GB-LibbyNeural", rate: float = 1.0) -> Path:
    """
    Synthesize arbitrary text (short word/sentence OR full exam dialogue/passage) into a cached MP3.
    - Auto-detects multi-speaker dialogues (W:/M:, Receptionist:/Student:) and assigns distinct expressive voices.
    - Splits long passages into parallel chunks with natural breathing pauses so CET-6/IELTS scripts never timeout.
    """
    raw = str(text or "").strip()
    if not raw:
        raise ValueError("Empty text for TTS")

    rate_norm = round(max(0.65, min(1.4, float(rate))), 2)
    cache_key = hashlib.sha256(
        f"{TTS_ENGINE_VERSION}|{voice}|{rate_norm:.2f}|{raw}".encode("utf-8")
    ).hexdigest()[:24]
    out_path = AUDIO_CACHE_DIR / f"{cache_key}.mp3"

    if out_path.exists() and out_path.stat().st_size > 256:
        return out_path

    async with _get_lock(cache_key):
        if out_path.exists() and out_path.stat().st_size > 256:
            return out_path

        dialogue_turns = _parse_dialogue_turns(raw, voice)
        if dialogue_turns:
            tasks = [
                _synthesize_chunk_bytes(body, spk_voice, rate_norm, timeout_s=18.0)
                for spk_voice, body in dialogue_turns
            ]
            chunk_list = await asyncio.gather(*tasks)
            pause_bytes = _make_mp3_silence(380)
            merged = bytearray()
            for idx, b in enumerate(chunk_list):
                if not b:
                    continue
                if merged:
                    merged.extend(pause_bytes)
                merged.extend(b)
            audio_bytes = bytes(merged)
        else:
            chunks = _split_long_monologue(raw, max_chars=340)
            if len(chunks) <= 1:
                audio_bytes = await _synthesize_chunk_bytes(
                    chunks[0] if chunks else raw, voice, rate_norm, timeout_s=20.0
                )
            else:
                tasks = [
                    _synthesize_chunk_bytes(ch, voice, rate_norm, timeout_s=18.0)
                    for ch in chunks
                ]
                chunk_list = await asyncio.gather(*tasks)
                pause_bytes = _make_mp3_silence(280)
                merged = bytearray()
                for b in chunk_list:
                    if not b:
                        continue
                    if merged:
                        merged.extend(pause_bytes)
                    merged.extend(b)
                audio_bytes = bytes(merged)

        if len(audio_bytes) <= 256:
            raise RuntimeError("Empty audio generated")

        tmp_path = AUDIO_CACHE_DIR / f"{cache_key}.tmp.mp3"
        try:
            tmp_path.write_bytes(audio_bytes)
            tmp_path.replace(out_path)
        except Exception:
            try:
                if tmp_path.exists():
                    tmp_path.unlink()
            except OSError:
                pass
            raise
    return out_path


def _clean_question_for_speech(q_text: str, idx: int) -> str:
    s = _clean_spoken_text(q_text)
    s = re.sub(r"^(?:Q(?:uestion)?\s*)?\d+\s*[.):：、-]\s*", "", s, flags=re.I).strip()
    return f"Question {idx + 1}. {s}" if s else ""


def _pick_announcer_voice(base_voice: str, exam: str = "cet6") -> str:
    if base_voice.startswith("en-GB") or exam == "ielts":
        return "en-GB-SoniaNeural"
    if base_voice.startswith("en-AU"):
        return "en-AU-NatashaNeural"
    return "en-US-AriaNeural"


def _resolve_question_pause_ms(exam: str = "cet6", question_pause_ms: int | None = None) -> int:
    """
    Resolve official per-question answer pause duration in milliseconds:
    - CET-6 official standard: 13000 ms (13s, also supports compact 8000 ms preset)
    - IELTS: authentic IELTS does not read questions aloud at end; if manually enabled, use light 5000 ms default.
    """
    if question_pause_ms is not None:
        return max(2000, min(20000, int(question_pause_ms)))
    return 13000 if (exam or "cet6").lower() == "cet6" else 5000


async def synthesize_drill_listening(
    passage_text: str,
    questions: list[str] | None = None,
    voice: str = "en-US-AvaNeural",
    rate: float = 0.92,
    include_questions: bool = True,
    exam: str = "cet6",
    question_pause_ms: int | None = None,
) -> dict[str, Any]:
    """
    Synthesize & cache a full Exam Drill listening audio track.
    When include_questions=True (default for CET-6), appends the authentic announcer cue + each question
    with official thinking pauses (13s CET-6 official / 8s compact) so candidates practice authentic pacing.
    """
    raw = str(passage_text or "").strip()
    if not raw:
        raise ValueError("Empty passage text for drill TTS")

    q_list = [str(q or "").strip() for q in (questions or []) if str(q or "").strip()]
    use_qs = bool(include_questions and q_list)
    rate_norm = round(max(0.65, min(1.4, float(rate))), 2)
    q_pause_ms = _resolve_question_pause_ms(exam=exam, question_pause_ms=question_pause_ms)

    sig_obj = {
        "v": TTS_ENGINE_VERSION,
        "kind": "drill_v3_official",
        "voice": voice,
        "rate": rate_norm,
        "exam": exam,
        "include_questions": use_qs,
        "q_pause_ms": q_pause_ms if use_qs else 0,
        "text": raw,
        "questions": q_list if use_qs else [],
    }
    cache_key = "d_" + hashlib.sha256(
        json.dumps(sig_obj, ensure_ascii=False, sort_keys=True).encode("utf-8")
    ).hexdigest()[:22]

    mp3_path = AUDIO_CACHE_DIR / f"{cache_key}.mp3"
    meta_path = AUDIO_CACHE_DIR / f"{cache_key}.json"

    if mp3_path.exists() and mp3_path.stat().st_size > 256 and meta_path.exists():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            meta["cached"] = True
            return meta
        except Exception:
            pass

    async with _get_lock(cache_key):
        if mp3_path.exists() and mp3_path.stat().st_size > 256 and meta_path.exists():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                meta["cached"] = True
                return meta
            except Exception:
                pass

        # 1. Reuse synthesize_speech for the passage body (multi-speaker dialogue + parallel chunking + cache!)
        passage_path = await synthesize_speech(text=raw, voice=voice, rate=rate_norm)
        passage_bytes = passage_path.read_bytes()
        passage_dur = measure_mp3_duration_sec(passage_bytes)

        merged = bytearray(passage_bytes)
        cursor = passage_dur
        question_segments: list[dict[str, Any]] = []

        # 2. Append announcer lead-in + questions with natural exam pauses
        if use_qs:
            announcer_voice = _pick_announcer_voice(voice, exam=exam)
            if exam == "cet6":
                n_q = len(q_list)
                lead_text = (
                    f"Questions 1 to {n_q} are based on the recording you have just heard."
                    if n_q > 1
                    else "The following question is based on the recording you have just heard."
                )
            else:
                lead_text = "Now listen carefully to the following questions."

            spoken_qs = [_clean_question_for_speech(q, i) for i, q in enumerate(q_list)]
            q_tasks = [_synthesize_chunk_bytes(lead_text, announcer_voice, rate_norm, timeout_s=18.0)] + [
                _synthesize_chunk_bytes(sq, announcer_voice, rate_norm, timeout_s=18.0)
                for sq in spoken_qs
            ]
            q_chunks = await asyncio.gather(*q_tasks)

            lead_pause = _make_mp3_silence(1500)
            after_lead_pause = _make_mp3_silence(1200)
            between_q_pause = _make_mp3_silence(q_pause_ms)
            after_last_q_pause = _make_mp3_silence(q_pause_ms)

            merged.extend(lead_pause)
            cursor += measure_mp3_duration_sec(lead_pause)

            lead_bytes = q_chunks[0]
            if lead_bytes:
                merged.extend(lead_bytes)
                cursor += measure_mp3_duration_sec(lead_bytes)
                merged.extend(after_lead_pause)
                cursor += measure_mp3_duration_sec(after_lead_pause)

            for qi, qb in enumerate(q_chunks[1:]):
                if not qb:
                    continue
                if qi > 0:
                    merged.extend(between_q_pause)
                    cursor += measure_mp3_duration_sec(between_q_pause)
                q_dur = measure_mp3_duration_sec(qb)
                start_s = round(cursor, 3)
                end_s = round(cursor + q_dur, 3)
                question_segments.append(
                    {"qi": qi, "start": start_s, "end": end_s, "duration": round(q_dur, 3)}
                )
                merged.extend(qb)
                cursor += q_dur

            if question_segments and after_last_q_pause:
                merged.extend(after_last_q_pause)
                cursor += measure_mp3_duration_sec(after_last_q_pause)

        audio_bytes = bytes(merged)
        tmp_mp3 = AUDIO_CACHE_DIR / f"{cache_key}.tmp.mp3"
        tmp_mp3.write_bytes(audio_bytes)
        tmp_mp3.replace(mp3_path)

        meta = {
            "cache_key": cache_key,
            "audio_url": f"/api/tts/cache/{cache_key}.mp3",
            "voice": voice,
            "rate": rate_norm,
            "duration_sec": round(cursor, 3),
            "passage_end_sec": round(passage_dur, 3),
            "include_questions": use_qs,
            "question_segments": question_segments,
            "cached": False,
        }
        meta_path.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        return meta


async def synthesize_passage_bundle(
    sentences: list[str],
    voice: str = "en-GB-LibbyNeural",
    rate: float = 1.0,
    pause_ms: int = 340,
    questions: list[str] | None = None,
    exam: str = "cet6",
    question_pause_ms: int | None = None,
) -> dict[str, Any]:
    """
    Synthesize & permanently cache ONE unified full-passage MP3 plus exact per-sentence timestamps
    (and optional appended listening question timestamps!) so Step 01 Intensive Listening can play
    the whole passage seamlessly AND seek any single sentence or question in 0ms!
    """
    cleaned_sents = [str(s or "").strip() for s in sentences if str(s or "").strip()]
    if not cleaned_sents:
        raise ValueError("No sentences provided for passage TTS bundle")

    q_list = [str(q or "").strip() for q in (questions or []) if str(q or "").strip()]
    rate_norm = round(max(0.65, min(1.4, float(rate))), 2)
    q_pause_ms = _resolve_question_pause_ms(exam=exam, question_pause_ms=question_pause_ms)
    payload_sig = json.dumps({"s": cleaned_sents, "q": q_list, "exam": exam, "qp": q_pause_ms if q_list else 0}, ensure_ascii=False)
    bundle_key = "p_" + hashlib.sha256(
        f"{TTS_ENGINE_VERSION}|bundle4_official|{voice}|{rate_norm:.2f}|{pause_ms}|{payload_sig}".encode("utf-8")
    ).hexdigest()[:22]

    mp3_path = AUDIO_CACHE_DIR / f"{bundle_key}.mp3"
    meta_path = AUDIO_CACHE_DIR / f"{bundle_key}.json"

    if mp3_path.exists() and mp3_path.stat().st_size > 256 and meta_path.exists():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            meta["cached"] = True
            return meta
        except Exception:
            pass

    async with _get_lock(bundle_key):
        if mp3_path.exists() and mp3_path.stat().st_size > 256 and meta_path.exists():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                meta["cached"] = True
                return meta
            except Exception:
                pass

        # Detect if passage sentences are dialogue lines (e.g. "W: ..." / "M: ...")
        joined_for_detect = "\n".join(cleaned_sents)
        dialogue_turns = _parse_dialogue_turns(joined_for_detect, voice)
        if dialogue_turns and len(dialogue_turns) == len(cleaned_sents):
            synth_pairs = dialogue_turns
        else:
            synth_pairs = [(voice, _clean_spoken_text(s)) for s in cleaned_sents]

        announcer_voice = _pick_announcer_voice(voice, exam=exam)
        extra_pairs: list[tuple[str, str]] = []
        if q_list:
            lead = (
                f"Questions 1 to {len(q_list)} are based on the recording you have just heard."
                if exam == "cet6" and len(q_list) > 1
                else "Now listen to the following questions."
            )
            extra_pairs.append((announcer_voice, lead))
            for qi, q_txt in enumerate(q_list):
                extra_pairs.append((announcer_voice, _clean_question_for_speech(q_txt, qi)))

        all_bytes = await asyncio.gather(
            *[
                _synthesize_chunk_bytes(body, spk_voice, rate_norm, timeout_s=18.0)
                for spk_voice, body in (synth_pairs + extra_pairs)
            ]
        )
        sent_bytes_list = all_bytes[: len(synth_pairs)]
        q_all_bytes = all_bytes[len(synth_pairs) :]

        pause_bytes = _make_mp3_silence(pause_ms)
        pause_sec = measure_mp3_duration_sec(pause_bytes)

        merged = bytearray()
        segments: list[dict[str, Any]] = []
        cursor = 0.0
        for idx, b in enumerate(sent_bytes_list):
            if idx > 0 and pause_bytes:
                merged.extend(pause_bytes)
                cursor += pause_sec
            seg_dur = measure_mp3_duration_sec(b)
            start_s = round(cursor, 3)
            end_s = round(cursor + seg_dur, 3)
            segments.append({"idx": idx, "start": start_s, "end": end_s, "duration": round(seg_dur, 3)})
            merged.extend(b)
            cursor += seg_dur

        passage_end_sec = round(cursor, 3)
        question_segments: list[dict[str, Any]] = []
        if q_all_bytes:
            lead_pause = _make_mp3_silence(1500)
            after_lead = _make_mp3_silence(1200)
            between_q = _make_mp3_silence(q_pause_ms)
            after_last_q = _make_mp3_silence(q_pause_ms)
            merged.extend(lead_pause)
            cursor += measure_mp3_duration_sec(lead_pause)

            if q_all_bytes[0]:
                merged.extend(q_all_bytes[0])
                cursor += measure_mp3_duration_sec(q_all_bytes[0])
                merged.extend(after_lead)
                cursor += measure_mp3_duration_sec(after_lead)

            for qi, qb in enumerate(q_all_bytes[1:]):
                if not qb:
                    continue
                if qi > 0:
                    merged.extend(between_q)
                    cursor += measure_mp3_duration_sec(between_q)
                q_dur = measure_mp3_duration_sec(qb)
                start_s = round(cursor, 3)
                end_s = round(cursor + q_dur, 3)
                question_segments.append(
                    {"qi": qi, "start": start_s, "end": end_s, "duration": round(q_dur, 3)}
                )
                merged.extend(qb)
                cursor += q_dur

            if question_segments and after_last_q:
                merged.extend(after_last_q)
                cursor += measure_mp3_duration_sec(after_last_q)

        audio_bytes = bytes(merged)
        if len(audio_bytes) <= 256:
            raise RuntimeError("Empty passage bundle audio generated")

        tmp_mp3 = AUDIO_CACHE_DIR / f"{bundle_key}.tmp.mp3"
        tmp_mp3.write_bytes(audio_bytes)
        tmp_mp3.replace(mp3_path)

        meta = {
            "cache_key": bundle_key,
            "audio_url": f"/api/tts/cache/{bundle_key}.mp3",
            "voice": voice,
            "rate": rate_norm,
            "duration_sec": round(cursor, 3),
            "passage_end_sec": passage_end_sec,
            "segments": segments,
            "question_segments": question_segments,
            "cached": False,
        }
        meta_path.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        return meta


def resolve_cached_audio_path(cache_key: str) -> Path | None:
    """Safely resolve a cached MP3 path inside AUDIO_CACHE_DIR."""
    safe_key = re.sub(r"[^A-Za-z0-9_]", "", str(cache_key or ""))
    if not safe_key or safe_key != cache_key:
        return None
    path = AUDIO_CACHE_DIR / f"{safe_key}.mp3"
    if path.exists() and path.stat().st_size > 256:
        return path
    return None
