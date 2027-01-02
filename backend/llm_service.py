from __future__ import annotations

import asyncio
import base64
from datetime import date
from difflib import SequenceMatcher
from html import unescape
import json
import re
from typing import Any
from urllib.parse import quote
import httpx
from openai import APIConnectionError, APITimeoutError, AsyncOpenAI

from .cet6_archive_service import fetch_cet6_real_prompt, fetch_cet6_real_reading_drill
from .ielts_archive_service import fetch_ielts_real_prompt, fetch_ielts_real_reading_evidence
from .config import (
    PUBLIC_FREE_API_KEY,
    PUBLIC_FREE_BASE_URL,
    PUBLIC_FREE_DAILY_LIMIT,
    PUBLIC_FREE_LABEL,
    PUBLIC_FREE_MODEL,
)
from .database import get_settings
from .research_service import search_academic_sources

_PUBLIC_QUOTA_BUCKETS: dict[str, int] = {}


def get_public_free_status(user_space: str = "default") -> dict[str, Any]:
    enabled = bool(PUBLIC_FREE_API_KEY)
    today_key = f"{date.today().isoformat()}:{user_space}"
    used = _PUBLIC_QUOTA_BUCKETS.get(today_key, 0)
    return {
        "enabled": enabled,
        "label": PUBLIC_FREE_LABEL,
        "model": PUBLIC_FREE_MODEL,
        "daily_limit": PUBLIC_FREE_DAILY_LIMIT,
        "used_today": used,
        "remaining_today": max(0, PUBLIC_FREE_DAILY_LIMIT - used) if enabled else 0,
    }


def _consume_public_quota(user_space: str = "default") -> None:
    today_prefix = date.today().isoformat()
    # Prune stale date keys lightly
    for k in list(_PUBLIC_QUOTA_BUCKETS.keys()):
        if not k.startswith(today_prefix):
            _PUBLIC_QUOTA_BUCKETS.pop(k, None)
    key = f"{today_prefix}:{user_space}"
    used = _PUBLIC_QUOTA_BUCKETS.get(key, 0)
    if used >= PUBLIC_FREE_DAILY_LIMIT:
        raise RuntimeError(
            f"当前书房今日免费开源模型额度已达上限（{PUBLIC_FREE_DAILY_LIMIT} 次/天）。你可以在右上角【设置】切换为你自己的 API Key 继续无限使用。"
        )
    _PUBLIC_QUOTA_BUCKETS[key] = used + 1


def _repair_json_quotes(text: str) -> str:
    """Escape unescaped double quotes inside JSON string values (common in CJK LLM outputs)."""
    out: list[str] = []
    in_string = False
    escaped = False
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        if escaped:
            out.append(ch)
            escaped = False
            i += 1
            continue
        if ch == "\\":
            out.append(ch)
            escaped = True
            i += 1
            continue
        if ch == '"':
            if not in_string:
                in_string = True
                out.append(ch)
            else:
                j = i + 1
                while j < n and text[j] in " \t\r\n":
                    j += 1
                is_closing = False
                if j >= n or text[j] in ":}]":
                    is_closing = True
                elif text[j] == ",":
                    # Only treat `",` as closing if followed by newline or valid next JSON structure/key
                    k = j + 1
                    has_nl = False
                    while k < n and text[k] in " \t\r\n":
                        if text[k] == "\n":
                            has_nl = True
                        k += 1
                    if has_nl or k >= n or text[k] in "{[]}" or (text[k] == '"' and re.match(r'"[^"\n]{1,40}"\s*:', text[k : k + 50])):
                        is_closing = True
                if is_closing:
                    in_string = False
                    out.append(ch)
                else:
                    out.append('\\"')
            i += 1
            continue
        if in_string and ch == "\n":
            out.append("\\n")
            i += 1
            continue
        if in_string and ch == "\r":
            i += 1
            continue
        out.append(ch)
        i += 1
    return "".join(out)


async def _chat_json(
    client: AsyncOpenAI,
    model: str,
    messages: list[dict[str, str]],
    temperature: float = 0.35,
    max_tokens: int | None = None,
) -> dict[str, Any]:
    """Call LLM preferring native JSON mode when supported, with resilient fallback & quote repair."""
    model_low = (model or "").lower()
    is_reasoning = ("reasoner" in model_low) or ("deepseek-r1" in model_low) or (":r1" in model_low)
    kwargs: dict[str, Any] = {
        "model": model,
        "messages": messages,
    }
    if not is_reasoning:
        kwargs["temperature"] = temperature
    if max_tokens is not None:
        kwargs["max_tokens"] = max_tokens

    raw = ""
    if is_reasoning:
        resp = await client.chat.completions.create(**kwargs)
        raw = resp.choices[0].message.content or "{}"
    else:
        try:
            resp = await client.chat.completions.create(
                **kwargs, response_format={"type": "json_object"}
            )
            raw = resp.choices[0].message.content or "{}"
        except (APIConnectionError, APITimeoutError, httpx.TimeoutException):
            raise
        except Exception:
            # Provider does not support response_format=json_object; fall back cleanly
            resp = await client.chat.completions.create(**kwargs)
            raw = resp.choices[0].message.content or "{}"

    try:
        return _extract_json(raw)
    except json.JSONDecodeError:
        # One fast repair pass via LLM if output was severely malformed
        fix_kwargs: dict[str, Any] = {
            "model": model,
            "messages": [
                {
                    "role": "user",
                    "content": f"下面是一段格式有轻微语法错误的 JSON，请原封不动保留所有内容，只修复为严格合法的 JSON 并直接输出：\n{raw}",
                }
            ],
        }
        if not is_reasoning:
            fix_kwargs["temperature"] = 0
        fix_resp = await client.chat.completions.create(**fix_kwargs)
        return _extract_json(fix_resp.choices[0].message.content or "{}")


def _extract_json(raw: str) -> dict[str, Any]:
    text = re.sub(r"<think>.*?</think>", "", (raw or ""), flags=re.S).strip()
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.S)
    if fence:
        text = fence.group(1)
    else:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1 and end > start:
            text = text[start : end + 1]

    # Pass 1: strict standard parse
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass

    # Pass 2: strip trailing commas + allow control chars
    cleaned = re.sub(r",\s*([}\]])", r"\1", text)
    try:
        return json.loads(cleaned, strict=False)
    except json.JSONDecodeError:
        pass

    # Pass 3: repair unescaped internal double quotes & raw newlines inside strings
    repaired = _repair_json_quotes(cleaned)
    repaired = re.sub(r",\s*([}\]])", r"\1", repaired)
    return json.loads(repaired, strict=False)


def _is_campus_or_local_url(base_url: str) -> bool:
    low = (base_url or "").lower()
    return (
        ".edu.cn" in low
        or "127.0.0.1" in low
        or "localhost" in low
        or "://10." in low
        or "://192.168." in low
        or "://172." in low
    )


def _format_llm_network_error(exc: Exception, base_url: str) -> RuntimeError:
    if ".edu.cn" in base_url.lower():
        return RuntimeError(
            f"连接高校内网 API（{base_url}）超时或被拒。若你正在访问 Render 云端网页，海外云机房无法连通校园内网 API——请点击右上角【设置】切回「🆓 站内免费通道（Gemini Flash Lite）」或填入公网 API；若在本机（127.0.0.1:8765）使用，请确认电脑已连接校园网且未开启全局 TUN 代理拦截内网域名。"
        )
    return RuntimeError(f"连接 AI 接口（{base_url}）超时或网络不可达，请检查 Base URL、Key 或稍后重试：{exc}")


def _get_client_and_model(
    llm_override: dict[str, str] | None = None,
    fast_timeout: bool = False,
    user_space: str = "default",
    long_timeout: bool = False,
) -> tuple[AsyncOpenAI, str, str]:
    override = llm_override or {}
    settings = get_settings()
    req_provider = (override.get("provider") or "").strip().lower()
    req_base = (override.get("base_url") or "").strip()
    req_key = (override.get("api_key") or "").strip()
    req_model = (override.get("model") or "").strip()

    use_public_free = (
        req_provider == "public_free"
        or req_base == "__PUBLIC_FREE__"
        or (not req_key and not settings.get("llm_api_key", "").strip() and bool(PUBLIC_FREE_API_KEY))
    )

    if use_public_free:
        if not PUBLIC_FREE_API_KEY:
            raise RuntimeError(
                "站内公共免费开源模型通道尚未由站长开启（站长可在 Render 环境变量填入免费的硅基流动或 Groq API Key 立即开启）。你也可以点击右上角【设置】切换为自己的 DeepSeek / 阿里云百炼 / 本地 Ollama 开源模型。"
            )
        _consume_public_quota(user_space)
        timeout = 18.0 if fast_timeout else (85.0 if long_timeout else 45.0)
        client = AsyncOpenAI(
            api_key=PUBLIC_FREE_API_KEY,
            base_url=PUBLIC_FREE_BASE_URL,
            timeout=timeout,
            max_retries=0,
        )
        return client, PUBLIC_FREE_MODEL, PUBLIC_FREE_BASE_URL

    base_url = req_base or settings.get("llm_base_url", "").strip() or "https://api.deepseek.com"
    model = req_model or settings.get("llm_model", "").strip() or "deepseek-chat"
    api_key = req_key or settings.get("llm_api_key", "").strip()

    # Local Ollama open-source server requires no real API key
    if not api_key and ("11434" in base_url or req_provider == "ollama"):
        api_key = "ollama"

    if not api_key:
        raise RuntimeError(
            "尚未配置 AI API Key。请点击右上角【设置】选择「🆓 站内免费开源模型」（若站长已开启），或填入你自己的 DeepSeek / 硅基流动 / Groq / Ollama 接口。"
        )
    # Plain float timeout avoids httpx/httpx2 mismatch across Python/OpenAI SDK versions,
    # and keeps short tasks well under Render's 30s gateway limit to prevent raw 502 errors.
    is_campus = _is_campus_or_local_url(base_url)
    if is_campus:
        timeout = 24.0 if fast_timeout else 95.0
        # Force direct connection bypassing Windows/Clash system HTTP proxy for campus/local endpoints
        direct_http = httpx.AsyncClient(trust_env=False, timeout=timeout)
        client = AsyncOpenAI(
            api_key=api_key,
            base_url=base_url,
            timeout=timeout,
            max_retries=0,
            http_client=direct_http,
        )
    else:
        timeout = 16.0 if fast_timeout else (90.0 if long_timeout else 48.0)
        client = AsyncOpenAI(api_key=api_key, base_url=base_url, timeout=timeout, max_retries=0)
    return client, model, base_url


async def test_connection(llm_override: dict[str, str] | None = None) -> dict[str, Any]:
    client, model, base_url = _get_client_and_model(llm_override, fast_timeout=True)
    try:
        resp = await client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": "Reply with exactly: OK"}],
            max_tokens=10,
            temperature=0,
        )
        reply = (resp.choices[0].message.content or "").strip()
        return {"ok": True, "model": model, "reply": reply}
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


async def _free_public_translate_fallback(expression: str, context_sentence: str = "") -> dict[str, Any] | None:
    """Zero-key public fallback (Google Translate GTX -> Youdao Suggest -> MyMemory + Free Dictionary) so highlight lookup never dead-ends."""
    expr = expression.strip()
    if not expr:
        return None
    phonetic = ""
    meaning = ""
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    }
    async with httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers=headers) as client:
        # 1. Optional phonetic lookup for single words
        if " " not in expr and len(expr) <= 32:
            try:
                dr = await client.get(f"https://api.dictionaryapi.dev/api/v2/entries/en/{expr.lower()}")
                if dr.status_code == 200:
                    arr = dr.json()
                    if isinstance(arr, list) and arr:
                        phonetic = arr[0].get("phonetic") or ""
                        if not phonetic:
                            for ph in arr[0].get("phonetics") or []:
                                if ph.get("text"):
                                    phonetic = ph["text"]
                                    break
            except Exception:
                pass

        # 2. Tier 1: Google Translate public GTX endpoint (fast on Render US & handles multi-word phrases well)
        for client_tag in ("gtx", "dict-chrome-ex"):
            if meaning:
                break
            try:
                gr = await client.get(
                    "https://translate.googleapis.com/translate_a/single",
                    params={"client": client_tag, "sl": "en", "tl": "zh-CN", "dt": "t", "q": expr},
                )
                if gr.status_code == 200:
                    payload = gr.json()
                    if isinstance(payload, list) and payload and isinstance(payload[0], list):
                        parts = [seg[0] for seg in payload[0] if isinstance(seg, list) and seg and seg[0]]
                        meaning = "".join(parts).strip()
            except Exception:
                pass

        # 3. Tier 2: Youdao Suggest dictionary (fast in China & overseas for words/short collocations)
        if not meaning and len(expr.split()) <= 4:
            try:
                yr = await client.get(
                    "https://dict.youdao.com/suggest",
                    params={"num": "1", "ver": "3.0", "doctype": "json", "cache": "false", "le": "en", "q": expr},
                )
                if yr.status_code == 200:
                    entries = ((yr.json().get("data") or {}).get("entries") or [])
                    if entries and isinstance(entries[0], dict):
                        meaning = (entries[0].get("explain") or "").strip()
            except Exception:
                pass

        # 4. Tier 3: MyMemory free translation API (skip warning messages)
        if not meaning:
            try:
                tr = await client.get(
                    "https://api.mymemory.translated.net/get",
                    params={"q": expr, "langpair": "en|zh-CN"},
                )
                if tr.status_code == 200:
                    txt = ((tr.json().get("responseData") or {}).get("translatedText") or "").strip()
                    if txt and "MYMEMORY WARNING" not in txt.upper():
                        meaning = txt
            except Exception:
                pass

    if not meaning:
        return None
    return {
        "front": expr,
        "phonetic": phonetic,
        "back": f"{meaning}（基础词典兜底释义；开启公共免费通道或填入公网 AI Key 后可显示深度学术语境解析）",
        "tag": "Highlight",
        "context_sentence": context_sentence,
        "_is_fallback": True,
    }


_POS_ABBR = {
    "noun": "n.",
    "verb": "v.",
    "adjective": "adj.",
    "adverb": "adv.",
    "preposition": "prep.",
    "conjunction": "conj.",
    "pronoun": "pron.",
    "interjection": "interj.",
    "exclamation": "excl.",
    "determiner": "det.",
    "名词": "n.",
    "动词": "v.",
    "形容词": "adj.",
    "副词": "adv.",
    "介词": "prep.",
    "连词": "conj.",
}


def _clean_single_word(expr: str) -> str:
    cleaned = expr.strip().strip(".,;:!?\"'()[]{}“”‘’—–")
    if 2 <= len(cleaned) <= 36 and re.fullmatch(r"[A-Za-z]+(?:[-'][A-Za-z]+)*", cleaned):
        return cleaned
    return ""


def _abbr_pos(raw_pos: str) -> str:
    p = (raw_pos or "").strip().lower()
    if not p:
        return ""
    return _POS_ABBR.get(p, p if p.endswith(".") else f"{p}.")


_IRREGULAR_LEMMAS: dict[str, str] = {
    # High-frequency irregular verbs
    "was": "be", "were": "be", "been": "be", "am": "be", "is": "be", "are": "be",
    "had": "have", "has": "have", "did": "do", "does": "do", "done": "do",
    "went": "go", "gone": "go", "goes": "go",
    "began": "begin", "begun": "begin", "broke": "break", "broken": "break",
    "brought": "bring", "built": "build", "bought": "buy", "caught": "catch",
    "chose": "choose", "chosen": "choose", "came": "come", "dealt": "deal",
    "drew": "draw", "drawn": "draw", "drank": "drink", "drunk": "drink",
    "drove": "drive", "driven": "drive", "ate": "eat", "eaten": "eat",
    "fell": "fall", "fallen": "fall", "fed": "feed", "felt": "feel",
    "fought": "fight", "found": "find", "flew": "fly", "flown": "fly",
    "forbade": "forbid", "forbidden": "forbid", "forgot": "forget", "forgotten": "forget",
    "froze": "freeze", "frozen": "freeze", "got": "get", "gotten": "get",
    "gave": "give", "given": "give", "grew": "grow", "grown": "grow",
    "hung": "hang", "heard": "hear", "hid": "hide", "hidden": "hide",
    "held": "hold", "kept": "keep", "knew": "know", "known": "know",
    "laid": "lay", "led": "lead", "left": "leave", "lent": "lend",
    "lay": "lie", "lain": "lie", "lit": "light", "lost": "lose",
    "made": "make", "meant": "mean", "met": "meet", "paid": "pay",
    "proven": "prove", "ran": "run", "rose": "rise", "risen": "rise",
    "said": "say", "saw": "see", "seen": "see", "sought": "seek",
    "sold": "sell", "sent": "send", "shook": "shake", "shaken": "shake",
    "shone": "shine", "shot": "shoot", "shown": "show", "shrank": "shrink",
    "shrunk": "shrink", "sang": "sing", "sung": "sing", "sank": "sink",
    "sunk": "sink", "sat": "sit", "slept": "sleep", "slid": "slide",
    "spoke": "speak", "spoken": "speak", "spent": "spend", "spun": "spin",
    "sprang": "spring", "sprung": "spring", "stood": "stand", "stole": "steal",
    "stolen": "steal", "stuck": "stick", "stung": "sting", "struck": "strike",
    "strove": "strive", "striven": "strive", "swore": "swear", "sworn": "swear",
    "swept": "sweep", "swam": "swim", "swum": "swim", "swung": "swing",
    "took": "take", "taken": "take", "taught": "teach", "tore": "tear",
    "torn": "tear", "told": "tell", "thought": "think", "threw": "throw",
    "thrown": "throw", "understood": "understand", "undertook": "undertake",
    "undertaken": "undertake", "underwent": "undergo", "undergone": "undergo",
    "woke": "wake", "woken": "wake", "wore": "wear", "worn": "wear",
    "wove": "weave", "woven": "weave", "wept": "weep", "won": "win",
    "withdrew": "withdraw", "withdrawn": "withdraw", "withstood": "withstand",
    "wrote": "write", "written": "write", "arose": "arise", "arisen": "arise",
    "bore": "bear", "borne": "bear", "bound": "bind", "bled": "bleed",
    "blew": "blow", "blown": "blow", "bred": "breed", "clung": "cling",
    "crept": "creep", "dug": "dig", "fled": "flee", "flung": "fling",
    "forgave": "forgive", "forgiven": "forgive", "ground": "grind",
    "knelt": "kneel", "leapt": "leap", "mistook": "mistake", "mistaken": "mistake",
    "overcame": "overcome", "overtook": "overtake", "overtaken": "overtake",
    "rode": "ride", "ridden": "ride", "rang": "ring", "rung": "ring",
    "sowed": "sow", "sown": "sow", "sped": "speed", "spilt": "spill",
    "strode": "stride", "swelled": "swell", "swollen": "swell",
    "trod": "tread", "trodden": "tread", "upheld": "uphold", "wound": "wind",
    # Academic & irregular plurals / comparatives
    "phenomena": "phenomenon", "criteria": "criterion", "analyses": "analysis",
    "crises": "crisis", "theses": "thesis", "hypotheses": "hypothesis",
    "bases": "basis", "diagnoses": "diagnosis", "syntheses": "synthesis",
    "stimuli": "stimulus", "foci": "focus", "nuclei": "nucleus",
    "radii": "radius", "fungi": "fungus", "alumni": "alumnus",
    "indices": "index", "matrices": "matrix", "appendices": "appendix",
    "data": "datum", "media": "medium", "bacteria": "bacterium",
    "strata": "stratum", "curricula": "curriculum", "memoranda": "memorandum",
    "children": "child", "men": "man", "women": "woman", "feet": "foot",
    "teeth": "tooth", "geese": "goose", "mice": "mouse", "oxen": "ox",
    "better": "good", "best": "good", "worse": "bad", "worst": "bad",
    "further": "far", "furthest": "far", "farther": "far", "farthest": "far",
    "less": "little", "least": "little", "elder": "old", "eldest": "old",
}

_KEEP_AS_OWN_LEMMA: set[str] = {
    "evening", "morning", "building", "nothing", "something", "everything", "anything",
    "during", "spring", "string", "thing", "king", "ring", "wing", "sing", "bring",
    "ceiling", "feeling", "meaning", "hearing", "lighting", "painting", "wedding",
    "meeting", "reading", "writing", "speaking", "listening", "finding", "setting",
    "clothing", "housing", "funding", "marketing", "engineering", "accounting",
    "interesting", "amazing", "exciting", "surprising", "promising", "encouraging",
    "challenging", "demanding", "overwhelming", "outstanding", "leading", "existing",
    "remaining", "following", "underlying", "ongoing", "upcoming", "willing", "unwilling",
    "boring", "tiring", "confusing", "worrying", "annoying", "shocking", "embarrassing",
    "frightening", "disappointing", "satisfying", "relaxing", "convincing", "rewarding",
    "appealing", "striking", "compelling", "lasting", "missing",
    "species", "series", "news", "means", "ethics", "economics", "politics", "physics",
    "mathematics", "statistics", "genetics", "linguistics", "athletics", "classics",
    "dynamics", "mechanics", "electronics", "optics", "acoustics", "aerodynamics",
    "always", "perhaps", "besides", "towards", "afterwards", "upwards", "downwards",
    "nowadays", "nevertheless", "nonetheless", "whereas", "across", "less", "unless",
    "process", "progress", "success", "access", "excess", "stress", "press", "address",
    "business", "witness", "fitness", "illness", "awareness", "happiness", "weakness",
    "focus", "status", "campus", "virus", "plus", "thus", "various", "serious", "obvious",
    "previous", "conscious", "continuous", "curious", "generous", "numerous", "famous",
    "nervous", "precious", "cautious", "anxious", "ambitious", "enormous", "tremendous",
    "basis", "crisis", "analysis", "thesis", "hypothesis", "emphasis", "diagnosis",
    "hundred", "sacred", "naked", "wicked", "beloved", "alleged", "advanced", "balanced",
    "complicated", "sophisticated", "dedicated", "educated", "interested", "excited",
    "surprised", "confused", "tired", "bored", "worried", "pleased", "satisfied",
    "crowded", "detailed", "limited", "related", "united", "fixed", "mixed",
}


def _infer_lemma_candidates(w_low: str) -> list[str]:
    """Return ranked English base-form (lemma) candidates for an inflected single word."""
    w = (w_low or "").strip().lower()
    if len(w) < 3 or "-" in w or "'" in w:
        return []
    if w in _KEEP_AS_OWN_LEMMA:
        return []
    if w in _IRREGULAR_LEMMAS:
        return [_IRREGULAR_LEMMAS[w]]

    cands: list[str] = []

    def _add(c: str) -> None:
        c = c.strip().lower()
        if len(c) >= 2 and c != w and c not in cands:
            cands.append(c)

    # 1. Plural / 3rd-person singular (-ies, -ves, -es, -s)
    if w.endswith("ies") and len(w) > 4:
        _add(w[:-3] + "y")
    elif w.endswith("ves") and len(w) > 4:
        _add(w[:-3] + "f")
        _add(w[:-3] + "fe")
    elif w.endswith(("ches", "shes", "xes", "zes", "sses", "oes")) and len(w) > 4:
        _add(w[:-2])
    elif w.endswith("s") and not w.endswith(("ss", "us", "is", "ous", "ness", "less")) and len(w) > 3:
        _add(w[:-1])

    # 2. Past tense / past participle (-ied, -ed)
    if w.endswith("ied") and len(w) > 4:
        _add(w[:-3] + "y")
    elif w.endswith("ed") and len(w) > 4:
        stem = w[:-2]
        # Doubled final consonant: stopped -> stop, dimmed -> dim, preferred -> prefer
        if len(stem) >= 3 and stem[-1] == stem[-2] and stem[-1] not in "aeioulsz":
            _add(stem[:-1])
        # Try keeping 'e' (observed -> observe, curated -> curate) and plain strip (treated -> treat)
        if stem.endswith(("c", "g", "v", "z", "s", "t", "d", "l", "n", "r", "m", "p", "k")):
            _add(w[:-1])  # strip only 'd' -> ends in 'e'
        _add(stem)

    # 3. Present participle / gerund (-ying, -ing)
    if w.endswith("ying") and len(w) > 5:
        _add(w[:-4] + "ie")
        _add(w[:-3])
    elif w.endswith("ing") and len(w) > 5:
        stem = w[:-3]
        if len(stem) >= 3 and stem[-1] == stem[-2] and stem[-1] not in "aeioulsz":
            _add(stem[:-1])
        _add(stem + "e")  # navigating -> navigate, making -> make
        _add(stem)        # weakening -> weaken, shielding -> shield

    # 4. Comparative / superlative (-ier, -iest, -est)
    if w.endswith("ier") and len(w) > 4:
        _add(w[:-3] + "y")
    elif w.endswith("iest") and len(w) > 5:
        _add(w[:-4] + "y")
    elif w.endswith("est") and len(w) > 5 and not w.endswith(("rest", "test", "vest", "gest", "nest", "west")):
        stem = w[:-3]
        if len(stem) >= 3 and stem[-1] == stem[-2]:
            _add(stem[:-1])
        _add(stem + "e")
        _add(stem)

    return cands[:3]


async def _fetch_dict_bundle(client: httpx.AsyncClient, w_low: str) -> dict[str, Any]:
    """Fetch Google Dictionary + Free Dictionary API + Youdao Suggest concurrently for one word."""
    async def fetch_google_dict() -> dict[str, Any]:
        try:
            r = await client.get(
                "https://translate.googleapis.com/translate_a/single",
                params=[
                    ("client", "gtx"),
                    ("sl", "en"),
                    ("tl", "zh-CN"),
                    ("dj", "1"),
                    ("dt", "t"),
                    ("dt", "bd"),
                    ("dt", "md"),
                    ("q", w_low),
                ],
            )
            if r.status_code == 200 and r.text.strip().startswith("{"):
                return r.json()
        except Exception:
            pass
        return {}

    async def fetch_free_dict() -> dict[str, Any]:
        try:
            r = await client.get(f"https://api.dictionaryapi.dev/api/v2/entries/en/{w_low}")
            if r.status_code == 200:
                arr = r.json()
                if isinstance(arr, list) and arr and isinstance(arr[0], dict):
                    return arr[0]
        except Exception:
            pass
        return {}

    async def fetch_youdao() -> str:
        try:
            r = await client.get(
                "https://dict.youdao.com/suggest",
                params={"num": "2", "ver": "3.0", "doctype": "json", "cache": "false", "le": "en", "q": w_low},
            )
            if r.status_code == 200:
                entries = (r.json().get("data") or {}).get("entries") or []
                for item in entries:
                    if isinstance(item, dict) and (item.get("entry") or "").strip().lower() == w_low:
                        return (item.get("explain") or "").strip()
                if entries and isinstance(entries[0], dict):
                    return (entries[0].get("explain") or "").strip()
        except Exception:
            pass
        return ""

    g_data, f_data, y_explain = await asyncio.gather(
        fetch_google_dict(), fetch_free_dict(), fetch_youdao()
    )
    return _parse_dict_bundle(w_low, g_data, f_data, y_explain)


def _parse_dict_bundle(
    w_low: str,
    g_data: dict[str, Any],
    f_data: dict[str, Any],
    y_explain: str,
) -> dict[str, Any]:
    phonetic = (f_data.get("phonetic") or "").strip()
    if not phonetic:
        for ph in f_data.get("phonetics") or []:
            if isinstance(ph, dict) and ph.get("text"):
                phonetic = str(ph["text"]).strip()
                break

    cn_parts: list[str] = []
    if isinstance(g_data.get("dict"), list) and g_data["dict"]:
        for entry in g_data["dict"][:3]:
            if not isinstance(entry, dict):
                continue
            pos = _abbr_pos(entry.get("pos") or "")
            terms = [str(t).strip() for t in (entry.get("terms") or [])[:4] if str(t).strip()]
            if terms:
                cn_parts.append(f"{pos} {'；'.join(terms)}".strip())
    cn_line = "  |  ".join(cn_parts).strip()
    if not cn_line and y_explain:
        cn_line = y_explain
    if not cn_line and isinstance(g_data.get("sentences"), list):
        segs = [str(s.get("trans") or "").strip() for s in g_data["sentences"] if isinstance(s, dict)]
        cand = "".join(segs).strip()
        if cand and cand.lower() != w_low:
            cn_line = cand

    en_defs: list[str] = []
    dict_label = "权威词典"
    if isinstance(g_data.get("definitions"), list) and g_data["definitions"]:
        dict_label = "牛津 / 谷歌词典"
        for dgrp in g_data["definitions"][:2]:
            if not isinstance(dgrp, dict):
                continue
            pos = _abbr_pos(dgrp.get("pos") or "")
            entries = dgrp.get("entry") or []
            if entries and isinstance(entries[0], dict) and entries[0].get("gloss"):
                gloss = str(entries[0]["gloss"]).strip()
                en_defs.append(f"{pos} {gloss}".strip())
    if not en_defs and isinstance(f_data.get("meanings"), list):
        dict_label = "权威英汉双解词典"
        for m in f_data["meanings"][:2]:
            if not isinstance(m, dict):
                continue
            pos = _abbr_pos(m.get("partOfSpeech") or "")
            defs = m.get("definitions") or []
            if defs and isinstance(defs[0], dict) and defs[0].get("definition"):
                gloss = str(defs[0]["definition"]).strip()
                en_defs.append(f"{pos} {gloss}".strip())

    has_headword = bool(
        (f_data.get("word") and str(f_data.get("word")).strip().lower() == w_low)
        or (isinstance(g_data.get("dict"), list) and g_data["dict"])
        or (isinstance(g_data.get("definitions"), list) and g_data["definitions"])
    )

    # Check if FreeDict / Google explicitly labels this entry as an inflected form ("plural of", "past tense of", etc.)
    inflection_gloss_hit = False
    for gtxt in en_defs:
        if re.search(r"\b(plural|past tense|past participle|present participle|third-person singular|comparative|superlative)\s+of\b", gtxt, re.I):
            inflection_gloss_hit = True
            break

    example = ""
    if isinstance(f_data.get("meanings"), list):
        for m in f_data["meanings"]:
            for d in (m.get("definitions") or []):
                if isinstance(d, dict) and d.get("example"):
                    example = str(d["example"]).strip()
                    break
            if example:
                break

    return {
        "word": w_low,
        "phonetic": phonetic,
        "cn_line": cn_line,
        "en_defs": en_defs,
        "dict_label": dict_label,
        "has_headword": has_headword,
        "inflection_gloss_hit": inflection_gloss_hit,
        "example": example,
    }


async def _lookup_single_word_authoritative(word: str, context_sentence: str = "") -> dict[str, Any] | None:
    """
    Authoritative Oxford-style dictionary lookup for single English words with automatic lemmatization:
    When the selected word is an inflected form (e.g. atrophies -> atrophy, treated -> treat,
    navigating -> navigate), automatically prioritizes the base lemma's authoritative bilingual entry
    and returns lemma/original_form metadata so saving to flashcards defaults to the base form.
    """
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    }
    w_low = word.lower()
    lemma_cands = _infer_lemma_candidates(w_low)

    async with httpx.AsyncClient(timeout=5.5, follow_redirects=True, headers=headers) as client:
        tasks = [_fetch_dict_bundle(client, w_low)]
        for cand in lemma_cands[:2]:
            tasks.append(_fetch_dict_bundle(client, cand))
        bundles = await asyncio.gather(*tasks)

    orig_bundle = bundles[0]
    cand_bundles = bundles[1:]

    chosen = orig_bundle
    resolved_lemma = ""
    for cb in cand_bundles:
        # Prefer a verified headword lemma with authoritative CN + EN/POS defs
        if cb["cn_line"] and cb["has_headword"] and (cb["en_defs"] or cb["phonetic"]):
            # Confirm we should promote to lemma (irregular table hit, inflected gloss, or regular inflection)
            is_irregular = w_low in _IRREGULAR_LEMMAS
            if is_irregular or orig_bundle["inflection_gloss_hit"] or not orig_bundle["has_headword"] or w_low.endswith(("ies", "ied", "ed", "ing", "s", "es", "ier", "iest", "est")):
                chosen = cb
                resolved_lemma = cb["word"]
                break

    if not chosen["cn_line"]:
        # Fall back to any candidate that at least has cn_line
        for cb in cand_bundles:
            if cb["cn_line"] and cb["has_headword"]:
                chosen = cb
                resolved_lemma = cb["word"]
                break
    if not chosen["cn_line"]:
        return None

    back_lines = [chosen["cn_line"]]
    if chosen["en_defs"]:
        back_lines.append("【权威英解】" + " / ".join(chosen["en_defs"][:2]))

    ctx = context_sentence.strip() or chosen["example"]
    front_word = resolved_lemma if resolved_lemma else word
    return {
        "front": front_word,
        "lemma": resolved_lemma or front_word.lower(),
        "original_form": word if (resolved_lemma and resolved_lemma.lower() != w_low) else "",
        "phonetic": chosen["phonetic"],
        "back": "\n".join(back_lines),
        "tag": "Vocabulary",
        "context_sentence": ctx,
        "dict_source": chosen["dict_label"],
        "_is_fallback": False,
    }


async def explain_selected_expression(
    expression: str,
    context_sentence: str = "",
    discipline: str = "General Academic",
    llm_override: dict[str, str] | None = None,
    mode: str = "auto",
) -> dict[str, Any]:
    """
    Tiered explanation engine with explicit mode control:
    - mode="dict": strictly free authoritative dictionary + automatic lemmatization (ZERO AI quota).
    - mode="ai": force contextual LLM deep explanation with lemma normalization + word root + cognate family.
    - mode="auto": single English word -> authoritative dictionary first; phrases/sentences -> contextual AI.
    """
    resolved_mode = mode if mode in ("dict", "ai", "auto") else "auto"
    single_word = _clean_single_word(expression)

    if resolved_mode == "dict":
        if single_word:
            auth = await _lookup_single_word_authoritative(single_word, context_sentence)
            if auth:
                auth["ai_used"] = False
                return auth
        fb = await _free_public_translate_fallback(expression, context_sentence)
        if fb:
            raw_back = str(fb.get("back") or "")
            clean_back = raw_back.split("（基础词典兜底释义")[0].strip() or raw_back
            return {
                "front": fb.get("front") or expression.strip(),
                "phonetic": fb.get("phonetic") or "",
                "back": clean_back,
                "tag": "Vocabulary" if single_word else "Highlight",
                "context_sentence": context_sentence.strip() or fb.get("context_sentence") or "",
                "dict_source": "免费英汉词典",
                "ai_used": False,
                "_is_fallback": False,
            }
        return {
            "front": expression.strip(),
            "phonetic": "",
            "back": "免费词典暂未命中该表达，可点击「✦ AI 分析」结合原句深度解析，或手动编辑入卡。",
            "tag": "Highlight",
            "context_sentence": context_sentence.strip(),
            "dict_source": "免费词典",
            "ai_used": False,
            "_is_fallback": True,
        }

    if resolved_mode == "auto" and single_word:
        auth = await _lookup_single_word_authoritative(single_word, context_sentence)
        if auth:
            auth["ai_used"] = False
            return auth

    try:
        client, model, base_url = _get_client_and_model(llm_override, fast_timeout=True)
    except RuntimeError:
        fb = await _free_public_translate_fallback(expression, context_sentence)
        if fb:
            fb["ai_used"] = False
            fb["dict_source"] = "免费词典兜底"
            return fb
        raise

    prompt = f"""你是六级、雅思 7.5+ 与学术英语导师。学习者在精读文章（领域：{discipline}）时手动划选了以下表达，请结合所在原句给出简洁精准的记忆卡片释义，并补充词根拆解与同根词家族以便举一反三。
选中表达：{expression}
所在原句：{context_sentence}

严格要求：
1. 若选中表达为单个英文词的变形（如过去式、复数、第三人称单数、现在分词、比较级等，如 atrophies / treated / navigating），front 必须填写其**单词原型**（如 atrophy / treat / navigate），并在 original_form 填写原文变形；若本身已是原型或为多词短语，front 填规范整理后的表达，original_form 留空 ""。
2. 针对该词（或短语中的核心词）给出 2~4 个高频同根词/词族（cognates，如动词/名词/形容词/反义派生词），帮助举一反三。
3. 严格返回合法 JSON，字符串值内部严禁出现英文半角双引号 "，如需引号请一律使用单引号 ' 或中文「」。

输出 JSON 格式：
{{
  "front": "单词原型或规范整理后的英文表达",
  "original_form": "若 front 还原为原型则填原文变形，否则留空",
  "phonetic": "front 对应的音标（单词或短搭配可给，长片段留空）",
  "back": "精准中文释义（结合本句语境）｜雅思或学术写作地道用法简注（40字以内）",
  "word_root": "简明词根词缀拆解（如 a-(无) + troph-(滋养) → 萎缩；若无明显词根可留空）",
  "cognates": [
    {{"word": "同根词1", "pos": "n./v./adj./adv.", "zh": "简明中文释义"}},
    {{"word": "同根词2", "pos": "n./v./adj./adv.", "zh": "简明中文释义"}}
  ],
  "tag": "IELTS / CET-6 / Academic / Collocation 中选一个",
  "context_sentence": "原句"
}}"""
    try:
        data = await _chat_json(
            client,
            model,
            messages=[
                {"role": "system", "content": "You are a precise CET-6/IELTS vocabulary & etymology coach. Always return valid JSON."},
                {"role": "user", "content": prompt},
            ],
            temperature=0.2,
        )
        front_val = str(data.get("front") or expression.strip()).strip()
        orig_val = str(data.get("original_form") or "").strip()
        if orig_val.lower() == front_val.lower():
            orig_val = ""
        elif single_word and front_val.lower() != single_word.lower() and not orig_val:
            orig_val = single_word
        raw_cognates = data.get("cognates") if isinstance(data.get("cognates"), list) else []
        clean_cognates: list[dict[str, str]] = []
        for c in raw_cognates[:5]:
            if not isinstance(c, dict):
                continue
            cw = str(c.get("word") or "").strip()
            cz = str(c.get("zh") or "").strip()
            cp = str(c.get("pos") or "").strip()
            if cw and cz and cw.lower() != front_val.lower():
                clean_cognates.append({"word": cw, "pos": cp, "zh": cz})
        return {
            "front": front_val,
            "lemma": front_val.lower() if single_word else "",
            "original_form": orig_val,
            "phonetic": str(data.get("phonetic") or "").strip(),
            "back": str(data.get("back") or "").strip(),
            "word_root": str(data.get("word_root") or "").strip(),
            "cognates": clean_cognates,
            "tag": str(data.get("tag") or "Highlight").strip(),
            "context_sentence": str(data.get("context_sentence") or context_sentence).strip(),
            "dict_source": "AI 语境深析",
            "ai_used": True,
            "_is_fallback": False,
        }
    except Exception as exc:
        fb = await _free_public_translate_fallback(expression, context_sentence)
        if fb:
            fb["_is_fallback"] = True
            fb["ai_used"] = False
            fb["dict_source"] = "免费词典兜底"
            if ".edu.cn" in base_url.lower():
                fb["back"] = fb["back"].replace(
                    "基础词典兜底释义；配置公网 AI API 后可显示深度语境与学术搭配",
                    "基础兜底释义｜提示：Render 云端无法连高校内网 API，建议云端改填 DeepSeek/硅基流动/百炼",
                )
            return fb
        raise _format_llm_network_error(exc, base_url) from exc


async def deconstruct_sentence(
    sentence: str,
    discipline: str = "General Academic",
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    client, model, base_url = _get_client_and_model(llm_override, fast_timeout=True)
    prompt = f"""你是专注六级、雅思 7.5+ 与学术英语的精读导师。请对下面这句英文进行**深度精读拆解**（所属学科语境：{discipline}），在基础译文与主干之外，深入讲透长难句修饰层级、地道词伙与听力连读弱读细节。
句子："{sentence}"

请严格输出合法 JSON（不要多余解释），字段如下：
{{
  "zh": "信达雅的精准中文精译（保留原文逻辑重音）",
  "core": "提炼出的英语句子主干（主谓宾/主系表）+ 括号内简短中文核义",
  "grammar": "深度句法与语篇剖析：逐层点明从句类型、非谓语/插入语/倒装修饰关系与高频考点表达，45~95字",
  "linking": "在原句上用 / 标出意群停顿、用 _ 标出典型辅元连读（如 ride_a），并在末尾附 1 句弱读/重音听辨提醒",
  "cloze_words": ["适合听写挖空的2~3个实词（必须是原句中出现的单词）"],
  "key_expressions": [
    {{
      "front": "值得积累的词汇或学术搭配",
      "back": "精准中文释义 + 雅思/学术用法简注",
      "phonetic": "音标（可选）",
      "tag": "IELTS / CET-6 / Academic"
    }}
  ]
}}"""
    try:
        resp = await client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.25,
        )
        return _extract_json(resp.choices[0].message.content or "{}")
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


async def grade_writing(
    passage_title: str,
    prompt_text: str,
    user_text: str,
    discipline: str = "General Academic",
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    client, model, base_url = _get_client_and_model(llm_override)
    sys_prompt = (
        "你是一位严苛、克制、拒绝敷衍夸奖的雅思前考官兼英文学术期刊编辑。"
        "你最擅长揪出中国大学生的 Chinglish（中式直译、搭配不地道、逻辑断层），并给出可直接迁移到六级、雅思写作和英文论文里的精准升级。"
    )
    user_prompt = f"""阅读文章主题：{passage_title}（领域：{discipline}）
微写作/复述题目：{prompt_text}
学习者英文输出：
\"\"\"{user_text}\"\"\"

请严格返回合法 JSON，不要输出任何额外文字：
{{
  "estimated_band": "预估雅思等效分段，如 6.0 / 6.5 / 7.0 / 7.5",
  "overall_comment": "2~3句直白精准的总评：先肯定做得好的1点，再一针见血指出最该改的1~2个核心问题",
  "chinglish_fixes": [
    {{
      "original": "原文中不够地道或有语法/搭配问题的片段",
      "improved": "地道替换表达",
      "reason": "为什么这样改更符合英文母语或学术习惯（简明扼要）"
    }}
  ],
  "rewrites": {{
    "natural": "自然流畅版（适合口语复述与日常沟通，保留学习者原意）",
    "ielts": "雅思 7.5+ 高分版（词汇精准、句式多样、衔接自然）",
    "academic": "学术论文级改写（客观克制、名词化与正式学术动词得当）"
  }},
  "upgrade_pairs": [
    {{
      "original_chinglish": "学习者原文中不够地道或偏平庸的表达片段（2~4组）",
      "upgraded_expr": "三档改写中对应的地道高分升级表达",
      "explanation": "简明中文说明为何这样升级更地道（20~45字）",
      "context_sentence": "包含该升级表达的一句完整英文例句（优先摘自上方三档改写）"
    }}
  ],
  "recommended_cards": [
    {{
      "front": "值得存入记忆卡片的升级短语/句型",
      "back": "中文释义 + 适用场景（雅思写作/学术论文）",
      "context_sentence": "包含该表达的一句例句"
    }}
  ]
}}"""
    try:
        data = await _chat_json(
            client,
            model,
            messages=[
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.3,
        )
        # Normalize structured upgrade_pairs defensively so frontend fields always align
        raw_pairs = data.get("upgrade_pairs") or []
        clean_pairs: list[dict[str, str]] = []
        if isinstance(raw_pairs, list):
            for p in raw_pairs[:4]:
                if not isinstance(p, dict):
                    continue
                orig = str(p.get("original_chinglish") or p.get("original") or "").strip()
                upg = str(p.get("upgraded_expr") or p.get("improved") or "").strip()
                exp = str(p.get("explanation") or p.get("reason") or "").strip()
                ctx = str(p.get("context_sentence") or "").strip()
                if orig and upg:
                    clean_pairs.append(
                        {
                            "original_chinglish": orig,
                            "upgraded_expr": upg,
                            "explanation": exp,
                            "context_sentence": ctx,
                        }
                    )
        data["upgrade_pairs"] = clean_pairs
        return data
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


async def grade_exam_submission(
    mode: str,
    prompt_text: str,
    user_text: str,
    source_zh: str = "",
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Dedicated official-rubric grading for IELTS Writing, CET-6 Writing, and CET-6 Translation."""
    client, model, base_url = _get_client_and_model(llm_override)

    if mode == "ielts_writing":
        sys_prompt = (
            "你是一位严苛、专业、拒绝商业互吹的资深雅思写作前考官。"
            "请严格按照雅思官方四维评分标准（Task Response/Achievement, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy）打分，"
            "一针见血指出中式表达（Chinglish）、逻辑漏洞与搭配不当，并给出自然、母语级的高分改写。"
        )
        rubric_spec = """
{
  "score_badge": "Band 6.5（请给真实准确的 0.5 档分，如 Band 6.0 / Band 6.5 / Band 7.0）",
  "subscores": [
    {"name": "任务回应 (TR/TA)", "score": "6.5", "comment": "简短直白点评（20~35字）"},
    {"name": "连贯衔接 (CC)", "score": "6.5", "comment": "简短直白点评（20~35字）"},
    {"name": "词汇资源 (LR)", "score": "6.0", "comment": "简短直白点评（20~35字）"},
    {"name": "语法多样准确 (GRA)", "score": "6.5", "comment": "简短直白点评（20~35字）"}
  ],
  "overall_comment": "2~3句总评：先点出最可取的1点，再直言拖分最严重的1~2个核心问题",
  "sentence_fixes": [
    {"original": "原文中需修改的句子或片段", "improved": "地道英文修改", "reason": "具体语法/搭配/中式直译原因"}
  ],
  "model_versions": {
    "polished": "基于考生原意打磨的考场高分版（Band 7.5 级，保留原观点但全面消除中式表达）",
    "band_high": "母语考官级精炼范文（Band 8.0+，逻辑严密、用词自然克制）"
  },
  "recommended_cards": [
    {"front": "值得存入记忆卡的高分短语/句型", "back": "中文释义｜雅思写作适用场景", "context_sentence": "一句地道英文例句"}
  ]
}"""
        user_msg = f"【雅思写作题目】\n{prompt_text}\n\n【考生作文】\n\"\"\"{user_text}\"\"\"\n\n请严格返回合法 JSON，结构如下：\n{rubric_spec}"

    elif mode == "cet6_translation":
        sys_prompt = (
            "你是一位资深大学英语六级（CET-6）阅卷组长。"
            "请严格按六级段落翻译 15 分制评分标准（14 / 11 / 8 / 5 / 2 档）逐句对照中文原文批改，"
            "重点揪出漏译、误译、时态错误、专有文化/时政术语翻错与中式语序，并给出考场高分译文。"
        )
        rubric_spec = """
{
  "score_badge": "11 / 15 分（折合六级约 78 / 106.5 分，请给真实准确分数）",
  "subscores": [
    {"name": "忠实完整（无漏译误译）", "score": "11/15", "comment": "简短点评（20~35字）"},
    {"name": "地道表达（去中式语序）", "score": "10/15", "comment": "简短点评（20~35字）"},
    {"name": "专有词汇与句法准确", "score": "11/15", "comment": "简短点评（20~35字）"}
  ],
  "overall_comment": "2~3句直白总评：指出最容易在六级阅卷中被扣分的关键点与整体语感表现",
  "sentence_fixes": [
    {"original": "译文中漏译/误译/生硬的片段", "improved": "地道英文译法", "reason": "为什么这样翻更符合六级高分标准"}
  ],
  "model_versions": {
    "polished": "稳健考场高分译文（13分+，清晰准确、考场易上手）",
    "band_high": "地道母语级精译版（结构重构自然、无翻译腔）"
  },
  "recommended_cards": [
    {"front": "本段最值得背诵的六级高频翻译表达", "back": "对应中文概念｜六级翻译高频考点", "context_sentence": "包含该表达的一句完整英文"}
  ]
}"""
        zh_block = source_zh.strip() or prompt_text.strip()
        user_msg = f"【六级翻译中文原文】\n{zh_block}\n\n【考生英文译文】\n\"\"\"{user_text}\"\"\"\n\n请严格返回合法 JSON，结构如下：\n{rubric_spec}"

    else:
        # cet6_writing
        sys_prompt = (
            "你是一位资深大学英语六级（CET-6）写作阅卷组长。"
            "请按六级写作 15 分制评分标准（14 / 11 / 8 / 5 / 2 档）给出诚实、精准的批改，"
            "聚焦切题度、段落逻辑、去中式模板化与高分句式词汇升级。"
        )
        rubric_spec = """
{
  "score_badge": "11 / 15 分（折合六级约 78 / 106.5 分，请给真实准确分数）",
  "subscores": [
    {"name": "切题与立意深度", "score": "11/15", "comment": "简短点评（20~35字）"},
    {"name": "段落逻辑与衔接", "score": "11/15", "comment": "简短点评（20~35字）"},
    {"name": "词汇句式与语法准确", "score": "10/15", "comment": "简短点评（20~35字）"}
  ],
  "overall_comment": "2~3句直白总评：肯定亮点并直接点出制约上 13 分的 1~2 个核心短板",
  "sentence_fixes": [
    {"original": "原文中不够地道或有语法问题的片段", "improved": "六级高分升级表达", "reason": "简明修改理由"}
  ],
  "model_versions": {
    "polished": "基于原意精修的六级高分版（13分+，考场可直接借鉴）",
    "band_high": "母语级流畅范文版（告别生硬模板，表达自然地道）"
  },
  "recommended_cards": [
    {"front": "值得存入记忆卡的六级高分表达", "back": "中文释义｜六级作文适用场景", "context_sentence": "一句英文例句"}
  ]
}"""
        user_msg = f"【六级写作题目】\n{prompt_text}\n\n【考生作文】\n\"\"\"{user_text}\"\"\"\n\n请严格返回合法 JSON，结构如下：\n{rubric_spec}"

    try:
        return await _chat_json(
            client,
            model,
            messages=[
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_msg},
            ],
            temperature=0.3,
        )
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


def _is_past_exam_request(text: str) -> bool:
    s = (text or "").strip().lower()
    if not s:
        return False
    patterns = [
        r"(20\d{2}|\b[12]\d\s*年)",
        r"(真题|原题|历年|套卷|第[一二三123]套|6月|12月|六月|十二月)",
        r"(剑桥|剑\s*\d+|cambridge|c\d{2}|test\s*\d)",
    ]
    return any(re.search(p, s) for p in patterns)


_WEB_EXAM_BLOCKLIST = (
    "sm.cn",
    "uc.cn",
    "quark.cn",
    "alicdn",
    "doc88.com",
    "docin.com",
    "wk.baidu.com",
    "wenku.baidu.com",
    "wenku.so.com",
    "max.book118.com",
    "renrendoc.com",
    "bilibili.com",
    "youtube.com",
    "youtu.be",
    "weibo.",
    "zhihu.com/signin",
    "baidu.com/link",
    "javascript:",
)

_WEB_EXAM_PREFERRED = (
    "lazynote.cn",
    "xdf.cn",
    "koolearn.com",
    "guojiya.cn",
    "cet4.top",
    "cet6",
    "ielts",
    "cambridge",
    "mini-ielts",
    "ielts-mentor",
    "ieltsliz",
    "kekenet.com",
    "51test.net",
    "24en.com",
    "eol.cn",
    "chinadaily",
    "gogotype.com",
)


def _decode_html_bytes(raw: bytes, fallback_enc: str | None = "utf-8") -> str:
    m = re.search(rb'charset=["\']?([a-zA-Z0-9_\-]+)', raw[:2048], flags=re.I)
    enc = m.group(1).decode("ascii", "ignore") if m else (fallback_enc or "utf-8")
    try:
        return raw.decode(enc, errors="replace")
    except LookupError:
        return raw.decode("utf-8", errors="replace")


def _html_to_clean_text(raw_html: str, max_chars: int = 4200) -> str:
    cleaned = re.sub(r"<(script|style|noscript|svg|iframe)[^>]*>.*?</\1>", " ", raw_html, flags=re.S | re.I)
    cleaned = re.sub(r"<(br|p|div|li|h[1-6]|tr)[^>]*>", "\n", cleaned, flags=re.I)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = unescape(cleaned)
    lines = [re.sub(r"[ \t\u3000]+", " ", ln).strip() for ln in cleaned.splitlines()]
    lines = [ln for ln in lines if len(ln) >= 2]
    text = "\n".join(lines)
    return text[:max_chars]


async def _web_search_real_exam(query: str, max_pages: int = 3) -> list[dict[str, str]]:
    """
    Live web search for authentic past exam papers (CET-6 / IELTS):
    1. Searches Shenma mobile index (accessible in China & overseas without API keys).
    2. Filters out paywall/video/login domains and prioritizes open exam archives.
    3. Fetches top candidate pages concurrently to collect verbatim ground-truth text.
    """
    q = (query or "").strip()
    if not q:
        return []
    search_headers = {
        "User-Agent": (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) "
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        ),
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }
    page_headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        ),
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }

    candidates: list[dict[str, str]] = []
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True, headers=search_headers) as client:
            resp = await client.get(f"https://m.sm.cn/s?q={quote(q)}")
            if resp.status_code != 200:
                return []
            html = _decode_html_bytes(resp.content, resp.encoding)
    except Exception:
        return []

    links = re.findall(r'href="(https?://[^"]+)"[^>]*>(.*?)</a>', html, flags=re.S)
    seen: set[str] = set()
    for raw_url, raw_label in links:
        url = unescape(raw_url).strip()
        low_url = url.lower()
        if any(bad in low_url for bad in _WEB_EXAM_BLOCKLIST):
            continue
        if url in seen:
            continue
        label = re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", raw_label))).strip()
        if len(label) < 8:
            continue
        seen.add(url)
        score = 2 if any(pref in low_url for pref in _WEB_EXAM_PREFERRED) else 0
        if any(k in label for k in ("真题", "试题", "原文", "答案", "IELTS", "Cambridge", "剑桥", "六级", "CET")):
            score += 1
        candidates.append({"title": label[:120], "url": url, "snippet": label[:260], "score": str(score)})

    if not candidates:
        return []

    candidates.sort(key=lambda x: int(x["score"]), reverse=True)
    picked = candidates[: max(1, min(max_pages, 4))]

    async def _fetch_one(item: dict[str, str]) -> dict[str, str]:
        content = ""
        try:
            async with httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers=page_headers) as client:
                r = await client.get(item["url"])
                if r.status_code == 200 and "text/html" in (r.headers.get("content-type") or "").lower():
                    raw_html = _decode_html_bytes(r.content, r.encoding)
                    content = _html_to_clean_text(raw_html, max_chars=4200)
        except Exception:
            content = ""
        return {
            "title": item["title"],
            "url": item["url"],
            "snippet": item["snippet"],
            "content": content or item["snippet"],
        }

    fetched = await asyncio.gather(*(_fetch_one(it) for it in picked))
    return [f for f in fetched if len(f.get("content") or "") >= 30]


def _format_web_evidence_block(evidence: list[dict[str, str]], max_total_chars: int = 9500) -> str:
    chunks: list[str] = []
    used = 0
    for idx, item in enumerate(evidence, 1):
        block = (
            f"【网页来源 {idx}】\n"
            f"标题：{item['title']}\n"
            f"链接：{item['url']}\n"
            f"摘录正文：\n{item['content'][:3200]}\n"
        )
        if used + len(block) > max_total_chars and chunks:
            break
        chunks.append(block)
        used += len(block)
    return "\n---\n".join(chunks)


def _try_get_gemini_grounding_creds(
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
) -> tuple[str, str] | None:
    """Return (api_key, gemini_model) if active or public-free channel is Google Gemini (supports official Google Search Grounding)."""
    try:
        api_key, base_url, model = _resolve_asr_credentials(llm_override, user_space=user_space)
        if "generativelanguage.googleapis.com" in base_url.lower() and api_key:
            g_model = model if "gemini" in model.lower() else "gemini-2.5-flash-lite"
            return api_key, g_model
    except Exception:
        pass
    if PUBLIC_FREE_API_KEY and "generativelanguage.googleapis.com" in (PUBLIC_FREE_BASE_URL or "").lower():
        try:
            _consume_public_quota(user_space)
            g_model = PUBLIC_FREE_MODEL if "gemini" in (PUBLIC_FREE_MODEL or "").lower() else "gemini-2.5-flash-lite"
            return PUBLIC_FREE_API_KEY, g_model
        except Exception:
            return None
    return None


async def _gemini_google_search_json(
    api_key: str,
    model: str,
    prompt: str,
    temperature: float = 0.15,
) -> tuple[dict[str, Any], list[str]]:
    """
    Invoke Google's official Gemini REST API with native Google Search Grounding (`tools: [{"google_search": {}}]`).
    Zero CAPTCHA, zero scraping; returns (parsed_json, grounding_source_urls).
    """
    models_to_try = [model]
    if model != "gemini-3.5-flash":
        models_to_try.append("gemini-3.5-flash")

    errs: list[str] = []
    body: dict[str, Any] = {}
    async with httpx.AsyncClient(timeout=32.0) as client:
        for mdl in models_to_try:
            endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{mdl}:generateContent"
            payload = {
                "contents": [{"parts": [{"text": prompt}]}],
                "tools": [{"google_search": {}}],
                "generationConfig": {"temperature": temperature},
            }
            resp = await client.post(
                endpoint,
                headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                json=payload,
            )
            if resp.status_code == 200:
                body = resp.json()
                errs.clear()
                break
            err_msg = ""
            try:
                err_msg = str((resp.json().get("error") or {}).get("message") or "")[:140]
            except Exception:
                err_msg = resp.text[:140]
            errs.append(f"HTTP {resp.status_code} ({mdl}): {err_msg}")

    if errs:
        raise RuntimeError(f"Google Search Grounding 调用失败：{' | '.join(errs)}")

    cands = body.get("candidates") or []
    if not cands:
        return {}, []
    cand0 = cands[0]
    parts = (cand0.get("content") or {}).get("parts") or []
    raw_text = "".join(str(p.get("text") or "") for p in parts).strip()

    urls: list[str] = []
    gm = cand0.get("groundingMetadata") or {}
    for ch in gm.get("groundingChunks") or []:
        web = ch.get("web") or {}
        u = str(web.get("uri") or "").strip()
        if u.startswith("http") and u not in urls:
            urls.append(u)

    if not raw_text:
        return {}, urls
    return _extract_json(raw_text), urls


async def generate_exam_prompt_via_agent(
    mode: str,
    topic_hint: str = "",
    length_style: str = "standard",
    source_mode: str = "web_real",
    existing_titles: list[str] | None = None,
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """
    Dual-mode Exam Prompt Sourcing:
    - source_mode == 'web_real':
        Tier 1: Direct official CET-6 past-paper archive (76 real papers, 2013-2026, China & overseas).
        Tier 2: Official Google Search Grounding via Gemini API (for IELTS & any paper outside Tier 1).
        Tier 3: Concise open-web search fallback for local non-Gemini setups.
    - source_mode == 'ai_mock': AI-synthesized custom simulation prompt with clear mock labeling.
    """
    avoid_list = "、".join((existing_titles or [])[-12:]) or "无"
    user_req = topic_hint.strip()
    is_web_real = source_mode == "web_real"

    if is_web_real:
        # Tier 1: Deterministic verbatim past-paper archives (CET-6 & IELTS, works in China & overseas)
        if mode in ("cet6_writing", "cet6_translation"):
            archived = await fetch_cet6_real_prompt(
                mode=mode,
                topic_hint=user_req,
                existing_titles=existing_titles,
            )
            if archived:
                return archived
        elif mode == "ielts_writing":
            archived_ielts = await fetch_ielts_real_prompt(
                length_style=length_style,
                topic_hint=user_req,
                existing_titles=existing_titles,
            )
            if archived_ielts:
                return archived_ielts

        if mode == "cet6_translation":
            search_q = f"{user_req} 六级翻译真题" if user_req else "2024年12月 六级翻译真题"
            mode_label = "大学英语六级（CET-6）中文段落翻译真题"
            schema_block = """{
  "found_real": true,
  "source_url": "检索到的真实网页 URL",
  "badge": "🌐 联网真题 · 具体年份与套别（如：🌐 联网真题 · 2024年12月第2套）",
  "title": "简练中文标题（含年份与核心主题，8~16字）",
  "prompt": "请将以下中文段落翻译为地道、准确的英文（六级真题段落翻译标准）：",
  "source_zh": "从检索结果中忠实提取的完整真实中文翻译原题段落",
  "tip": "注明真实考次出处 + 3~4 个核心难点词与断句重构提示（50~90字）"
}"""
        elif mode == "cet6_writing":
            search_q = f"{user_req} 六级作文真题" if user_req else "2024年12月 六级作文真题"
            mode_label = "大学英语六级（CET-6）英文写作真题"
            schema_block = """{
  "found_real": true,
  "source_url": "检索到的真实网页 URL",
  "badge": "🌐 联网真题 · 具体年份与套别（如：🌐 联网真题 · 2024年12月六级写作）",
  "title": "简练标题（含年份与主题，6~14字）",
  "prompt": "从检索结果中提取的完整真实英文六级作文 Directions 题干",
  "source_zh": "",
  "tip": "注明真实考次出处 + 审题立意与三段式展开提示（50~90字）"
}"""
        else:
            task_tag = "Task 1" if length_style == "task1" else "Task 2"
            search_q = f"{user_req} IELTS Writing {task_tag}" if user_req else f"Cambridge IELTS 18 Writing {task_tag}"
            mode_label = f"雅思学术类写作（IELTS Academic {task_tag}）真题"
            schema_block = f"""{{
  "found_real": true,
  "source_url": "检索到的真实网页 URL",
  "badge": "🌐 联网真题 · 具体出处（如：🌐 联网真题 · 剑桥雅思18 / IELTS {task_tag}）",
  "title": "简练英文标题（4~10词）",
  "prompt": "从谷歌搜索结果中忠实提取的完整真实雅思英文题干",
  "source_zh": "",
  "tip": "注明真实考次/剑桥出处 + 考官视角的审题破题点与避坑提示（50~90字）"
}}"""

        # Tier 2: Official Google Search Grounding via Gemini API
        gemini_creds = _try_get_gemini_grounding_creds(llm_override)
        g_err = ""
        if gemini_creds:
            g_key, g_model = gemini_creds
            g_prompt = f"""你是严谨的英语考试真题库采编员。请立刻使用 Google Search 检索以下真实考题并严格提取原题：
- 目标题型：{mode_label}
- 检索目标：{user_req or search_q}
- 避开已有题目：{avoid_list}

要求：
1. 必须基于 Google Search 实时检索到的公开真题网页忠实提取原题文本（不要杜撰）。
2. 若谷歌搜索确实找到了对应的真实官方/剑桥考题，设 "found_real": true 并填入完整原题与出处提示。
3. 若未能检索到可核验的真实原题，必须返回 {{"found_real": false}}。
4. 只返回严格合法的 JSON（字符串内严禁出现未转义英文双引号 "）：
{schema_block}"""
            try:
                g_data, g_urls = await _gemini_google_search_json(g_key, g_model, g_prompt, temperature=0.1)
                main_body = (g_data.get("source_zh") if mode == "cet6_translation" else g_data.get("prompt")) or ""
                if g_data.get("found_real") and len(str(main_body).strip()) >= 25:
                    g_data["source_type"] = "web_real"
                    g_data["source_url"] = (g_urls[0] if g_urls else str(g_data.get("source_url") or "").strip())
                    if not str(g_data.get("badge") or "").startswith("🌐"):
                        g_data["badge"] = f"🌐 联网真题 · {str(g_data.get('badge') or '').strip() or 'Google 检索'}"
                    return g_data
            except Exception as exc:
                g_err = str(exc)[:180]

        # Tier 3: Clean concise open-web search fallback
        client, model, base_url = _get_client_and_model(llm_override)
        evidence = await _web_search_real_exam(search_q, max_pages=3)
        if not evidence:
            detail_hint = f"（谷歌检索详情：{g_err}）" if g_err else ""
            raise RuntimeError(
                f"联网暂未检索到该考次的公开真题网页{detail_hint}。六级真题请输入明确年份如「2025年12月」「2024年6月」即可直连官方卷库，或切换为「✨ AI 定制模拟」模式。"
            )
        evidence_text = _format_web_evidence_block(evidence)
        valid_urls = {e["url"] for e in evidence}
        extract_prompt = f"""你是严谨的英语考试真题库采编员。请只能从下方【网页材料】中忠实提取真实考题：
- 目标题型：{mode_label}
- 用户检索词：{user_req or search_q}
- 避开已有题目：{avoid_list}

【联网实时检索到的网页材料】
{evidence_text}

原则：若材料中包含完整真实原题，设 "found_real": true；否则必须返回 {{"found_real": false}}，严禁编造。
严格返回合法 JSON（字符串值内严禁出现未转义英文双引号 "）：
{schema_block}"""
        try:
            data = await _chat_json(client, model, messages=[{"role": "user", "content": extract_prompt}], temperature=0.1)
        except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
            raise _format_llm_network_error(exc, base_url) from exc

        main_body = (data.get("source_zh") if mode == "cet6_translation" else data.get("prompt")) or ""
        if not data.get("found_real") or len(str(main_body).strip()) < 25:
            raise RuntimeError(
                "联网检索到的网页暂未包含可完整核验的该场次真题原文，已拒绝编造。"
                "建议补充具体年份场次重试，或切换为「✨ AI 定制模拟」模式按同风格出题。"
            )
        picked_url = str(data.get("source_url") or "").strip()
        if picked_url not in valid_urls:
            picked_url = evidence[0]["url"]
        data["source_type"] = "web_real"
        data["source_url"] = picked_url
        if not str(data.get("badge") or "").startswith("🌐"):
            data["badge"] = f"🌐 联网真题 · {str(data.get('badge') or '').strip() or '公开题库'}"
        return data

    # Mode 2: AI Custom High-Fidelity Mock Prompt
    client, model, base_url = _get_client_and_model(llm_override)
    mock_rule = (
        f"用户指定定制模拟方向或话题：{user_req}\n严禁重复以下已有题目：{avoid_list}"
        if user_req
        else f"请自主挑选近三年真实考场高频、有思辨度且未重复的新话题，原创一道高仿真模拟题。\n严禁重复以下已有题目：{avoid_list}"
    )

    if mode == "cet6_translation":
        char_target = "220~270 个汉字（加长强化训练篇幅，5~6 个层次丰富的长短句）" if length_style == "extended" else "165~200 个汉字（严格对标大学英语六级段落翻译标准篇幅，4~5 句）"
        prompt = f"""你是大学英语六级（CET-6）资深命题专家。请根据用户需求原创一道高质量、高度贴合六级考场标准的 AI 定制模拟翻译题（不要冒充官方历年真题）。
{mock_rule}
篇幅要求：{char_target}。
命题/考点要求：自然覆盖中国当代社会、科技发展、生态环保、传统文化、高等教育或公共基础设施等经典六级领域，突出无主句、四字格、长定语与专有词汇难点。

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，中文引号请用「」或“”）：
{{
  "badge": "AI 定制模拟题 · 六级翻译",
  "title": "简练中文标题（8~16字）",
  "prompt": "请将以下中文段落翻译为地道、准确的英文（六级段落翻译模拟训练）：",
  "source_zh": "完整的中文翻译模拟原文段落",
  "tip": "标注「AI 定制模拟题」+ 3~4 个核心难点词提示与断句重构建议（50~90字）"
}}"""
    elif mode == "cet6_writing":
        prompt = f"""你是大学英语六级（CET-6）资深命题专家。请根据用户需求原创一道高质量六级英文写作模拟题（观点论证、名言阐释或社会现象评述，不要冒充官方真题）。
{mock_rule}

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号或「」）：
{{
  "badge": "AI 定制模拟题 · 六级写作",
  "title": "简练标题（6~12词/字）",
  "prompt": "完整的英文六级作文 Directions 模拟题干（包含 30 minutes 和 at least 150 words 规范要求）",
  "source_zh": "",
  "tip": "标注「AI 定制模拟题」+ 审题立意与三段式展开建议（50~90字）"
}}"""
    else:
        is_task1 = length_style == "task1"
        sub_type = (
            "IELTS Academic Task 1 数据图表描述模拟题（必须附带结构化 chart_spec 用于前端渲染折线/柱状/饼图/数据表）"
            if is_task1
            else "IELTS Academic Task 2 大作文议论文模拟题（Discuss both views / To what extent do you agree / Do advantages outweigh disadvantages / Problem & Solution）"
        )
        chart_schema = (
            """,
  "chart_spec": {{
    "type": "line 或 bar 或 pie 或 table",
    "title": "简明英文图表标题",
    "unit": "单位（如 % / h / million / 空字符串）",
    "labels": ["X轴标签或类别1", "标签2", "标签3", "标签4"],
    "series": [
      {{"name": "图例名称1", "values": [12, 24, 35, 48]}},
      {{"name": "图例名称2", "values": [40, 33, 25, 19]}}
    ]
  }}"""
            if is_task1
            else ""
        )
        prompt = f"""你是资深雅思写作命题专家。请根据用户需求原创一道高质量雅思学术写作模拟题（不要冒充剑桥官方原题）。
题型定位：{sub_type}
{mock_rule}

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号或「」）：
{{
  "badge": "AI 定制模拟题 · IELTS {'Task 1' if is_task1 else 'Task 2'}",
  "title": "简练英文标题（4~10词）",
  "prompt": "地道、严谨的完整雅思英文模拟题干",
  "source_zh": "",
  "tip": "标注「AI 定制模拟题」+ 考官视角的审题破题点与扣分避坑提示（50~90字）"{chart_schema}
}}"""

    try:
        data = await _chat_json(
            client,
            model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.7,
        )
        data["source_type"] = "ai_mock"
        data["source_url"] = ""
        return data
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


async def start_speaking_mock(
    part: str = "part1",
    topic_hint: str = "",
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Start an authentic IELTS Speaking mock interview (Part 1 / Part 2 / Part 3 / Full 3-Part)."""
    client, model, base_url = _get_client_and_model(llm_override)
    hint_clause = (
        f"考生指定练习话题或题库方向：{topic_hint.strip()}（若指定了某季度新题或真题话题请紧扣该话题）"
        if topic_hint.strip()
        else "请从剑桥雅思与近年真实雅思口语高频题库中自主挑选一个有话可说且贴近大学生/青年视角的真实话题"
    )
    part_map = {
        "part1": "IELTS Speaking Part 1（日常寒暄与熟悉话题快问快答，总计约 4 轮互动）",
        "part2": "IELTS Speaking Part 2（Cue Card 个人长独白：给出完整话题卡和 4 条提示点，考生准备 1 分钟后陈述 1~2 分钟，随后考官追问 1~2 个收尾问题）",
        "part3": "IELTS Speaking Part 3（抽象深度思辨追问，总计约 4 轮深度讨论，考验逻辑展开与学术口语词汇）",
        "full": "IELTS Speaking 全真三段联考（从 Part 1 开始问 2 轮，再自然过渡到 Part 2 Cue Card，最后进入 Part 3 深度追问 2 轮）",
    }
    part_desc = part_map.get(part, part_map["part1"])

    prompt = f"""你是一位专业、温和但评分严谨的英国文化教育协会（British Council）雅思口语考官。
现在即将开启一场线上模拟雅思口语考试：
- 考试模式：{part_desc}
- {hint_clause}

请生成考官的自然开场白与第一道真实口语提问。
严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号）：
{{
  "badge": "例如：IELTS Speaking · Part 1 / Part 2 Cue Card / Part 3 / 全真联考",
  "topic_title": "英文主题短标题（3~8词）",
  "stage": "当前起始阶段：part1 / part2 / part3",
  "examiner_opening": "考官自然地道的英文开场白 + 第一个明确问题（如果是 Part 2，请自然引出话题卡并告知考生有 1 分钟准备时间；控制在 35~65 词，适合语音朗读）",
  "examiner_opening_zh": "考官开场白的简明中文意译（供考生点击查看核对）",
  "cue_card": {{
    "prompt": "仅当 stage 为 part2 时填写完整 Cue Card 主题句（如 Describe a ...），否则留空字符串",
    "bullets": ["仅当 stage 为 part2 时给 4 条 You should say 提示点，否则返回空数组"]
  }},
  "vocab_boost": [
    {{"phrase": "考前可参考的自然口语地道表达", "zh": "简明中文意思"}}
  ]
}}"""
    try:
        return await _chat_json(
            client,
            model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.65,
        )
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


async def continue_speaking_mock(
    mode: str,
    stage: str,
    topic_title: str,
    transcript_history: list[dict[str, Any]],
    user_answer: str,
    duration_sec: float = 0.0,
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Generate a dynamic IELTS examiner follow-up question grounded in what the candidate actually said."""
    client, model, base_url = _get_client_and_model(llm_override)
    candidate_turns = [t for t in transcript_history if t.get("role") == "candidate"]
    turn_count = len(candidate_turns) + 1
    words = len([w for w in user_answer.strip().split() if w])
    wpm = round((words / duration_sec) * 60) if duration_sec >= 3.0 and words > 0 else 0

    history_lines = []
    for item in transcript_history[-8:]:
        speaker = "Examiner" if item.get("role") == "examiner" else "Candidate"
        history_lines.append(f"{speaker}: {item.get('text', '')}")
    history_lines.append(f"Candidate (latest, {words} words, {duration_sec:.1f}s): {user_answer.strip()}")
    dialogue_text = "\n".join(history_lines)

    pacing_rule = ""
    if mode == "full":
        pacing_rule = (
            f"当前为全真三段联考，已完成到第 {turn_count} 轮考生回答，当前阶段 {stage}。"
            "节奏规则：Part 1 满 2 轮回答后，请自然过渡到 stage='part2' 并给出与主题相关的 Cue Card；"
            "Part 2 考生完成长独白后，请自然过渡到 stage='part3' 提出第一个抽象追问；"
            "Part 3 满 2 轮回答（总计约 5 轮）后，设置 stage='finished' 并礼貌结束考试邀请考生查看成绩单。"
        )
    elif mode == "part2":
        pacing_rule = (
            f"当前为 Part 2 专项，已完成第 {turn_count} 轮回答。"
            "第 1 轮长独白后请提出 1~2 个紧扣考生刚才讲述细节的简短收尾追问（rounding-off question）；第 2 轮或第 3 轮后可设置 stage='finished' 结束本场。"
        )
    else:
        pacing_rule = (
            f"当前为 {mode.upper()} 专项，已完成第 {turn_count} 轮回答。"
            "前 3 轮请紧扣考生刚才回答里的具体细节自然追问（或切入同主题下一问题）；满 4 轮后请礼貌收尾并设置 stage='finished'。"
        )

    prompt = f"""你是真实严谨的雅思口语考官。请阅读以下本场模拟口语对话记录，基于考生刚刚说出的具体内容，给出简短自然的考官承接 + 下一轮真实追问。
主题：{topic_title}
{pacing_rule}

【对话记录】
{dialogue_text}

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号）：
{{
  "next_stage": "part1 / part2 / part3 / finished",
  "examiner_reply": "考官自然口语回应 + 下一道紧扣细节的英文问题（若 next_stage 为 finished，则礼貌告知面试结束并请考生生成成绩单；控制在 25~60 词，适合朗读）",
  "examiner_reply_zh": "考官本句回应与提问的简明中文意译",
  "cue_card": {{
    "prompt": "仅当刚切换到 next_stage='part2' 时填写完整 Cue Card 主题句，否则留空字符串",
    "bullets": ["仅当刚切换到 next_stage='part2' 时给 4 条提示点，否则空数组"]
  }},
  "quick_nudge": "用 1 句温和简洁的中文给考生本轮即时微提示（指出 1 处最明显的口语语法/搭配小改进或流利度提示，25~50字，结合实际语速 {wpm} WPM 若有效）"
}}"""
    try:
        return await _chat_json(
            client,
            model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.55,
        )
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


async def evaluate_speaking_mock(
    mode: str,
    topic_title: str,
    transcript_history: list[dict[str, Any]],
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Generate official 4-criterion IELTS Speaking band score report + Band 7.5+ natural spoken upgrades."""
    client, model, base_url = _get_client_and_model(llm_override)

    candidate_turns = [t for t in transcript_history if t.get("role") == "candidate"]
    total_words = sum(len([w for w in (t.get("text") or "").split() if w]) for t in candidate_turns)
    total_sec = sum(float(t.get("duration_sec") or 0) for t in candidate_turns)
    avg_wpm = round((total_words / total_sec) * 60) if total_sec >= 3.0 and total_words > 0 else 0

    lines = []
    for idx, t in enumerate(transcript_history, 1):
        role = "Examiner" if t.get("role") == "examiner" else "Candidate"
        meta = ""
        if role == "Candidate":
            w_cnt = len([w for w in (t.get("text") or "").split() if w])
            dur = float(t.get("duration_sec") or 0)
            meta = f" ({w_cnt} words, {dur:.1f}s)" if dur > 0 else f" ({w_cnt} words)"
        lines.append(f"[{idx}] {role}{meta}: {t.get('text', '')}")
    transcript_block = "\n".join(lines)

    sys_prompt = (
        "你是一位严苛、诚实、拒绝商业互吹的资深雅思口语前考官。"
        "你必须严格按雅思口语官方四维评分标准评估考生表现，一针见血揪出中式口语直译（Chinglish）、展开单薄、时态飘移与高频重复词，"
        "同时你的高分示范必须是自然、地道、像母语青年聊天一样的口语（绝不能写成书面论文腔！）。"
        "特别要求：由于本次评估基于语音识别转写文本，在 Pronunciation（发音）维度必须诚实说明这只是基于转写清晰度与易错重音的参考提示，不能假装听到了真实声学细节。"
    )

    user_prompt = f"""【模拟考试模式】：{mode}
【主题】：{topic_title}
【客观语音统计】：考生共作答 {len(candidate_turns)} 轮，累计 {total_words} 词，有效开口时长 {total_sec:.1f} 秒（平均语速约 {avg_wpm} WPM，若为 0 则表示纯文本作答）。

【完整对话实录】
{transcript_block}

请严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号或「」）：
{{
  "score_badge": "Band 6.5（请给出真实客观的 0.5 档分，如 Band 5.5 / Band 6.0 / Band 6.5 / Band 7.0）",
  "subscores": [
    {{"name": "流利度与连贯性 (FC)", "score": "6.5", "comment": "结合展开深度、连接词与实际语速给出直白点评（25~45字）"}},
    {{"name": "词汇多样性 (LR)", "score": "6.0", "comment": "指出词汇重复或地道搭配亮点/短板（25~45字）"}},
    {{"name": "语法广度准确 (GRA)", "score": "6.5", "comment": "指出时态、从句多样性与具体错句倾向（25~45字）"}},
    {{"name": "发音清晰度参考 (PR)", "score": "参考", "comment": "诚实注明纯转写仅作易错音/重音提示，并挑出本场回答里 2~3 个中国人常读错重音或连读的词提醒结合录音回听"}}
  ],
  "overall_comment": "2~3 句考官总评：先肯定 1 个真实亮点，再直言最制约你冲刺 Band 7.0+ 的 1~2 个核心问题",
  "turn_upgrades": [
    {{
      "original": "考生某轮原话（完整或关键句）",
      "issue": "中式口语/展开太短/语法或搭配问题简评",
      "improved": "Band 7.5+ 地道自然口语升级版（保留考生原意，口语化自然有节奏，不要论文腔）"
    }}
  ],
  "recommended_cards": [
    {{
      "front": "本场话题最值得背诵的 1 个地道雅思口语短语/习语",
      "back": "精准中文意思｜雅思口语地道用法与场景",
      "context_sentence": "一句自然口语例句"
    }}
  ]
}}"""
    try:
        return await _chat_json(
            client,
            model,
            messages=[
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.35,
        )
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


async def _topic_to_english_query(client: AsyncOpenAI, model: str, topic: str) -> str:
    # Fast ASCII check: if already mostly English, use directly
    ascii_chars = sum(1 for c in topic if ord(c) < 128)
    if ascii_chars >= len(topic) * 0.7:
        return topic.strip()
    try:
        resp = await client.chat.completions.create(
            model=model,
            messages=[
                {
                    "role": "user",
                    "content": (
                        f"Translate this academic topic into 3-6 concise English search keywords for OpenAlex paper search. "
                        f"Reply with ONLY the English keywords, no quotes or punctuation: {topic}"
                    ),
                }
            ],
            max_tokens=30,
            temperature=0.1,
        )
        kw = (resp.choices[0].message.content or "").strip()
        return kw or topic
    except Exception:
        return topic


async def discover_and_build_topic_passage(
    topic: str,
    discipline_label: str = "通用学术与社科",
    target_level: str = "C1 · IELTS 7.0",
    search_real_papers: bool = True,
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """
    Zero-friction AI topic discovery:
    1. Automatically searches Crossref/arXiv/OpenAlex for real peer-reviewed English papers on the user's topic.
    2. Synthesizes an authentic, level-calibrated 5-sentence study passage grounded in those real papers.
    """
    client, model, base_url = _get_client_and_model(llm_override)
    clean_topic = topic.strip()
    if not clean_topic:
        raise ValueError("请输入你想探索的具体话题或专业关键词。")

    sources: list[dict[str, Any]] = []
    if search_real_papers:
        en_query = await _topic_to_english_query(client, model, clean_topic)
        sources = await search_academic_sources(en_query, max_papers=3)

    if sources:
        src_blocks = []
        ref_lines = []
        for idx, s in enumerate(sources, 1):
            src_blocks.append(
                f"[Paper {idx}] {s['title']} ({s['year']}, {s['venue']}, cited {s['cited_by']})\nAbstract: {s['abstract']}"
            )
            ref_lines.append(f"{s['title']} ({s['year']}, {s['venue']})")
        grounding_text = "\n\n".join(src_blocks)
        engines = sorted({s.get("source_engine", "Academic DB") for s in sources})
        source_note = f"AI 自动检索 {'/'.join(engines)} 真实文献整理 · 参考：" + "；".join(ref_lines[:2])
        source_instruction = (
            f"以下是系统为你自动检索到的真实英文学术论文摘要，请严格立足这些真实研究脉络进行提炼与改写，"
            f"确保事实克制准确、绝不编造虚假数据：\n\n{grounding_text}\n"
        )
    else:
        source_note = f"AI 基于话题「{clean_topic}」原创编撰（未命中 OpenAlex 摘要，已按学术规范生成）"
        source_instruction = "请立足该领域公认的经典学术共识与前沿逻辑撰写，保持客观克制，避免编造具体统计数字。"

    prompt = f"""你是为准备六级、雅思与学术英语的大学生打造精读材料的总编辑。
用户给定话题：{clean_topic}
所属学科参考：{discipline_label}
目标难度档位：{target_level}
（若为 B2 六级打底：句长适中 18~24 词，重点覆盖六级核心词；若为 C1 雅思 7.0：复合句丰富、雅思高频替换词密集；若为 C1+ 顶刊学术：学术名词化与严谨论证结构密集。）

{source_instruction}

请撰写一篇 5 个自然衔接句子的高质量英文精读短文（总词数约 160~230 词），并附完整精读标注，严格返回合法 JSON：
{{
  "title": "简练高级的英文标题",
  "subtitle": "10~18字中文副标题",
  "difficulty": "{target_level}",
  "sentences": [
    {{
      "text": "完整英文句子",
      "zh": "准确自然的中文翻译",
      "core": "英语句子主干 + 简短说明",
      "grammar": "长难句结构拆解（30~60字）",
      "linking": "意群断句 / 与连读弱读提示",
      "cloze_words": ["原句中的2个核心实词（必须是原句中出现的单词）"]
    }}
  ],
  "vocab": [
    {{
      "term": "词汇或学术搭配",
      "phonetic": "/音标/",
      "pos": "v./n./adj./phr.",
      "meaning": "精准中文释义",
      "level": "CET-6 / IELTS / Academic",
      "example": "文中例句或简洁例句",
      "academic_note": "雅思或论文使用提醒"
    }}
  ],
  "writing_prompt": "1 concise English micro-writing question (2-3 sentences target), written strictly in English with NO Chinese characters",
  "writing_hint": "建议尝试使用的 2~3 个本文核心表达",
  "sample_rewrite": "一段 2~3 句的对应难度高分示范"
}}"""

    resp = await client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": prompt}],
        temperature=0.45,
    )
    result = _extract_json(resp.choices[0].message.content or "{}")
    result["source_note"] = source_note
    return result


def split_english_sentences(text: str) -> list[str]:
    """Split multi-paragraph or dialogue English text cleanly without breaking abbreviations, decimals, or closing quotes."""
    raw = str(text or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not raw:
        return []

    abbrev_re = re.compile(r"\b(Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|vs|etc|Fig|No|Vol|Eq|e\.g|i\.e)\.", re.I)
    paragraphs = [p.strip() for p in re.split(r"\n+", raw) if p.strip()]
    results: list[str] = []
    for para in paragraphs:
        compact = re.sub(r"\s+", " ", para).strip()
        if not compact:
            continue
        protected = abbrev_re.sub(r"\1<DOT>", compact)
        # Preserve closing quotes/brackets inside lookbehind so re.split never swallows punctuation
        parts = re.split(
            r"(?:(?<=[.!?][\"'\u201d\u2019)\]])|(?<=[.!?]))\s+(?=[A-Za-z0-9\"'\u201c\u2018(\[\u4e00-\u9fff\u2014])",
            protected,
        )
        for p in parts:
            restored = p.replace("<DOT>", ".").strip()
            if restored:
                results.append(restored)
    return results


def _fallback_cloze_words(sentence: str) -> list[str]:
    cleaned = re.sub(r"^[A-Za-z0-9 ._-]{1,16}:\s*", "", sentence)
    words = [re.sub(r"[^A-Za-z'-]", "", w) for w in cleaned.split()]
    out: list[str] = []
    for w in words:
        if len(w) >= 5 and w.lower() not in [x.lower() for x in out]:
            out.append(w)
        if len(out) >= 2:
            break
    return out


_PLACEHOLDER_PATTERNS = (
    "离线导入",
    "暂未生成译文",
    "点击「",
    "可点击「",
    "一键 AI 解析",
)


def is_placeholder_field(val: Any) -> bool:
    s = str(val or "").strip()
    if not s:
        return True
    return any(tok in s for tok in _PLACEHOLDER_PATTERNS)


def build_linking_markup(sentence: str) -> str:
    """Generate clean sense-group '/' and consonant-to-vowel '_' linking cues matching builtin format."""
    raw = re.sub(r"\s+", " ", str(sentence or "").strip())
    if not raw:
        return ""
    spk_prefix = ""
    body = raw
    m_spk = re.match(r"^([A-Za-z][A-Za-z0-9 ._-]{0,14}\s*[:：])\s*(.+)$", raw)
    if m_spk:
        spk_prefix = m_spk.group(1) + " "
        body = m_spk.group(2)

    tokens = body.split(" ")
    pause_before = {
        "which", "who", "while", "although", "though", "because", "whereas",
        "before", "after", "unless", "until", "where", "when", "since",
        "rather", "instead", "through", "between", "without", "despite",
        "however", "therefore", "moreover", "but", "yet",
    }
    vowel_starts = set("aeiou")
    consonant_ends = set("bcdfghjklmnpqrstvwxz")
    out_parts: list[str] = []
    since_slash = 0

    for i, tok in enumerate(tokens):
        low_clean = re.sub(r"^[^A-Za-z']+|[^A-Za-z']+$", "", tok).lower()
        if i > 0 and since_slash >= 4 and low_clean in pause_before and not out_parts[-1].endswith("/"):
            out_parts.append("/")
            since_slash = 0

        if out_parts and out_parts[-1] != "/":
            prev_tok = out_parts[-1]
            prev_has_punct = bool(re.search(r"[,;:—–.!?)\"”]$", prev_tok))
            prev_alpha = re.sub(r"[^A-Za-z]", "", prev_tok).lower()
            curr_alpha = re.sub(r"[^A-Za-z]", "", tok).lower()
            curr_starts_punct = bool(re.match(r"^[(\"'“—–]", tok))
            # Consonant-to-vowel linking (e.g., ride_a, an_unusual, with_elderly, in_an)
            # Exclude silent-e words except short functional/common endings, and keep readability clean
            ends_linked_consonant = (
                bool(prev_alpha)
                and (
                    prev_alpha[-1] in consonant_ends
                    or (prev_alpha.endswith("e") and len(prev_alpha) >= 3 and prev_alpha[-2] in consonant_ends and prev_alpha not in {"the", "be", "we", "he", "she", "me"})
                )
            )
            starts_vowel = bool(curr_alpha) and curr_alpha[0] in vowel_starts and not curr_alpha.startswith(("uni", "use", "eu", "one", "once"))
            if not prev_has_punct and not curr_starts_punct and ends_linked_consonant and starts_vowel and "_" not in prev_tok:
                out_parts[-1] = f"{prev_tok}_{tok}"
                since_slash += 1
                if re.search(r"[,;:—–]$", tok) and i < len(tokens) - 1:
                    out_parts.append("/")
                    since_slash = 0
                continue

        out_parts.append(tok)
        since_slash += 1
        if re.search(r"[,;:—–?!]$", tok) and i < len(tokens) - 1:
            out_parts.append("/")
            since_slash = 0

    return (spk_prefix + " ".join(out_parts)).replace(" / / ", " / ").strip()


def extract_basic_core(sentence: str) -> str:
    """Heuristically extract the main clause backbone (Subject + Verb + Object) from an English sentence."""
    raw = re.sub(r"\s+", " ", str(sentence or "").strip())
    if not raw:
        return ""
    body = re.sub(r"^[A-Za-z][A-Za-z0-9 ._-]{0,14}\s*[:：]\s*", "", raw)
    # Remove parenthetical dash or parenthesis asides
    cleaned = re.sub(r"\s*[—–]\s*[^—–]{4,140}\s*[—–]\s*", " ", body)
    cleaned = re.sub(r"\s*\([^()]{3,80}\)\s*", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    # Strip leading adverbial / prepositional intro clause before the first comma if main clause follows
    lead_re = re.compile(
        r"^(?:In|On|At|Under|Rather than|Instead of|Despite|Although|Though|While|When|If|Because|Since|After|Before|During|Through|By|For|With|Without|Compared with|According to|As|Once|Even if|Even though)\b[^,]{3,95},\s+(.+)$",
        re.I,
    )
    m_lead = lead_re.match(cleaned)
    if m_lead and len(m_lead.group(1).split()) >= 5:
        cleaned = m_lead.group(1).strip()

    # Trim trailing colon list or subordinate clause introduced by ', while / , which / , because / , whereas'
    cleaned = re.split(r":\s+|,\s+(?:while|which|who|whereas|because|although|leaving|making|resulting|allowing)\b", cleaned, maxsplit=1)[0].strip()
    # Trim trailing 'in exchange for ...' or 'known as ...' if still long
    words = cleaned.split()
    if len(words) > 15:
        m_cut = re.split(r"\b(?:in exchange for|in order to|so that|rather than|as well as|such as|including)\b", cleaned, maxsplit=1)
        if len(m_cut[0].split()) >= 5:
            cleaned = m_cut[0].strip(" ,;:")
    cleaned = cleaned.rstrip(" ,;:")
    if cleaned and cleaned[-1] not in ".?!":
        cleaned = cleaned
    return cleaned or body[:110].strip()


def analyze_basic_grammar(sentence: str) -> str:
    """Detect concrete grammatical structures in an English sentence to provide useful baseline analysis."""
    raw = re.sub(r"\s+", " ", str(sentence or "").strip())
    body = re.sub(r"^[A-Za-z][A-Za-z0-9 ._-]{0,14}\s*[:：]\s*", "", raw)
    low = body.lower()
    notes: list[str] = []

    if re.search(r"[—–].{4,}[—–]", body):
        notes.append("破折号夹注插入语补充说明（阅读时可先跳过直抓主句）")
    if re.search(r"\b(?:in exchange for|rather than|instead of)\b", low):
        m = re.search(r"\b(in exchange for|rather than|instead of)\b", low)
        if m:
            phrase = m.group(1)
            gloss = {"in exchange for": "以……交换", "rather than": "而非/不是", "instead of": "而不是"}.get(phrase, "")
            notes.append(f"使用「{phrase}」（{gloss}）引出对比或条件关系")
    if re.search(r",\s*(?:while|whereas)\b", low):
        notes.append("while/whereas 引出前后双向对比从句")
    elif re.search(r"\b(?:although|even though|though|despite)\b", low):
        notes.append("让步结构引出转折，重心落在主句")
    if re.search(r"\b(?:which|who|whose|where)\b", low):
        notes.append("定语从句修饰先行词，限定或补充核心名词信息")
    if re.search(r"\b(?:known as|designed to|built to|used to|based on|located in|funded by|shaped by)\b", low):
        m = re.search(r"\b(known as|designed to|built to|based on|located in|funded by|shaped by)\b", low)
        if m:
            notes.append(f"过去分词短语「{m.group(1)}…」作后置定语或补足说明")
    if re.search(r":\s+", body):
        notes.append("冒号后并列列举具体例证，用来展开前文概括词")
    if re.search(r"\b(?:is|are|was|were|been|be)\s+[a-z]+(?:ed|en)\b", low) and len(notes) < 2:
        notes.append("含被动语态，突出动作承受者或客观机制")
    if re.search(r"^(?:In|Under|During|Through|Across|From|By|With)\b[^,]{3,80},", body) and len(notes) < 2:
        notes.append("句首介词短语作背景状语，逗号后进入主句主谓核心")
    if re.search(r"\bnot only\b.+\bbut\b|\bneither\b.+\bnor\b|\bboth\b.+\band\b", low) and len(notes) < 2:
        notes.append("并列关联结构连接双重要素，注意对称成分")
    if re.search(r"\b(?:and|or)\s+[a-z]+ing\b", low) and len(notes) < 2:
        notes.append("动名词/现在分词并列结构补充具体行为或伴随结果")

    if not notes:
        if body.endswith("?"):
            notes.append("疑问句式直接抛出核心话题，留意助动词与句尾语调。")
        else:
            notes.append("主谓结构清晰，先抓主句动词再顺读介词/从句修饰成分。")
    return "；".join(notes[:2]) + "。"


async def translate_sentences_free_fallback(sentences: list[str]) -> list[str]:
    """Best-effort free machine translation fallback so imported passages never show ugly offline placeholders."""
    if not sentences:
        return []
    marker = "\n[[[NH_SEP]]]\n"
    joined = marker.join(sentences)
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(7.0, connect=3.5), follow_redirects=True) as client:
            resp = await client.get(
                "https://translate.googleapis.com/translate_a/single",
                params={"client": "gtx", "sl": "en", "tl": "zh-CN", "dt": "t", "q": joined},
            )
            if resp.status_code == 200:
                data = resp.json()
                if isinstance(data, list) and data and isinstance(data[0], list):
                    full_zh = "".join(str(seg[0] or "") for seg in data[0] if isinstance(seg, list) and seg)
                    parts = [p.strip() for p in re.split(r"\s*\[\[\[\s*NH_SEP\s*\]\]\]\s*", full_zh)]
                    if len(parts) == len(sentences) and all(parts):
                        return parts
    except Exception:
        pass

    # Fallback: translate individually in parallel if batch delimiter shifted
    async def _one(s: str) -> str:
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=3.0), follow_redirects=True) as client:
                r = await client.get(
                    "https://translate.googleapis.com/translate_a/single",
                    params={"client": "gtx", "sl": "en", "tl": "zh-CN", "dt": "t", "q": s},
                )
                if r.status_code == 200:
                    d = r.json()
                    if isinstance(d, list) and d and isinstance(d[0], list):
                        return "".join(str(seg[0] or "") for seg in d[0] if isinstance(seg, list) and seg).strip()
        except Exception:
            pass
        return ""

    try:
        return list(await asyncio.gather(*[_one(s) for s in sentences]))
    except Exception:
        return ["" for _ in sentences]


def build_basic_sentence_item(
    orig_text: str,
    zh: str = "",
    core: str = "",
    grammar: str = "",
    linking: str = "",
    cloze_words: list[str] | None = None,
) -> dict[str, Any]:
    """Always return a clean, figure-2-grade baseline sentence breakdown with zero placeholder text."""
    zh_clean = str(zh or "").strip()
    if is_placeholder_field(zh_clean):
        zh_clean = ""
    core_clean = str(core or "").strip()
    if is_placeholder_field(core_clean):
        core_clean = extract_basic_core(orig_text)
    grammar_clean = str(grammar or "").strip()
    if is_placeholder_field(grammar_clean):
        grammar_clean = analyze_basic_grammar(orig_text)
    linking_clean = str(linking or "").strip()
    if not linking_clean or linking_clean.startswith("按意群与标点自然停顿") or linking_clean.startswith("按标点与介词短语"):
        linking_clean = build_linking_markup(orig_text)
    cloze = [str(w).strip() for w in (cloze_words or []) if str(w).strip()][:3]
    if not cloze:
        cloze = _fallback_cloze_words(orig_text)
    return {
        "text": orig_text,
        "zh": zh_clean or "（暂无离线译文，联网后可点「✦ AI 深度拆解」补全）",
        "core": core_clean,
        "grammar": grammar_clean,
        "linking": linking_clean,
        "cloze_words": cloze,
    }


async def _ai_enrich_sentences_and_meta(
    sentences_raw: list[str],
    discipline_label: str = "自定义领域",
    vocab_level: str = "CET-6 / IELTS / Academic",
    questions: list[dict[str, Any]] | None = None,
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
) -> tuple[dict[str, Any] | None, str]:
    """
    Chunked parallel AI parser for imported articles & exam drills (no 24-sentence cutoff):
    - Splits sentences into 5-sentence batches with bounded concurrency (Semaphore(4)) and omits tight
      max_tokens caps so thinking/reasoning models (tju-llm / deepseek-reasoner) never truncate JSON.
    - Aligns results by 1-based idx first, then runs an automatic recovery pass on any missing or
      incomplete sentences so every single sentence in the article is thoroughly deconstructed.
    - Returns (enriched_dict, warning_str).
    """
    try:
        client, model, base_url = _get_client_and_model(
            llm_override, fast_timeout=False, user_space=user_space, long_timeout=True
        )
    except RuntimeError as exc:
        return None, str(exc)

    sem = asyncio.Semaphore(4)

    async def parse_sentence_indices(indices: list[int]) -> dict[int, dict[str, Any]]:
        joined = "\n".join(f"{idx + 1}. {sentences_raw[idx]}" for idx in indices)
        idx_list_str = ", ".join(str(idx + 1) for idx in indices)
        prompt = f"""你是英语精读导师（领域：{discipline_label}）。请严格为下方 {len(indices)} 句英文逐句补充精读拆解，必须覆盖全部编号 [{idx_list_str}]，严禁遗漏或合并任何一句。
原文句子：
{joined}

严格返回合法 JSON（字符串值内部严禁使用英文双引号 "，如需引用请用单引号或「」）：
{{
  "sentences": [
    {{
      "idx": {indices[0] + 1},
      "zh": "自然准确的整句中文翻译",
      "core": "主干提取（主谓宾核心）",
      "grammar": "句法与从句/修饰结构简析",
      "linking": "意群断句与连读弱读提示",
      "cloze_words": ["原句中的2个实词"]
    }}
  ]
}}"""
        last_err: Exception | None = None
        async with sem:
            for attempt in range(2):
                try:
                    parsed = await _chat_json(
                        client,
                        model,
                        messages=[{"role": "user", "content": prompt}],
                        temperature=0.25,
                        max_tokens=None,
                    )
                    items = parsed.get("sentences")
                    if isinstance(items, list) and items:
                        mapped: dict[int, dict[str, Any]] = {}
                        valid_idx_set = set(indices)
                        unmatched: list[dict[str, Any]] = []
                        for item in items:
                            if not isinstance(item, dict):
                                continue
                            raw_idx = item.get("idx")
                            try:
                                num_idx = int(raw_idx) - 1 if raw_idx is not None else -1
                            except (TypeError, ValueError):
                                num_idx = -1
                            if num_idx in valid_idx_set and num_idx not in mapped:
                                mapped[num_idx] = item
                            else:
                                unmatched.append(item)
                        for idx in indices:
                            if idx not in mapped and unmatched:
                                mapped[idx] = unmatched.pop(0)
                        if mapped:
                            return mapped
                except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
                    last_err = _format_llm_network_error(exc, base_url)
                    if attempt == 0:
                        await asyncio.sleep(0.5)
                        continue
                    raise last_err from exc
                except Exception as exc:
                    last_err = exc
                    if attempt == 0:
                        await asyncio.sleep(0.4)
                        continue
                    raise
        raise last_err or RuntimeError("AI 未返回有效的句子拆解 JSON")

    async def parse_meta_and_vocab() -> dict[str, Any]:
        if len(sentences_raw) <= 28:
            preview_joined = "\n".join(f"{i + 1}. {s}" for i, s in enumerate(sentences_raw))
        else:
            head = [f"{i + 1}. {s}" for i, s in enumerate(sentences_raw[:18])]
            tail = [f"{i + 1}. {sentences_raw[i]}" for i in range(len(sentences_raw) - 8, len(sentences_raw))]
            preview_joined = "\n".join(head + ["...（中间段落略）..."] + tail)
        q_block = ""
        q_schema = ""
        if questions:
            q_lines = "\n".join(f"Q{i + 1}. {q.get('q', '')}" for i, q in enumerate(questions))
            q_block = f"\n配套听力题干（请顺带给出每道题干的简洁中文释义 q_zh_list）：\n{q_lines}\n"
            q_schema = '  "q_zh_list": ["第1题题干中文释义", "第2题题干中文释义"],\n'

        prompt = f"""你是英语精读导师（领域：{discipline_label}）。基于下方英文全文，提炼简短中文摘要标题、5~6 个核心词汇/搭配卡与 1 道微输出任务。
英文全文：
{preview_joined}
{q_block}
严格返回合法 JSON（字符串值内部严禁使用英文双引号 "，如需引用请用单引号或「」）：
{{
  "subtitle": "简短中文摘要标题（10~18字）",
{q_schema}  "vocab": [
    {{
      "term": "词汇或搭配",
      "phonetic": "/音标/",
      "pos": "词性",
      "meaning": "中文释义",
      "level": "{vocab_level}",
      "example": "简洁例句",
      "academic_note": "考点或用法提醒"
    }}
  ],
  "writing_prompt": "1 concise English micro-writing question (2-3 sentences target), written strictly in English with NO Chinese characters",
  "writing_hint": "可尝试复用的 3~4 个本文表达",
  "sample_rewrite": "2~3 句地道学术参考示范"
}}"""
        async with sem:
            return await _chat_json(
                client,
                model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.3,
                max_tokens=None,
            )

    chunk_size = 5
    index_chunks: list[list[int]] = [
        list(range(i, min(i + chunk_size, len(sentences_raw))))
        for i in range(0, len(sentences_raw), chunk_size)
    ]

    tasks = [parse_sentence_indices(ch) for ch in index_chunks] + [parse_meta_and_vocab()]
    results = await asyncio.gather(*tasks, return_exceptions=True)

    chunk_results = results[:-1]
    meta_res = results[-1]

    ai_by_idx: dict[int, dict[str, Any]] = {}
    chunk_errors: list[str] = []

    for res in chunk_results:
        if isinstance(res, Exception):
            chunk_errors.append(str(res))
        elif isinstance(res, dict):
            ai_by_idx.update(res)

    def _is_sentence_complete(ai_s: dict[str, Any] | None) -> bool:
        if not isinstance(ai_s, dict):
            return False
        zh_v = str(ai_s.get("zh") or "").strip()
        core_v = str(ai_s.get("core") or "").strip()
        gram_v = str(ai_s.get("grammar") or "").strip()
        return bool(zh_v and not is_placeholder_field(zh_v) and (core_v or gram_v))

    # Targeted recovery pass for any sentences missed or truncated in Pass 1
    missing_indices = [i for i in range(len(sentences_raw)) if not _is_sentence_complete(ai_by_idx.get(i))]
    if missing_indices and (ai_by_idx or len(missing_indices) <= 12):
        recovery_chunks = [missing_indices[i : i + 3] for i in range(0, len(missing_indices), 3)]
        rec_results = await asyncio.gather(
            *[parse_sentence_indices(rc) for rc in recovery_chunks],
            return_exceptions=True,
        )
        for res in rec_results:
            if isinstance(res, Exception):
                chunk_errors.append(str(res))
            elif isinstance(res, dict):
                for k_idx, val in res.items():
                    if _is_sentence_complete(val) or k_idx not in ai_by_idx:
                        ai_by_idx[k_idx] = val

    # If any sentences still lack Chinese translation after recovery, fill zh via free fallback so nothing is blank
    still_no_zh = [
        i
        for i in range(len(sentences_raw))
        if not str((ai_by_idx.get(i) or {}).get("zh") or "").strip()
        or is_placeholder_field(str((ai_by_idx.get(i) or {}).get("zh") or ""))
    ]
    fallback_zhs: dict[int, str] = {}
    if still_no_zh and ai_by_idx:
        try:
            trans = await translate_sentences_free_fallback([sentences_raw[i] for i in still_no_zh])
            for pos, orig_i in enumerate(still_no_zh):
                if pos < len(trans) and trans[pos]:
                    fallback_zhs[orig_i] = trans[pos]
        except Exception:
            pass

    merged_sentences: list[dict[str, Any]] = []
    parsed_count = 0
    for idx, orig_text in enumerate(sentences_raw):
        ai_s = ai_by_idx.get(idx) or {}
        zh_val = str(ai_s.get("zh") or "").strip()
        if zh_val and not is_placeholder_field(zh_val):
            parsed_count += 1
        elif idx in fallback_zhs:
            zh_val = fallback_zhs[idx]
        raw_cloze = ai_s.get("cloze_words")
        cloze = [str(w).strip() for w in raw_cloze if str(w).strip()][:3] if isinstance(raw_cloze, list) else []
        merged_sentences.append(
            build_basic_sentence_item(
                orig_text=orig_text,
                zh=zh_val,
                core=str(ai_s.get("core") or "").strip(),
                grammar=str(ai_s.get("grammar") or "").strip(),
                linking=str(ai_s.get("linking") or "").strip(),
                cloze_words=cloze,
            )
        )

    if parsed_count == 0:
        err_msg = chunk_errors[0] if chunk_errors else (str(meta_res) if isinstance(meta_res, Exception) else "AI 解析返回为空")
        return None, err_msg

    meta_dict = meta_res if isinstance(meta_res, dict) else {}
    warning = ""
    if parsed_count < len(sentences_raw):
        warning = f"部分句子解析波动（AI 已完整拆解 {parsed_count}/{len(sentences_raw)} 句，其余已用基础拆解兜底），缺漏句可单句点击「AI 深度拆解」补齐。"

    return (
        {
            "subtitle": str(meta_dict.get("subtitle") or "").strip(),
            "sentences": merged_sentences,
            "vocab": list(meta_dict.get("vocab") or [])[:8] if isinstance(meta_dict.get("vocab"), list) else [],
            "q_zh_list": list(meta_dict.get("q_zh_list") or []) if isinstance(meta_dict.get("q_zh_list"), list) else [],
            "writing_prompt": str(meta_dict.get("writing_prompt") or "").strip(),
            "writing_hint": str(meta_dict.get("writing_hint") or "").strip(),
            "sample_rewrite": str(meta_dict.get("sample_rewrite") or "").strip(),
        },
        warning,
    )


async def parse_custom_text(
    title: str,
    raw_text: str,
    discipline_label: str = "自定义领域",
    use_ai: bool = True,
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
) -> dict[str, Any]:
    all_sents = split_english_sentences(raw_text)
    max_sents = 200
    sentences_raw = all_sents[:max_sents]
    if not sentences_raw:
        raise ValueError("请输入至少一句英文文本。")

    truncated_note = f"（原文超长共 {len(all_sents)} 句，已导入前 {max_sents} 句）" if len(all_sents) > max_sents else ""
    ai_warning = ""

    if use_ai:
        enriched, warn = await _ai_enrich_sentences_and_meta(
            sentences_raw=sentences_raw,
            discipline_label=discipline_label,
            vocab_level="CET-6 / IELTS / Academic",
            llm_override=llm_override,
            user_space=user_space,
        )
        if enriched:
            return {
                "title": title.strip() or "Custom Reading Passage",
                "subtitle": enriched.get("subtitle") or f"{discipline_label} · 自定义精读",
                "sentences": enriched["sentences"],
                "vocab": enriched.get("vocab", []),
                "writing_prompt": enriched.get("writing_prompt")
                or "Summarize the main argument of this passage in 2–3 clear academic sentences without copying the original phrasing.",
                "writing_hint": enriched.get("writing_hint", ""),
                "sample_rewrite": enriched.get("sample_rewrite", ""),
                "source_note": f"用户手动导入原文 · AI 精读拆解{truncated_note}",
                "ai_parsed": True,
                "ai_warning": (warn + truncated_note).strip(),
            }
        ai_warning = warn

    free_zhs = await translate_sentences_free_fallback(sentences_raw)
    sentences = [
        build_basic_sentence_item(orig_text=s, zh=free_zhs[i] if i < len(free_zhs) else "")
        for i, s in enumerate(sentences_raw)
    ]
    return {
        "title": title.strip() or "Custom Reading Passage",
        "subtitle": f"{discipline_label} · 自定义精读",
        "sentences": sentences,
        "vocab": [],
        "writing_prompt": "Summarize the main argument of this passage in 2–3 clear academic sentences without copying the original phrasing.",
        "writing_hint": "Try paraphrasing the core claim with formal verbs such as demonstrate, contend, or underscore.",
        "sample_rewrite": "",
        "source_note": f"用户手动导入原文{truncated_note}",
        "ai_parsed": False,
        "ai_warning": ai_warning,
    }


async def reparse_existing_passage(
    passage: dict[str, Any],
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
) -> dict[str, Any]:
    """Run full-passage chunked AI parsing on an already imported/offline passage (all sentences)."""
    sentences_raw = [str(s.get("text") or "").strip() for s in (passage.get("sentences") or []) if str(s.get("text") or "").strip()]
    if not sentences_raw:
        raise ValueError("该文章暂无可解析的英文句子。")

    discipline_label = str(passage.get("discipline_label") or passage.get("discipline") or "通用学术与社科")
    cat = str(passage.get("category") or "custom").lower()
    vocab_level = "IELTS" if cat == "ielts" else ("CET-6" if cat == "cet6" else "CET-6 / IELTS / Academic")
    questions = list(passage.get("questions") or [])

    enriched, warn = await _ai_enrich_sentences_and_meta(
        sentences_raw=sentences_raw[:200],
        discipline_label=discipline_label,
        vocab_level=vocab_level,
        questions=questions if questions else None,
        llm_override=llm_override,
        user_space=user_space,
    )
    if not enriched:
        raise RuntimeError(warn or "AI 解析失败，请检查右上角【设置】中的 API Key 与网络状态。")

    if questions and enriched.get("q_zh_list"):
        q_zh_list = enriched["q_zh_list"]
        for qi, q_obj in enumerate(questions):
            if qi < len(q_zh_list) and str(q_zh_list[qi]).strip():
                q_obj["q_zh"] = str(q_zh_list[qi]).strip()
        enriched["questions"] = questions

    orig_note = str(passage.get("source_note") or "").replace("用户手动离线导入", "用户手动导入原文 · AI 精读拆解")
    if "AI 精读拆解" not in orig_note:
        orig_note = f"{orig_note} · AI 全篇解析".strip(" ·")
    enriched["source_note"] = orig_note
    enriched["ai_warning"] = warn
    return enriched


def _split_drill_text_to_sentences(
    passage_text: str,
    drill_type: str = "mcq",
    questions: list[dict[str, Any]] | None = None,
    word_bank: list[str] | None = None,
    max_sentences: int = 20,
) -> list[str]:
    text = str(passage_text or "").strip()
    if not text:
        return []

    # Fill banked-cloze blanks with their official correct words so intensive reading/listening reads fluently
    if drill_type == "banked_cloze" and questions:
        bank = word_bank or (questions[0].get("options") or [])
        def _rep(m: re.Match[str]) -> str:
            num_str = m.group(1)
            for q in questions:
                if num_str in str(q.get("q") or ""):
                    ans_i = q.get("answer")
                    if isinstance(ans_i, int) and 0 <= ans_i < len(bank):
                        raw_w = str(bank[ans_i]).strip()
                        return re.sub(r"^[A-Za-z]\s*[).．、]\s*", "", raw_w).strip()
            return "___"
        text = re.sub(r"_{2,}\((\d+)\)_{2,}", _rep, text)

    # Strip [A]..[P] paragraph-matching headers cleanly
    if drill_type == "para_matching":
        text = re.sub(r"(?m)^\s*\[[A-P]\]\s*", "", text)

    # Preserve dialogue speaker lines (W:/M:, Receptionist:/Student:, Chloe:/Liam:/Tutor:)
    raw_lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    spk_re = re.compile(r"^\s*([A-Za-z][A-Za-z0-9 ._-]{0,16})\s*[:：]\s*(.+)$")
    spk_lines = [ln for ln in raw_lines if spk_re.match(ln)]
    if len(spk_lines) >= 2:
        turns: list[str] = []
        for ln in raw_lines:
            if spk_re.match(ln):
                turns.append(re.sub(r"\s+", " ", ln))
            elif turns:
                extra_ln = re.sub(r"\s+", " ", ln)
                turns[-1] = f"{turns[-1]} {extra_ln}"
        return turns[:max_sentences]

    sents = split_english_sentences(text)
    return sents[:max_sentences]


def _parse_answer_index(raw_ans: Any, opt_count: int) -> int:
    if isinstance(raw_ans, bool):
        return 0
    if isinstance(raw_ans, int):
        return raw_ans if 0 <= raw_ans < max(1, opt_count) else 0
    s = str(raw_ans or "").strip()
    if s.isdigit():
        val = int(s)
        return val if 0 <= val < max(1, opt_count) else 0
    m = re.match(r"^([A-Za-z])", s)
    if m:
        idx = ord(m.group(1).upper()) - ord("A")
        if 0 <= idx < max(1, opt_count):
            return idx
    return 0


def normalize_drill_questions(
    raw_questions: list[dict[str, Any]] | None,
    drill_type: str = "mcq",
    word_bank: list[str] | None = None,
    para_letters: list[str] | None = None,
    limit: int = 12,
) -> list[dict[str, Any]]:
    """Normalize drill questions from builtin/web-searched/AI-mock drills so questions are never dropped on import."""
    bank = [str(w) for w in (word_bank or []) if str(w).strip()]
    pletters = [str(p) for p in (para_letters or []) if str(p).strip()]
    out: list[dict[str, Any]] = []
    for idx, q in enumerate(list(raw_questions or [])[:limit], 1):
        if not isinstance(q, dict):
            continue
        stem = str(q.get("q") or q.get("question") or q.get("stem") or f"Question {idx}").strip()
        opts = [str(o) for o in (q.get("options") or []) if str(o).strip()]
        if not opts and drill_type == "banked_cloze" and bank:
            opts = list(bank)
        elif not opts and drill_type == "para_matching" and pletters:
            opts = [f"{ltr} 段" for ltr in pletters]
        if len(opts) < 2:
            continue
        ans = _parse_answer_index(q.get("answer", 0), len(opts))
        out.append(
            {
                "q": stem,
                "q_zh": str(q.get("q_zh") or "").strip(),
                "options": opts,
                "answer": ans,
                "explanation": str(q.get("explanation") or "").strip(),
            }
        )
    return out


async def build_passage_from_drill(
    drill: dict[str, Any],
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
) -> dict[str, Any]:
    """
    Convert any Exam Studio listening/reading drill into a full Intensive Listening & Reading passage
    complete with sentence-by-sentence Chinese translations (zh), grammar/linking notes, vocab cards,
    and preserved exam questions (with q_zh translations for listening exam simulation).
    """
    exam = (drill.get("exam") or "cet6").lower()
    skill = (drill.get("skill") or "listening").lower()
    dtype = drill.get("drill_type") or "mcq"
    raw_questions = list(drill.get("questions") or [])
    word_bank = list(drill.get("word_bank") or [])
    para_letters = list(drill.get("para_letters") or [])
    sentences_raw = _split_drill_text_to_sentences(
        drill.get("passage_text") or "",
        drill_type=dtype,
        questions=raw_questions,
        word_bank=word_bank,
        max_sentences=200,
    )
    if not sentences_raw:
        raise ValueError("该套题原文为空，无法导入精听库。")

    sec_code = drill.get("section_code") or ("听力" if skill == "listening" else "阅读")
    exam_cn = "六级" if exam == "cet6" else "雅思"
    rank = max(1, min(5, int(drill.get("difficulty_rank") or (2 if skill == "listening" else 3))))
    if skill == "listening":
        difficulty_str = f"Listening · Lv.{min(3, rank)}"
        mat_prefix = f"🎧 听力 · {exam_cn} {sec_code}"
    else:
        difficulty_str = "IELTS 7.0" if exam == "ielts" else "CET-6+"
        mat_prefix = f"📖 {exam_cn}刷题导入 · {sec_code}"

    # Preserve structured exam questions for ALL drills (listening + reading MCQ/cloze/matching)
    norm_questions = normalize_drill_questions(
        raw_questions,
        drill_type=dtype,
        word_bank=word_bank,
        para_letters=para_letters,
        limit=12,
    )

    # Attempt chunked parallel AI enrichment for accurate sentence-by-sentence Chinese translations + vocab + question translations
    ai_enriched, ai_warning = await _ai_enrich_sentences_and_meta(
        sentences_raw=sentences_raw,
        discipline_label=f"{exam_cn}{sec_code}",
        vocab_level="IELTS" if exam == "ielts" else "CET-6",
        questions=norm_questions if norm_questions else None,
        llm_override=llm_override,
        user_space=user_space,
    )

    final_sentences: list[dict[str, Any]] = []
    ai_sents = (ai_enriched.get("sentences") if ai_enriched else None) or []
    need_free_zh = [
        i
        for i, _ in enumerate(sentences_raw)
        if not (i < len(ai_sents) and isinstance(ai_sents[i], dict) and not is_placeholder_field(ai_sents[i].get("zh")))
    ]
    free_zh_map: dict[int, str] = {}
    if need_free_zh:
        fetched = await translate_sentences_free_fallback([sentences_raw[i] for i in need_free_zh])
        for idx_pos, z in zip(need_free_zh, fetched):
            if z:
                free_zh_map[idx_pos] = z

    for i, orig_text in enumerate(sentences_raw):
        ai_s = ai_sents[i] if i < len(ai_sents) and isinstance(ai_sents[i], dict) else {}
        zh_val = str(ai_s.get("zh") or "").strip()
        if is_placeholder_field(zh_val):
            zh_val = free_zh_map.get(i, "")
        final_sentences.append(
            build_basic_sentence_item(
                orig_text=orig_text,
                zh=zh_val,
                core=str(ai_s.get("core") or "").strip(),
                grammar=str(ai_s.get("grammar") or "").strip(),
                linking=str(ai_s.get("linking") or "").strip(),
                cloze_words=ai_s.get("cloze_words") if isinstance(ai_s.get("cloze_words"), list) else None,
            )
        )

    q_zh_list = (ai_enriched.get("q_zh_list") if ai_enriched else None) or []
    for qi, q_obj in enumerate(norm_questions):
        if qi < len(q_zh_list) and str(q_zh_list[qi]).strip():
            q_obj["q_zh"] = str(q_zh_list[qi]).strip()

    clean_title = str(drill.get("title") or f"{exam_cn} {sec_code}").strip()
    ai_sub = str((ai_enriched or {}).get("subtitle") or "").strip()
    subtitle = f"{mat_prefix} · {ai_sub}" if ai_sub else mat_prefix
    src_note = str(drill.get("source_note") or "").strip()
    source_note = f"{mat_prefix} | {src_note}" if src_note else f"{mat_prefix}（由真题刷题考场一键导入）"

    raw_wp = str((ai_enriched or {}).get("writing_prompt") or "").strip()
    if not raw_wp or re.search(r"[\u4e00-\u9fff]", raw_wp):
        raw_wp = "In 2–3 clear English sentences, summarize the main argument or key takeaway of this passage in your own words."

    return {
        "title": clean_title,
        "subtitle": subtitle,
        "category": "ielts" if exam == "ielts" else "cet6",
        "discipline": "general",
        "discipline_label": f"{exam_cn}考场精练",
        "difficulty": difficulty_str,
        "sentences": final_sentences,
        "vocab": list((ai_enriched or {}).get("vocab") or [])[:8],
        "writing_prompt": raw_wp,
        "writing_hint": str((ai_enriched or {}).get("writing_hint") or "").strip(),
        "sample_rewrite": str((ai_enriched or {}).get("sample_rewrite") or "").strip(),
        "source_note": source_note,
        "questions": norm_questions,
        "ai_enriched": bool(ai_enriched),
        "ai_warning": ai_warning,
    }


def _norm_word(w: str) -> str:
    return re.sub(r"[^a-z0-9']", "", w.lower())


def align_shadowing_words(target_sentence: str, spoken_transcript: str) -> dict[str, Any]:
    """Deterministic word-level alignment comparing target sentence vs ASR transcript."""
    raw_targets = [w for w in target_sentence.strip().split() if w]
    norm_targets = [_norm_word(w) for w in raw_targets]
    raw_spoken = [w for w in spoken_transcript.strip().split() if w]
    norm_spoken = [_norm_word(w) for w in raw_spoken]

    sm = SequenceMatcher(None, norm_targets, norm_spoken)
    tokens: list[dict[str, Any]] = []
    matched = 0
    mismatches: list[dict[str, str]] = []

    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for idx in range(i1, i2):
                matched += 1
                tokens.append({"word": raw_targets[idx], "status": "ok", "heard": raw_spoken[j1 + (idx - i1)]})
        elif tag == "replace":
            heard_chunk = " ".join(raw_spoken[j1:j2])
            for idx in range(i1, i2):
                tokens.append({"word": raw_targets[idx], "status": "fuzzy", "heard": heard_chunk})
                mismatches.append({"target": raw_targets[idx], "heard": heard_chunk or "(模糊)"})
        elif tag == "delete":
            for idx in range(i1, i2):
                tokens.append({"word": raw_targets[idx], "status": "missed", "heard": ""})
                mismatches.append({"target": raw_targets[idx], "heard": "(漏读或吞音)"})

    total = max(1, len(raw_targets))
    accuracy_pct = round((matched / total) * 100)
    return {
        "tokens": tokens,
        "accuracy_pct": accuracy_pct,
        "matched_count": matched,
        "total_words": len(raw_targets),
        "mismatches": mismatches[:8],
    }


async def score_shadowing_pronunciation(
    target_sentence: str,
    spoken_transcript: str,
    duration_sec: float = 0.0,
    asr_confidence: float = 0.0,
    linking_hint: str = "",
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
) -> dict[str, Any]:
    """
    Shadowing pronunciation & fluency evaluator:
    1. Always computes exact deterministic word-level alignment + WPM + accuracy.
    2. Calls AI phonetics coach (user API key or server public free open-source model)
       for actionable IPA / stress / linking diagnostics.
    """
    alignment = align_shadowing_words(target_sentence, spoken_transcript)
    spoken_words = len([w for w in spoken_transcript.strip().split() if w])
    wpm = round((spoken_words / duration_sec) * 60) if duration_sec >= 1.5 and spoken_words > 0 else 0
    conf_pct = round(asr_confidence * 100) if 0 < asr_confidence <= 1.0 else round(asr_confidence)

    base_metrics = {
        "accuracy_pct": alignment["accuracy_pct"],
        "wpm": wpm,
        "duration_sec": round(duration_sec, 1),
        "confidence_pct": conf_pct,
        "tokens": alignment["tokens"],
        "mismatches": alignment["mismatches"],
    }

    try:
        client, model, base_url = _get_client_and_model(
            llm_override, fast_timeout=True, user_space=user_space
        )
    except RuntimeError:
        # Graceful local-only alignment result if no AI key & no public pool yet
        return {
            "metrics": base_metrics,
            "ai_used": False,
            "feedback": {
                "score_100": alignment["accuracy_pct"],
                "word_issues": [
                    {
                        "word": m["target"],
                        "ipa": "",
                        "fix": "重听原句，注意重音与词尾辅音清晰收尾",
                    }
                    for m in alignment["mismatches"][:3]
                ],
                "fluency_tip": (
                    f"当前语速约 {wpm} WPM（参考自然朗读 130–155 WPM），按意群连贯停顿即可。"
                    if wpm
                    else "建议跟原声按意群连贯读完，减少词间卡顿。"
                ),
            },
        }

    mismatch_text = (
        "\n".join(f"- 原词: {m['target']} -> 识别成了: {m['heard']}" for m in alignment["mismatches"][:6])
        or "无明显词级偏差"
    )

    prompt = f"""你是英语语音教练。请对学习者的单句跟读给出【精简、直击要点】的发音与朗读流畅度点评，不要写冗长客套话。

原句：{target_sentence}
识别文本：{spoken_transcript}
统计：词级准确度 {alignment['accuracy_pct']}%｜语速 {wpm} WPM（参考 130~155 WPM）｜耗时 {duration_sec:.1f}s
偏差词：
{mismatch_text}

严格返回合法 JSON（字符串值内部严禁英文双引号 "，音标用 /.../）：
{{
  "score_100": 85,
  "word_issues": [
    {{
      "word": "最多挑 2~3 个最需要纠偏的词（全对时仅给 1 个重音/连读打磨词）",
      "ipa": "/音标/",
      "fix": "12~22字极简改法，只说重音/元音/词尾音或连读要点"
    }}
  ],
  "fluency_tip": "1句 20~38 字精简流畅度建议：结合 {wpm} WPM 语速指出停顿、连读或节奏优化点"
}}"""

    try:
        fb = await _chat_json(
            client,
            model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.25,
        )
        if isinstance(fb.get("word_issues"), list):
            fb["word_issues"] = fb["word_issues"][:3]
        if not fb.get("fluency_tip") and fb.get("rhythm_tip"):
            fb["fluency_tip"] = fb["rhythm_tip"]
        return {"metrics": base_metrics, "ai_used": True, "feedback": fb}
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


async def generate_drill_set_via_agent(
    exam: str = "cet6",
    skill: str = "listening",
    topic_hint: str = "",
    section_type: str = "",
    target_level: int = 3,
    source_mode: str = "web_real",
    existing_titles: list[str] | None = None,
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
) -> dict[str, Any]:
    """
    Dual-mode Drill Set Sourcing:
    - source_mode == 'web_real':
        Tier 1: Deterministic verbatim CET-6 Reading archive (Section A 短文选词 / Section B 段落匹配 / Section C 仔细阅读).
        Tier 2: Official Google Search Grounding via Gemini API (IELTS Listening/Reading & CET-6 Listening).
        Tier 3: Concise open-web search fallback.
    - source_mode == 'ai_mock': AI-synthesized high-fidelity simulation drill (supports mcq / banked_cloze / para_matching).
    """
    avoid = "、".join((existing_titles or [])[-12:]) or "无"
    hint = topic_hint.strip()
    exam_name = "大学英语六级 (CET-6)" if exam == "cet6" else "雅思学术类 (IELTS Academic)"
    sec_label = section_type.strip()
    if not sec_label:
        if exam == "cet6":
            sec_label = "Section C · 学术讲座" if skill == "listening" else "Section C · 仔细阅读 Passage 1"
        else:
            sec_label = "Part 4 · 大学学术讲座" if skill == "listening" else "Passage 2 · 跨学科研究阅读"

    sec_low = f"{sec_label} {hint}".lower()
    is_banked_cloze = exam == "cet6" and skill == "reading" and any(
        k in sec_low for k in ("选词", "短文选词", "完形", "section a", "banked")
    )
    is_para_matching = exam == "cet6" and skill == "reading" and any(
        k in sec_low for k in ("段落匹配", "信息匹配", "长篇阅读", "section b", "matching")
    )

    is_web_real = source_mode == "web_real"
    if is_web_real:
        # Tier 1: Deterministic verbatim past-paper archives
        # 1A: CET-6 Reading (Section A 短文选词 / Section B 段落匹配 / Section C 仔细阅读)
        if exam == "cet6" and skill == "reading":
            archived = await fetch_cet6_real_reading_drill(
                section_type=sec_label,
                topic_hint=hint,
                existing_titles=existing_titles,
            )
            if archived:
                return archived

        # 1B: IELTS Academic Reading (open REST archive -> LLM packages verbatim passage & official Q/A)
        if exam == "ielts" and skill == "reading":
            ielts_ev = await fetch_ielts_real_reading_evidence(
                section_type=sec_label,
                topic_hint=hint,
                existing_titles=existing_titles,
            )
            if ielts_ev:
                client, model, base_url = _get_client_and_model(llm_override, user_space=user_space)
                pack_prompt = f"""你是严谨的雅思阅读真题整理编辑。下方是一篇从公开雅思真题库实时抓取的真实雅思学术阅读原题（含文章、考题与标准答案）：
【来源标题】：{ielts_ev['title']}
【来源链接】：{ielts_ev['url']}
【真实考题原文】：
{ielts_ev['content']}

请忠实基于以上真实原文整理成一套可直接在线判分的阅读练习题：
1. passage_text 保留该篇真题文章的核心完整英文段落（建议保留前 4~6 个完整核心段落，约 320~480 词，不要改写或编造）。
2. questions 严格从原文对应的真实考题中挑选 4~5 道（支持 TRUE / FALSE / NOT GIVEN 或 A/B/C/D 四选一），保留真实答案与中文定位解析。
3. JSON 字符串内部严禁出现未转义英文双引号 "，如需引用请用单引号或「」。

严格返回合法 JSON：
{{
  "year_group": "🌐 联网真题 · IELTS Academic",
  "section_code": "{sec_label}",
  "badge": "🌐 联网真题 · {sec_label}",
  "title": "英文主标题（简明中文副标题）",
  "source_note": "联网提取自公开雅思阅读真题库（{ielts_ev['title'][:40]}）",
  "passage_text": "忠实保留的真实雅思阅读英文段落",
  "questions": [
    {{
      "q": "1. 真实题干（若是 TFNG 题请注明 TRUE / FALSE / NOT GIVEN）",
      "options": ["A) TRUE", "B) FALSE", "C) NOT GIVEN"],
      "answer": 0,
      "explanation": "精准中文定位解析（35~70字）"
    }}
  ]
}}"""
                try:
                    packed = await _chat_json(client, model, messages=[{"role": "user", "content": pack_prompt}], temperature=0.15)
                    if len(str(packed.get("passage_text") or "").strip()) >= 120 and (packed.get("questions") or []):
                        packed["source_type"] = "web_real"
                        packed["source_url"] = ielts_ev["url"]
                        packed["drill_type"] = "mcq"
                        if not str(packed.get("badge") or "").startswith("🌐"):
                            packed["badge"] = f"🌐 联网真题 · {sec_label}"
                        # Sanitize & return directly
                        qs_clean = []
                        for qi, it in enumerate(packed.get("questions") or [], 1):
                            opts = [str(o) for o in (it.get("options") or [])]
                            if len(opts) < 2:
                                continue
                            ans = int(it.get("answer", 0))
                            if ans < 0 or ans >= len(opts):
                                ans = 0
                            qs_clean.append({
                                "q": str(it.get("q") or f"{qi}. Question {qi}"),
                                "options": opts,
                                "answer": ans,
                                "explanation": str(it.get("explanation") or ""),
                            })
                        if qs_clean:
                            packed["questions"] = qs_clean
                            packed["voice"] = "en-GB-RyanNeural"
                            return packed
                except Exception:
                    pass

        # Tier 2: Official Google Search Grounding via Gemini API (IELTS Listening/Reading & CET-6 Listening)
        gemini_creds = _try_get_gemini_grounding_creds(llm_override, user_space=user_space)
        if exam == "cet6":
            search_q = f"{hint} 六级听力原文真题" if hint else "2024年12月 六级听力原文真题"
        else:
            skill_tag = "Listening transcript questions" if skill == "listening" else "Reading passage questions answers"
            search_q = f"{hint} IELTS {skill_tag}" if hint else f"Cambridge IELTS 18 Test 1 {skill_tag}"

        real_json_schema = f"""{{
  "found_real": true,
  "source_url": "检索到的真实真题网页 URL",
  "year_group": "具体年份与套别或剑桥册数与Test（如：2024年12月 · 六级第1套 / 剑桥雅思18 · Test 2）",
  "section_code": "{sec_label}",
  "badge": "🌐 联网真题 · {sec_label}",
  "title": "英文主标题（中文副标题）",
  "source_note": "标注「🌐 联网检索真题」+ 具体真实考次/分部与核心考点提示（50字以内）",
  "passage_text": "从检索结果中忠实提取的完整真实英文{'听力原文（对话保留 M:/W: 标识）' if skill == 'listening' else '阅读文章'}",
  "questions": [
    {{
      "q": "1. 真实英文题干",
      "options": ["A) 选项一", "B) 选项二", "C) 选项三", "D) 选项四"],
      "answer": 1,
      "explanation": "精准中文真题解析：标明原文定位句与正确/干扰项排除理由（35~70字）"
    }}
  ]
}}"""

        data: dict[str, Any] | None = None
        if gemini_creds:
            g_key, g_model = gemini_creds
            g_prompt = f"""你是严谨的{exam_name}真题库采编员。请立刻使用 Google Search 检索真实公开真题并忠实整理成可在线判分的套题：
- 目标考试与分部：{exam_name} · {sec_label}（{'听力' if skill == 'listening' else '阅读'}）
- 检索目标：{hint or search_q}
- 避开已有题目：{avoid}

要求：
1. 必须基于 Google Search 检索到的真实公开真题网页提取完整英文原文与至少 3 道真实考题及标准答案。
2. 若谷歌搜索确实检索到可核验的真题原文与考题，设 "found_real": true；若找不到，必须返回 {{"found_real": false}}，严禁编造。
3. 只返回严格合法 JSON（字符串内部严禁出现未转义英文双引号 "）：
{real_json_schema}"""
            try:
                g_data, g_urls = await _gemini_google_search_json(g_key, g_model, g_prompt, temperature=0.15)
                if g_data.get("found_real") and len(str(g_data.get("passage_text") or "").strip()) >= 80:
                    g_data["source_type"] = "web_real"
                    g_data["source_url"] = g_urls[0] if g_urls else str(g_data.get("source_url") or "").strip()
                    if not str(g_data.get("badge") or "").startswith("🌐"):
                        g_data["badge"] = f"🌐 联网真题 · {sec_label}"
                    data = g_data
            except Exception:
                data = None

        # Tier 3: Clean concise open-web search fallback (when Gemini grounding is unavailable or returned nothing)
        if data is None:
            client, model, base_url = _get_client_and_model(llm_override, user_space=user_space)
            evidence = await _web_search_real_exam(search_q, max_pages=3)
            if not evidence:
                raise RuntimeError(
                    "联网暂未检索到该考次的公开真题网页（六级阅读/短文选词/段落匹配请填具体年份如「2025年12月」即可秒提官方原卷；"
                    "雅思与六级听力推荐在【设置】启用站内免费 Gemini 通道调用官方谷歌搜索，或切至「✨ AI 高仿模拟」模式）。"
                )
            evidence_text = _format_web_evidence_block(evidence)
            valid_urls = {e["url"] for e in evidence}
            prompt = f"""你是严谨的{exam_name}真题库采编员。请只能从下方【网页材料】中忠实提取真实真题原文与考题：
- 目标考试与分部：{exam_name} · {sec_label}
- 用户检索词：{hint or search_q}
- 避开已有题目：{avoid}

【联网实时检索到的网页材料】
{evidence_text}

原则：仅当材料包含完整真实英文原文与至少 2 道真实考题时设 "found_real": true；否则必须返回 {{"found_real": false}}，严禁编造。
严格返回合法 JSON（字符串值内部严禁出现未转义英文双引号 "）：
{real_json_schema}"""
            try:
                data = await _chat_json(client, model, messages=[{"role": "user", "content": prompt}], temperature=0.15)
            except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
                raise _format_llm_network_error(exc, base_url) from exc

            if not data.get("found_real") or len(str(data.get("passage_text") or "").strip()) < 80:
                raise RuntimeError(
                    "联网检索到的网页中暂未包含可完整核验的该场次真题原文与题目，已拒绝编造。"
                    "建议换更具体的年份/套别重试，或切换为「✨ AI 高仿模拟」模式按该 Section 立刻组卷。"
                )
            picked_url = str(data.get("source_url") or "").strip()
            if picked_url not in valid_urls:
                picked_url = evidence[0]["url"]
            data["source_type"] = "web_real"
            data["source_url"] = picked_url
            if not str(data.get("badge") or "").startswith("🌐"):
                data["badge"] = f"🌐 联网真题 · {sec_label}"
    else:
        client, model, base_url = _get_client_and_model(llm_override, user_space=user_space)
        level_map = {
            1: "Lv.1 · 基础入门（词汇常见、句式直接，约 B2 初阶 / 雅思 6.0）",
            2: "Lv.2 · 考场标准（贴合真实平均难度，约 B2+ / 雅思 6.5）",
            3: "Lv.3 · 进阶较难（高频同义替换与隐含推理，约 C1 / 雅思 7.0）",
            4: "Lv.4 · 高分攻坚（高密度学术词汇与长难句思辨，约 C1+ / 雅思 7.5+）",
        }
        level_desc = level_map.get(max(1, min(4, int(target_level or 3))), level_map[3])
        req_clause = (
            f"用户指定定制模拟主题或风格方向：「{hint}」（原创高仿真模拟卷，不冒充官方逐字原题）"
            if hint
            else "请自主挑选近三年高频热点话题原创命题"
        )

        if is_banked_cloze:
            prompt = f"""你是资深大学英语六级（CET-6）命题专家。请原创一套严格对标六级 Part III Section A 的「短文选词（15选10 选词填空）」AI 高仿模拟卷。
- 目标难度：{level_desc}
- {req_clause}
- 严禁重复已有题目：{avoid}

结构要求：
1. passage_text 为 240~290 词分 3 段的自然英文文章，内含恰好 10 个空格，标记为 ___(26)___ 到 ___(35)___。
2. word_bank 为恰好 15 个按字母排序的候选词：["A) word1", "B) word2", ..., "O) word15"]（10 个正解词 + 5 个同词性干扰词，10 个空答案互不重复）。
3. questions 包含 10 项（对应第 26~35 空），每项的 answer 为 0~14（对应 A~O 的索引），explanation 用简洁中文说明该空词性判断与语境依据（25~50字）。

严格返回合法 JSON（字符串内部严禁出现英文双引号 "）：
{{
  "year_group": "AI 高仿模拟卷 · 六级",
  "section_code": "Section A · 短文选词（15选10）",
  "badge": "AI 高仿模拟 · 短文选词",
  "title": "英文主标题（中文副标题）",
  "source_note": "AI 高仿模拟卷 · 六级 Section A 短文选词（15选10）",
  "drill_type": "banked_cloze",
  "word_bank": ["A) word1", "B) word2", "...共15项到 O)"],
  "passage_text": "包含 ___(26)___ 到 ___(35)___ 的完整三段英文短文",
  "questions": [
    {{
      "q": "第 26 空：包含 ___(26)___ 的所在短句",
      "answer": 7,
      "explanation": "此处位于系动词与形容词之间需填副词，结合句意选 H。"
    }}
  ]
}}"""
        elif is_para_matching:
            prompt = f"""你是资深大学英语六级（CET-6）命题专家。请原创一套严格对标六级 Part III Section B 的「段落匹配（长篇阅读信息匹配）」AI 高仿模拟卷。
- 目标难度：{level_desc}
- {req_clause}
- 严禁重复已有题目：{avoid}

结构要求：
1. passage_text 包含 10 段带字母编号的英文长文，每段以 [A] ~ [J] 开头并用空行分隔（每段约 70~95 词）。
2. para_letters 为 ["A","B","C","D","E","F","G","H","I","J"]。
3. questions 为 8~10 条信息陈述句（题号 36. 起），每条用同义改写对应某一段落，answer 为 0~9（对应 A~J 段落索引），explanation 写明对应段落与同义替换定位词。

严格返回合法 JSON（字符串内部严禁出现英文双引号 "）：
{{
  "year_group": "AI 高仿模拟卷 · 六级",
  "section_code": "Section B · 段落匹配（长篇阅读）",
  "badge": "AI 高仿模拟 · 段落匹配",
  "title": "英文主标题（中文副标题）",
  "source_note": "AI 高仿模拟卷 · 六级 Section B 段落匹配（长篇阅读）",
  "drill_type": "para_matching",
  "para_letters": ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"],
  "passage_text": "[A] First paragraph...\\n\\n[B] Second paragraph...",
  "questions": [
    {{
      "q": "36. 英文信息匹配陈述句",
      "answer": 2,
      "explanation": "定位 [C] 段：陈述句中的核心概念与该段同义改写完全对应。"
    }}
  ]
}}"""
        else:
            is_dialogue = any(k in sec_label.lower() for k in ("section a", "长对话", "part 1", "part 3", "讨论", "对话"))
            if skill == "listening":
                if is_dialogue:
                    skill_desc = f"{sec_label}（双人真实对话，必须使用 'M: ...' / 'W: ...' 或 'Tutor: ...' / 'Student: ...' 轮流对话格式，总计 180~230 词 + 3~4 道标准选择题）"
                else:
                    skill_desc = f"{sec_label}（适合直接朗读的 190~240 词自然英文独白/篇章/讲座 + 3~4 道标准听力选择题）"
            else:
                skill_desc = (
                    f"{sec_label}（230~280 词分 2~3 段 + 4 道含 TRUE/FALSE/NOT GIVEN 与单选的雅思阅读题）"
                    if exam == "ielts"
                    else f"{sec_label}（230~270 词分 2~3 段 + 4 道标准六级深度阅读四选一题目）"
                )

            prompt = f"""你是资深{exam_name}命题专家。请为考生编制一套高质量、严格对标真实试卷分部结构、可直接在线刷题判分的 AI 高仿模拟客观练习套题。
- 考试与具体分部：{exam_name} · {skill_desc}
- 目标难度档位：{level_desc}
- {req_clause}
- 严禁重复以下已有题目：{avoid}

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号或「」）：
{{
  "year_group": "简短归类标签，如：AI 高仿模拟卷 · 六级 / AI 高仿模拟卷 · 雅思",
  "section_code": "{sec_label}",
  "badge": "AI 高仿模拟 · {sec_label}",
  "title": "英文主标题（中文副标题）",
  "source_note": "明确标注「AI 高仿模拟卷」及具体分部 {sec_label}、难度档位与考点说明（45字以内）",
  "passage_text": "完整的英文听力原文（若是对话请按行用 W:/M: 标注）或阅读文章（阅读可用换行分段）",
  "questions": [
    {{
      "q": "1. 清晰的英文题干",
      "options": ["A) 选项一", "B) 选项二", "C) 选项三", "D) 选项四"],
      "answer": 1,
      "explanation": "精准中文解析：明确指出原文定位句与正确/干扰项排除理由（35~70字）"
    }}
  ]
}}"""
        try:
            data = await _chat_json(
                client,
                model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.65,
            )
            data["source_type"] = "ai_mock"
            data["source_url"] = ""
        except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
            raise _format_llm_network_error(exc, base_url) from exc

    # Sanitize questions defensively (supports mcq, banked_cloze, para_matching)
    dtype = data.get("drill_type") or ("banked_cloze" if is_banked_cloze else "para_matching" if is_para_matching else "mcq")
    word_bank = [str(w) for w in (data.get("word_bank") or [])]
    para_letters = [str(p) for p in (data.get("para_letters") or [])]

    qs = []
    for idx, item in enumerate(data.get("questions") or [], 1):
        opts = [str(o) for o in (item.get("options") or [])]
        if dtype == "banked_cloze" and not opts and word_bank:
            opts = word_bank
        elif dtype == "para_matching" and not opts and para_letters:
            opts = [f"{ltr} 段" for ltr in para_letters]
        if len(opts) < 2:
            continue
        ans = int(item.get("answer", 0))
        if ans < 0 or ans >= len(opts):
            ans = 0
        qs.append(
            {
                "q": str(item.get("q") or f"{idx}. Question {idx}"),
                "options": opts,
                "answer": ans,
                "explanation": str(item.get("explanation") or ""),
            }
        )
    if not qs:
        raise RuntimeError("未能整理出有效题目，请重试一次或切换模式。")
    data["drill_type"] = dtype
    if word_bank:
        data["word_bank"] = word_bank
    if para_letters:
        data["para_letters"] = para_letters
    data["questions"] = qs
    data["voice"] = "en-GB-RyanNeural" if exam == "ielts" else "en-US-AriaNeural"
    return data


def _is_text_only_asr_provider(base_url: str) -> bool:
    low = (base_url or "").strip().lower()
    return any(tok in low for tok in ("deepseek.com", "openrouter.ai", ":11434", "ollama"))


def _resolve_asr_credentials(
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
    asr_override: dict[str, str] | None = None,
) -> tuple[str, str, str]:
    """
    Resolve ASR credentials with priority:
    1. Dedicated ASR key/base_url (request header X-ASR-* or saved settings asr_*), so DeepSeek chat users
       can keep DeepSeek for text while plugging in a free SiliconFlow/Groq/DashScope key just for voice.
    2. Main LLM credentials (if the provider supports audio transcription).
    3. Station PUBLIC_FREE_API_KEY fallback (if configured and ASR-capable).
    """
    asr_ov = asr_override or {}
    override = llm_override or {}
    settings = get_settings()

    asr_key = (asr_ov.get("api_key") or "").strip() or (settings.get("asr_api_key") or "").strip()
    asr_base = (asr_ov.get("base_url") or "").strip() or (settings.get("asr_base_url") or "").strip()
    if asr_key and asr_base:
        return asr_key, asr_base, ""

    req_provider = (override.get("provider") or "").strip().lower()
    req_base = (override.get("base_url") or "").strip()
    req_key = (override.get("api_key") or "").strip()
    req_model = (override.get("model") or "").strip()

    use_public_free = (
        req_provider == "public_free"
        or req_base == "__PUBLIC_FREE__"
        or (not req_key and not settings.get("llm_api_key", "").strip() and bool(PUBLIC_FREE_API_KEY))
    )
    if use_public_free:
        if not PUBLIC_FREE_API_KEY:
            raise RuntimeError(
                "[ASR_UNSUPPORTED_PROVIDER] 当前未配置可用的语音转写 API Key。"
                "你可以在右上角【设置】→「语音转写专用通道」填入免费的硅基流动或 Groq Key，或直接用录音回放 / Win+H 系统语音输入完成跟读。"
            )
        _consume_public_quota(user_space)
        return PUBLIC_FREE_API_KEY, PUBLIC_FREE_BASE_URL, PUBLIC_FREE_MODEL

    base_url = req_base or settings.get("llm_base_url", "").strip() or "https://api.deepseek.com"
    model = req_model or settings.get("llm_model", "").strip() or "deepseek-chat"
    api_key = req_key or settings.get("llm_api_key", "").strip()

    if _is_text_only_asr_provider(base_url):
        if PUBLIC_FREE_API_KEY and not _is_text_only_asr_provider(PUBLIC_FREE_BASE_URL):
            _consume_public_quota(user_space)
            return PUBLIC_FREE_API_KEY, PUBLIC_FREE_BASE_URL, PUBLIC_FREE_MODEL
        raise RuntimeError(
            f"[ASR_UNSUPPORTED_PROVIDER] 当前主接口（{base_url}）为纯文本模型，不提供语音转写接口。"
            "你可以在下方直接回听录音自评、按 Win+H 系统语音输入后让 DeepSeek 评分，或在右上角【设置】单独填写免费的硅基流动/Groq 语音转写 Key。"
        )

    if not api_key:
        raise RuntimeError(
            "[ASR_UNSUPPORTED_PROVIDER] 尚未配置语音转写 API Key。"
            "请在右上角【设置】配置硅基流动 / Groq / 阿里云百炼语音转写 Key，或直接使用录音回放与 Win+H 语音输入。"
        )
    return api_key, base_url, model


def _normalize_audio_meta(filename: str | None, mime_type: str | None) -> tuple[str, str, str]:
    """Return (safe_filename, full_mime, base_mime) honoring real uploaded MIME type and extension."""
    raw_mime = (mime_type or "").strip().lower()
    base_mime = raw_mime.split(";")[0].strip()
    raw_name = (filename or "").strip()

    ext = ""
    if "." in raw_name:
        ext = "." + raw_name.rsplit(".", 1)[-1].lower()
    if ext not in (".webm", ".mp4", ".m4a", ".aac", ".ogg", ".wav", ".mp3"):
        if "mp4" in base_mime:
            ext = ".mp4"
        elif "aac" in base_mime or "m4a" in base_mime:
            ext = ".m4a"
        elif "ogg" in base_mime:
            ext = ".ogg"
        elif "wav" in base_mime:
            ext = ".wav"
        elif "mpeg" in base_mime or "mp3" in base_mime:
            ext = ".mp3"
        else:
            ext = ".webm"

    if not base_mime or base_mime == "application/octet-stream":
        mime_by_ext = {
            ".webm": "audio/webm",
            ".mp4": "audio/mp4",
            ".m4a": "audio/aac",
            ".aac": "audio/aac",
            ".ogg": "audio/ogg",
            ".wav": "audio/wav",
            ".mp3": "audio/mpeg",
        }
        base_mime = mime_by_ext.get(ext, "audio/webm")
        full_mime = base_mime
    else:
        full_mime = raw_mime or base_mime

    safe_name = f"recording{ext}"
    return safe_name, full_mime, base_mime


async def transcribe_audio(
    audio_bytes: bytes,
    filename: str | None = None,
    mime_type: str | None = None,
    lang: str = "en",
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
    asr_override: dict[str, str] | None = None,
) -> dict[str, str]:
    """
    Cross-platform backend ASR forwarder:
    - Preserves real uploaded MIME type & extension (.webm / .mp4 / .m4a).
    - Supports dedicated ASR key (X-ASR-*) or reuses ASR-capable LLM key (Groq whisper-large-v3-turbo,
      Aliyun Bailian DashScope, Google Gemini audio, SiliconFlow SenseVoice, or OpenAI-compatible).
    - Strictly returns {"text": "..."}.
    """
    if not audio_bytes or len(audio_bytes) < 64:
        return {"text": ""}

    api_key, base_url, model = _resolve_asr_credentials(
        llm_override, user_space=user_space, asr_override=asr_override
    )
    safe_name, full_mime, base_mime = _normalize_audio_meta(filename, mime_type)
    low_base = base_url.lower().rstrip("/")
    lang_short = (lang or "en").split("-")[0].strip().lower() or "en"
    is_campus = _is_campus_or_local_url(base_url)

    async with httpx.AsyncClient(timeout=28.0, trust_env=not is_campus) as client:
        # 1. Groq Whisper (whisper-large-v3-turbo) — preferred ultra-fast public Whisper
        if "groq.com" in low_base:
            endpoint = f"{low_base}/audio/transcriptions"
            resp = await client.post(
                endpoint,
                headers={"Authorization": f"Bearer {api_key}"},
                files={"file": (safe_name, audio_bytes, full_mime)},
                data={
                    "model": "whisper-large-v3-turbo",
                    "language": lang_short,
                    "response_format": "json",
                },
            )
            if resp.status_code != 200:
                raise RuntimeError(f"Groq 语音转写失败（HTTP {resp.status_code}），请检查 API Key 或网络状态。")
            return {"text": str(resp.json().get("text") or "").strip()}

        # 2. Aliyun Bailian / DashScope (qwen3-asr-flash via OpenAI-compatible multimodal chat)
        if "dashscope.aliyuncs.com" in low_base:
            chat_base = low_base if low_base.endswith("/v1") else "https://dashscope.aliyuncs.com/compatible-mode/v1"
            endpoint = f"{chat_base}/chat/completions"
            b64 = base64.b64encode(audio_bytes).decode("ascii")
            fmt = safe_name.rsplit(".", 1)[-1]
            payload = {
                "model": "qwen3-asr-flash",
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "input_audio",
                                "input_audio": {
                                    "data": f"data:{base_mime};base64,{b64}",
                                    "format": fmt,
                                },
                            }
                        ],
                    }
                ],
                "extra_body": {"asr_options": {"language": lang_short, "enable_itn": True}},
            }
            resp = await client.post(
                endpoint,
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json=payload,
            )
            if resp.status_code != 200:
                # Fallback to qwen-audio-turbo if qwen3-asr-flash is not enabled on this Bailian account
                payload["model"] = "qwen-audio-turbo"
                payload.pop("extra_body", None)
                payload["messages"][0]["content"].append(
                    {"type": "text", "text": "Transcribe the spoken English accurately. Output ONLY the transcript text."}
                )
                resp = await client.post(
                    endpoint,
                    headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                    json=payload,
                )
            if resp.status_code != 200:
                raise RuntimeError(f"阿里云百炼语音识别失败（HTTP {resp.status_code}），请确认账号已开通语音识别模型。")
            body = resp.json()
            text = (body.get("choices") or [{}])[0].get("message", {}).get("content") or ""
            return {"text": str(text).strip()}

        # 3. Google Gemini native multimodal audio transcription (works with station free Gemini channel!)
        if "generativelanguage.googleapis.com" in low_base:
            gemini_model = model if "gemini" in model.lower() else "gemini-2.5-flash-lite"
            endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{gemini_model}:generateContent"
            b64 = base64.b64encode(audio_bytes).decode("ascii")
            gemini_mime = base_mime if base_mime in ("audio/webm", "audio/mp4", "audio/aac", "audio/ogg", "audio/wav", "audio/mpeg") else "audio/webm"
            resp = await client.post(
                endpoint,
                headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                json={
                    "contents": [
                        {
                            "parts": [
                                {
                                    "text": (
                                        f"Transcribe the spoken audio ({lang}) faithfully word-for-word. "
                                        "Output ONLY the raw transcript text with proper punctuation, no explanations or quotes. "
                                        "If there is only silence/noise, output an empty string."
                                    )
                                },
                                {"inline_data": {"mime_type": gemini_mime, "data": b64}},
                            ]
                        }
                    ],
                    "generationConfig": {"temperature": 0},
                },
            )
            if resp.status_code != 200:
                raise RuntimeError(f"Gemini 语音转写失败（HTTP {resp.status_code}），请稍后重试或在设置中配置 Groq Key。")
            cands = resp.json().get("candidates") or []
            parts = (cands[0].get("content", {}).get("parts") if cands else None) or []
            text = "".join(str(p.get("text") or "") for p in parts).strip()
            return {"text": text}

        # 4. SiliconFlow or generic OpenAI-compatible /audio/transcriptions endpoint
        asr_model = "FunAudioLLM/SenseVoiceSmall" if "siliconflow" in low_base else "whisper-1"
        endpoint = f"{low_base}/audio/transcriptions"
        try:
            resp = await client.post(
                endpoint,
                headers={"Authorization": f"Bearer {api_key}"},
                files={"file": (safe_name, audio_bytes, full_mime)},
                data={"model": asr_model, "language": lang_short},
            )
        except (httpx.TimeoutException, httpx.ConnectError) as exc:
            raise _format_llm_network_error(exc, base_url) from exc

        if resp.status_code != 200:
            raise RuntimeError(
                f"当前配置的接口（{base_url}）不支持语音转写（HTTP {resp.status_code}）。"
                "请在右上角【设置】切换为 Groq（whisper-large-v3-turbo）、阿里云百炼、硅基流动或站内免费通道以启用录音转写。"
            )
        data = resp.json()
        return {"text": str(data.get("text") or "").strip()}


def _format_option_label(options: list[Any], idx: int | None) -> str:
    if idx is None or idx < 0:
        return "未作答"
    if 0 <= idx < len(options):
        return str(options[idx])
    return f"选项 #{idx + 1}"


async def explain_drill_questions(
    title: str,
    exam: str,
    skill: str,
    drill_type: str,
    passage_text: str,
    questions: list[dict[str, Any]],
    user_answers: dict[str, int] | None = None,
    word_bank: list[str] | None = None,
    target_indices: list[int] | None = None,
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
) -> dict[str, Any]:
    """Generate structured per-question deep explanations with wrong-choice diagnosis."""
    client, model, _ = _get_client_and_model(llm_override=llm_override, user_space=user_space)
    ans_map = user_answers or {}
    wb = word_bank or []
    total_q = len(questions)
    if total_q == 0:
        return {"overall_summary": "", "items": [], "model": model}

    if target_indices is not None:
        indices = sorted({int(i) for i in target_indices if 0 <= int(i) < total_q})
    else:
        indices = list(range(total_q))
    if not indices:
        return {"overall_summary": "", "items": [], "model": model}

    is_single = len(indices) == 1
    exam_label = "雅思 (IELTS)" if str(exam).lower() == "ielts" else "大学英语六级 (CET-6)"
    skill_label = "听力" if str(skill).lower() == "listening" else "阅读"
    dtype_map = {
        "banked_cloze": "短文选词填空（15选10）",
        "para_matching": "长篇阅读段落匹配",
        "mcq": "单项选择题",
    }
    dtype_label = dtype_map.get(str(drill_type).lower(), "单项选择题")
    trimmed_passage = (passage_text or "").strip()[:9500]

    def _build_q_block(batch_indices: list[int]) -> str:
        lines: list[str] = []
        for qi in batch_indices:
            q = questions[qi] if qi < len(questions) else {}
            opts = q.get("options") or wb or []
            ans_idx = q.get("answer")
            picked_raw = ans_map.get(str(qi))
            if picked_raw is None and qi in ans_map:  # type: ignore[operator]
                picked_raw = ans_map[qi]  # type: ignore[index]
            picked_idx = int(picked_raw) if picked_raw is not None else None
            is_correct = picked_idx is not None and ans_idx is not None and int(picked_idx) == int(ans_idx)
            status = "答对" if is_correct else ("答错" if picked_idx is not None else "未作答")
            correct_text = _format_option_label(opts, int(ans_idx) if ans_idx is not None else None)
            picked_text = _format_option_label(opts, picked_idx)
            opt_preview = ""
            if str(drill_type).lower() == "mcq" and opts:
                opt_preview = "\n    选项：" + " | ".join(str(o) for o in opts[:6])
            lines.append(
                f"  - index={qi}（第 {qi + 1} 题，考生{status}）\n"
                f"    题干：{str(q.get('q') or '')}{opt_preview}\n"
                f"    正确答案：{correct_text}\n"
                f"    考生所选：{picked_text}"
            )
        return "\n".join(lines)

    async def _run_batch(batch_indices: list[int], need_summary: bool) -> dict[str, Any]:
        wb_line = f"\n候选词库：{', '.join(wb[:20])}\n" if wb and str(drill_type).lower() == "banked_cloze" else ""
        if len(batch_indices) == 1 and not need_summary:
            target_i = batch_indices[0]
            prompt = f"""你是资深{exam_label}{skill_label}阅卷与教研老师。请结合原文，为下面这 1 道{dtype_label}输出精准、克制、直击考点的精析（简体中文，引用原文定位句保留英文）。

套题标题：{title}
{wb_line}
【原文】
{trimmed_passage}

【待解析题目（含考生实际作答）】
{_build_q_block(batch_indices)}

严格要求：
1. 直接输出单个合法 JSON 对象（不要输出额外文字或 markdown）。
2. JSON 字符串值内部严禁使用英文半角双引号 "，如需引用英文短语或强调词请一律改用单引号 ' 或中文引号「」，避免破坏 JSON 结构。
{{
  "index": {target_i},
  "evidence_quote": "原文中直接支撑本题的英文定位句或核心片段（逐字引用，勿编造）",
  "correct_reason": "1~2 句说清正确答案为何成立（选词题须点出词性与上下文逻辑；匹配题须点出同义对应）",
  "distractor_diagnosis": "若考生答错，直击考生所选为何是干扰项；若考生答对，点出最易误选的一个干扰陷阱",
  "key_vocab_paraphrase": "1~2 组核心同义替换或高频考点搭配"
}}"""
            data = await _chat_json(
                client,
                model,
                messages=[
                    {"role": "system", "content": "You are a precise CET-6/IELTS reading and listening coach. Always return valid JSON."},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.25,
            )
            if isinstance(data.get("items"), list) and data["items"]:
                return {"overall_summary": "", "items": data["items"]}
            if any(data.get(k) for k in ("evidence_quote", "correct_reason", "distractor_diagnosis", "key_vocab_paraphrase")):
                return {"overall_summary": "", "items": [{**data, "index": target_i}]}
            return {"overall_summary": "", "items": []}

        summary_rule = (
            "\"overall_summary\": \"1~2 句整套作答诊断总结（结合错题分布给出具体提分动作，不要空话套话）\","
            if need_summary
            else "\"overall_summary\": \"\","
        )
        prompt = f"""你是资深{exam_label}{skill_label}阅卷与教研老师。请结合原文，为以下{dtype_label}题目输出精准、克制、直击考点的逐题精析（简体中文，引用原文定位句保留英文）。

套题标题：{title}
{wb_line}
【原文】
{trimmed_passage}

【待解析题目（含考生实际作答）】
{_build_q_block(batch_indices)}

严格要求：
1. 必须严格返回合法 JSON，包含 "overall_summary" 和 "items" 数组，"items" 必须覆盖上述每一个 index。
2. JSON 字符串值内部严禁使用英文半角双引号 "，如需引用英文短语或强调词请一律改用单引号 ' 或中文引号「」，确保每个字段语义完整。
3. 每道题的字段必须精炼扎实、拒绝废话：
   - "index": 整数题号（与输入 index 完全一致）
   - "evidence_quote": 原文中支撑该题的直接英文定位句或关键短语（尽量逐字引用原文 1 句或核心片段，不要编造）
   - "correct_reason": 1~2 句说清正确答案为何成立（选词题须点出空缺处的语法词性与上下文逻辑；匹配题须点出段落核心同义对应）
   - "distractor_diagnosis": 若考生答错，优先直击「考生所选」为何是干扰项（如偷换概念、过度推断、时态/词性不符、未提及）；若考生答对，则点出本题最容易误选的一个干扰陷阱
   - "key_vocab_paraphrase": 1~2 组核心同义替换或高频考点搭配（如 suppress melatonin ≈ disrupt sleep hormones），简明扼要

输出 JSON 格式：
{{
  {summary_rule}
  "items": [
    {{
      "index": {batch_indices[0]},
      "evidence_quote": "...",
      "correct_reason": "...",
      "distractor_diagnosis": "...",
      "key_vocab_paraphrase": "..."
    }}
  ]
}}"""
        return await _chat_json(
            client,
            model,
            messages=[
                {"role": "system", "content": "You are a precise CET-6/IELTS reading and listening coach. Always return valid JSON."},
                {"role": "user", "content": prompt},
            ],
            temperature=0.25,
        )

    # Split large sets (> 6 questions, e.g., 10-question banked_cloze / para_matching) into 2 concurrent batches
    if len(indices) > 6:
        mid = (len(indices) + 1) // 2
        b1, b2 = indices[:mid], indices[mid:]
        res1, res2 = await asyncio.gather(
            _run_batch(b1, need_summary=True),
            _run_batch(b2, need_summary=False),
        )
        raw_items = list(res1.get("items") or []) + list(res2.get("items") or [])
        overall_summary = str(res1.get("overall_summary") or "").strip()
    else:
        res = await _run_batch(indices, need_summary=not is_single)
        raw_items = list(res.get("items") or [])
        overall_summary = str(res.get("overall_summary") or "").strip()

    by_idx: dict[int, dict[str, Any]] = {}
    for pos, it in enumerate(raw_items):
        if not isinstance(it, dict):
            continue
        raw_idx = it.get("index")
        try:
            idx_val = int(raw_idx) if raw_idx is not None else indices[pos]
        except Exception:
            idx_val = indices[pos] if pos < len(indices) else -1
        if idx_val not in indices:
            continue
        by_idx[idx_val] = {
            "index": idx_val,
            "evidence_quote": str(it.get("evidence_quote") or "").strip(),
            "correct_reason": str(it.get("correct_reason") or "").strip(),
            "distractor_diagnosis": str(it.get("distractor_diagnosis") or "").strip(),
            "key_vocab_paraphrase": str(it.get("key_vocab_paraphrase") or "").strip(),
        }

    ordered_items = [by_idx[i] for i in indices if i in by_idx]
    if not ordered_items:
        raise RuntimeError("AI 未返回完整的逐题解析内容，请再点一次重试。")
    return {
        "overall_summary": overall_summary,
        "items": ordered_items,
        "model": model,
    }
