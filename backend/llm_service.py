from __future__ import annotations

import asyncio
from datetime import date
from difflib import SequenceMatcher
import json
import re
from typing import Any
import httpx
from openai import APIConnectionError, APITimeoutError, AsyncOpenAI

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
    kwargs: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
    }
    if max_tokens is not None:
        kwargs["max_tokens"] = max_tokens

    raw = ""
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
        fix_resp = await client.chat.completions.create(
            model=model,
            messages=[
                {
                    "role": "user",
                    "content": f"下面是一段格式有轻微语法错误的 JSON，请原封不动保留所有内容，只修复为严格合法的 JSON 并直接输出：\n{raw}",
                }
            ],
            temperature=0,
        )
        return _extract_json(fix_resp.choices[0].message.content or "{}")


def _extract_json(raw: str) -> dict[str, Any]:
    text = raw.strip()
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
        timeout = 18.0 if fast_timeout else 45.0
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
        timeout = 24.0 if fast_timeout else 90.0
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
        timeout = 16.0 if fast_timeout else 45.0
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


async def _lookup_single_word_authoritative(word: str, context_sentence: str = "") -> dict[str, Any] | None:
    """
    Authoritative Oxford-style dictionary lookup for single English words:
    Concurrently queries Google Dictionary (dt=bd/md Oxford Languages), Free Dictionary API (IPA + EN defs),
    and Youdao Suggest (structured CN POS defs) so both campus/China & overseas deployments return fast,
    authoritative bilingual dictionary entries without burning AI quota.
    """
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    }
    w_low = word.lower()

    async with httpx.AsyncClient(timeout=5.0, follow_redirects=True, headers=headers) as client:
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

    # 1. Extract IPA phonetic
    phonetic = (f_data.get("phonetic") or "").strip()
    if not phonetic:
        for ph in f_data.get("phonetics") or []:
            if isinstance(ph, dict) and ph.get("text"):
                phonetic = str(ph["text"]).strip()
                break

    # 2. Extract authoritative Chinese POS definitions (Google dict -> Youdao -> Google simple trans)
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

    # 3. Extract Oxford-style authoritative English definitions (Google Oxford md -> Free Dictionary API)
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

    # Need at least an authoritative Chinese definition to serve directly; otherwise fall back to AI
    if not cn_line:
        return None

    back_lines = [cn_line]
    if en_defs:
        back_lines.append("【权威英解】" + " / ".join(en_defs[:2]))

    # Use Free Dictionary example if caller did not pass a sentence context
    ctx = context_sentence.strip()
    if not ctx and isinstance(f_data.get("meanings"), list):
        for m in f_data["meanings"]:
            for d in (m.get("definitions") or []):
                if isinstance(d, dict) and d.get("example"):
                    ctx = str(d["example"]).strip()
                    break
            if ctx:
                break

    return {
        "front": word,
        "phonetic": phonetic,
        "back": "\n".join(back_lines),
        "tag": "Vocabulary",
        "context_sentence": ctx,
        "dict_source": dict_label,
        "_is_fallback": False,
    }


async def explain_selected_expression(
    expression: str,
    context_sentence: str = "",
    discipline: str = "General Academic",
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """
    Tiered explanation engine:
    - Single English word -> prioritize authoritative Oxford-style bilingual dictionary (Google Dict / Free Dictionary / Youdao).
    - Phrases / sentences (or rare words missing from dictionaries) -> contextual AI explanation with public fallback.
    """
    single_word = _clean_single_word(expression)
    if single_word:
        auth = await _lookup_single_word_authoritative(single_word, context_sentence)
        if auth:
            return auth

    try:
        client, model, base_url = _get_client_and_model(llm_override, fast_timeout=True)
    except RuntimeError:
        fb = await _free_public_translate_fallback(expression, context_sentence)
        if fb:
            return fb
        raise

    prompt = f"""你是六级、雅思 7.5+ 与学术英语导师。学习者在精读文章（领域：{discipline}）时手动划选了以下表达，请结合所在原句给出简洁精准的记忆卡片释义。
选中表达："{expression}"
所在原句："{context_sentence}"

严格返回合法单层 JSON（不要 Markdown 代码块外的多余文字，字符串值内部切勿出现英文双引号，如需引号请使用单引号或「」）：
{{
  "front": "规范整理后的英文表达",
  "phonetic": "音标（单词或短搭配可给，长片段留空）",
  "back": "精准中文释义（结合本句语境）｜雅思或学术写作地道用法简注（35字以内）",
  "tag": "IELTS / CET-6 / Academic / Collocation 中选一个",
  "context_sentence": "原句"
}}"""
    try:
        resp = await client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.2,
            max_tokens=550,
        )
        raw_out = resp.choices[0].message.content or ""
        try:
            data = _extract_json(raw_out)
            data["_is_fallback"] = False
            return data
        except Exception:
            # Resilient recovery if a smaller model returns lightly malformed JSON
            cleaned = re.sub(r"```(?:json)?|```", "", raw_out).strip()
            back_m = re.search(r'"back"\s*:\s*"([^\n"]+)', cleaned)
            ph_m = re.search(r'"phonetic"\s*:\s*"([^"\n]*)', cleaned)
            back_txt = back_m.group(1).strip().rstrip('",') if back_m else cleaned[:160]
            return {
                "front": expression.strip(),
                "phonetic": ph_m.group(1).strip() if ph_m else "",
                "back": back_txt,
                "tag": "Highlight",
                "context_sentence": context_sentence,
                "_is_fallback": False,
            }
    except Exception as exc:
        fb = await _free_public_translate_fallback(expression, context_sentence)
        if fb:
            fb["_is_fallback"] = True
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
    prompt = f"""你是专注六级、雅思 7.5+ 与学术英语的精读导师。请对下面这句英文进行精准、克制、高密度的拆解（所属学科语境：{discipline}）。
句子："{sentence}"

请严格输出合法 JSON（不要多余解释），字段如下：
{{
  "zh": "自然、准确、不生硬的中文翻译",
  "core": "提炼出的英语句子主干（主谓宾/主系表）+ 简短中文说明",
  "grammar": "长难句结构剖析：清晰指出从句类型、分词/倒装/插入语等修饰关系，30~80字",
  "linking": "面向听力的连读/弱读/重音与意群断句提示，用 / 标出自然停顿并点出 2~3 处典型连读或弱读",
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
  "recommended_cards": [
    {{
      "front": "值得存入记忆卡片的升级短语/句型",
      "back": "中文释义 + 适用场景（雅思写作/学术论文）",
      "context_sentence": "包含该表达的一句例句"
    }}
  ]
}}"""
    try:
        resp = await client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.3,
        )
        return _extract_json(resp.choices[0].message.content or "{}")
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


async def generate_exam_prompt_via_agent(
    mode: str,
    topic_hint: str = "",
    length_style: str = "standard",
    existing_titles: list[str] | None = None,
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """
    AI Exam Prompt Agent:
    - Supports specific past-exam requests (e.g. '2025年12月六级翻译', '2024年6月六级写作', '剑桥雅思18 Test 2')
      with strict honesty about exact recall vs. high-fidelity simulation.
    - Also supports free-form topic/instruction generation with anti-duplication.
    """
    client, model, base_url = _get_client_and_model(llm_override)
    avoid_list = "、".join((existing_titles or [])[-12:]) or "无"
    user_req = topic_hint.strip()
    is_past_exam = _is_past_exam_request(user_req)

    if is_past_exam:
        past_exam_rule = (
            f"【指定真题寻题指令】：用户明确希望练习「{user_req}」。\n"
            f"1. 请优先从你确切掌握的历年官方真题记忆中，精准还原该场次/套卷的真实考题（若有三套卷，可避开已有题目「{avoid_list}」挑选其中一套完整还原，并在 badge 注明「真题还原 · 具体年份/套别」）。\n"
            f"2. 【绝对诚实原则】：若该年份/场次已超出你的知识库边界或你无法 100% 确认逐字官方原题，严禁伪造冒充官方逐字原题！请如实在 badge 标注「高仿真还原 · {user_req}参考」，按该年份真实命题风格与难度生成同等质量练手题，并在 tip 开头诚实说明「模型暂未核实该场次逐字官方原题，以下为同风格高仿真练手题；如需批改逐字原题可直接粘贴到题目框」。"
        )
    elif user_req:
        past_exam_rule = f"用户指定需求或话题方向：{user_req}\n严禁重复以下已有题目：{avoid_list}"
    else:
        past_exam_rule = f"请自主挑选近三年真实考场高频、有思辨度且未重复的新话题或经典历年真题方向。\n严禁重复以下已有题目：{avoid_list}"

    if mode == "cet6_translation":
        char_target = "220~270 个汉字（加长强化训练篇幅，5~6 个层次丰富的长短句）" if length_style == "extended" else "165~200 个汉字（严格对标大学英语六级真题段落翻译标准篇幅，4~5 句）"
        prompt = f"""你是大学英语六级（CET-6）资深命题专家与智能寻题助手。请根据用户需求提供一道高度贴合六级考场标准的中文段落翻译题。
{past_exam_rule}
篇幅要求：{char_target}（若为确切真题还原，以完整真实段落篇幅为准，不要截断删减）。
命题/考点要求：自然覆盖中国当代社会、科技发展、生态环保、传统文化、高等教育或公共基础设施等经典六级领域，突出无主句、四字格、长定语与专有词汇难点。

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，中文引号请用「」或“”）：
{{
  "badge": "例如：真题还原 · 2024年12月六级 / 高仿真参考 · 2025年12月 / AI 寻题 · 六级翻译",
  "title": "简练中文标题（含年份或核心主题，8~16字）",
  "prompt": "请将以下中文段落翻译为地道、准确的英文（六级段落翻译标准）：",
  "source_zh": "完整的中文翻译原文段落（达到完整真题篇幅，不要偷工减料）",
  "tip": "诚实说明出处/还原度 + 3~4 个核心难点词提示与断句重构建议（50~90字）"
}}"""
    elif mode == "cet6_writing":
        prompt = f"""你是大学英语六级（CET-6）资深命题专家与智能寻题助手。请根据用户需求提供一道六级英文写作题（观点论证、名言阐释或社会现象评述）。
{past_exam_rule}

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号或「」）：
{{
  "badge": "例如：真题还原 · 2024年6月六级 / 高仿真参考 · 2025年12月 / AI 寻题 · 六级写作",
  "title": "简练标题（含年份或主题，6~12词/字）",
  "prompt": "完整的英文六级作文 Directions 题干（包含 30 minutes 和 at least 150 words 规范要求）",
  "source_zh": "",
  "tip": "诚实说明出处/还原度 + 审题立意与三段式展开建议（50~90字）"
}}"""
    else:
        sub_type = "IELTS Academic Task 1 数据图表/流程描述题（给出清晰具体数值以便纯文本练习）" if length_style == "task1" else "IELTS Academic Task 2 大作文议论文（Discuss both views / To what extent do you agree / Do advantages outweigh disadvantages / Problem & Solution）"
        prompt = f"""你是资深雅思写作命题专家与智能寻题助手。请根据用户需求提供一道雅思学术写作题。
题型定位：{sub_type}
{past_exam_rule}

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号或「」）：
{{
  "badge": "例如：真题还原 · 剑桥雅思 / 高仿真参考 / AI 寻题 · IELTS {'Task 1' if length_style == 'task1' else 'Task 2'}",
  "title": "简练英文标题（4~10词）",
  "prompt": "地道、严谨的完整雅思英文题干",
  "source_zh": "",
  "tip": "诚实说明出处/还原度 + 考官视角的审题破题点与扣分避坑提示（50~90字）"
}}"""

    try:
        return await _chat_json(
            client,
            model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.35 if is_past_exam else 0.7,
        )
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
  "writing_prompt": "1道紧扣本文的 2~3 句微写作/口语复述任务（中英结合）",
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
    cleaned = re.sub(r"\s+", " ", text.strip())
    if not cleaned:
        return []
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z\"'\(\[])", cleaned)
    return [p.strip() for p in parts if p.strip()]


async def parse_custom_text(
    title: str,
    raw_text: str,
    discipline_label: str = "自定义领域",
    use_ai: bool = True,
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    sentences_raw = split_english_sentences(raw_text)[:12]
    if not sentences_raw:
        raise ValueError("请输入至少一句英文文本。")

    if use_ai:
        override = llm_override or {}
        settings = get_settings()
        has_key = bool((override.get("api_key") or "").strip() or settings.get("llm_api_key", "").strip())
        if has_key:
            client, model, base_url = _get_client_and_model(llm_override)
            joined = "\n".join(f"{i+1}. {s}" for i, s in enumerate(sentences_raw))
            prompt = f"""你是英语精读导师。用户导入了以下英文文本（领域：{discipline_label}），请保持原句逐字不变，为每句补充精读拆解，并提炼 5~6 个核心词汇卡和 1 道微写作任务。
原文句子：
{joined}

严格返回合法 JSON：
{{
  "subtitle": "简短中文摘要标题（10~18字）",
  "sentences": [
    {{
      "text": "原句（逐字保持）",
      "zh": "自然中文翻译",
      "core": "主干提取",
      "grammar": "句法与从句解析",
      "linking": "意群断句与连读弱读提示",
      "cloze_words": ["原句中的2个实词"]
    }}
  ],
  "vocab": [
    {{
      "term": "词汇或搭配",
      "phonetic": "/音标/",
      "pos": "词性",
      "meaning": "中文释义",
      "level": "CET-6 / IELTS / Academic",
      "example": "例句",
      "academic_note": "用法提醒"
    }}
  ],
  "writing_prompt": "基于本文的 2~3 句英文总结或观点延伸题",
  "writing_hint": "可尝试复用的本文表达",
  "sample_rewrite": "2~3 句地道学术参考示范"
}}"""
            resp = await client.chat.completions.create(
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.3,
            )
            parsed = _extract_json(resp.choices[0].message.content or "{}")
            parsed["title"] = title.strip() or "Custom Reading Passage"
            parsed["source_note"] = "用户手动导入原文 · AI 精读拆解"
            return parsed

    sentences = []
    for s in sentences_raw:
        words = [re.sub(r"[^A-Za-z'-]", "", w) for w in s.split()]
        candidates = [w for w in words if len(w) >= 6][:2]
        sentences.append(
            {
                "text": s,
                "zh": "（离线导入模式：配置 DeepSeek API 后可点击「AI 深度拆解」自动补全翻译与长难句剖析）",
                "core": "可点击右侧「AI 拆解」提取主干",
                "grammar": "可点击右侧「AI 拆解」查看从句与修饰结构",
                "linking": "按标点与介词短语做自然意群停顿，注意虚词（to/of/the/and）弱读。",
                "cloze_words": candidates,
            }
        )
    return {
        "title": title.strip() or "Custom Reading Passage",
        "subtitle": f"{discipline_label} · 自定义精读",
        "sentences": sentences,
        "vocab": [],
        "writing_prompt": "Summarize the main argument of this passage in 2–3 clear academic sentences without copying the original phrasing.",
        "writing_hint": "Try paraphrasing the core claim with formal verbs such as demonstrate, contend, or underscore.",
        "sample_rewrite": "",
        "source_note": "用户手动离线导入",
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
    except RuntimeError as exc:
        # Graceful local-only alignment result if no AI key & no public pool yet
        return {
            "metrics": base_metrics,
            "ai_used": False,
            "feedback": {
                "score_100": alignment["accuracy_pct"],
                "ielts_pr_band": f"词级还原 {alignment['accuracy_pct']}%",
                "summary": f"已完成本地词级跟读对齐（还原度 {alignment['accuracy_pct']}%，语速约 {wpm} WPM）。{exc}",
                "word_issues": [
                    {
                        "word": m["target"],
                        "ipa": "",
                        "heard_as": m["heard"],
                        "fix": "可点击原句「🔊」反复慢速听辨该词的重音与词尾辅音，再重录对比。",
                    }
                    for m in alignment["mismatches"][:4]
                ],
                "rhythm_tip": linking_hint or "建议配合 0.9x 原声跟读 2 遍，重点模仿实词重读与虚词弱读节奏。",
                "honest_note": "本地逐词对齐基于浏览器语音识别转写结果，配合录音回听可直观自查发音细节。",
            },
        }

    mismatch_text = (
        "\n".join(f"- 原词: {m['target']} -> 识别成了: {m['heard']}" for m in alignment["mismatches"])
        or "无明显词级偏差（全句完整识别准确！）"
    )

    prompt = f"""你是一位严苛、专业的英语语音学与雅思口语跟读导师（熟悉中国大学生常见英文发音问题：元音饱满度不够、词尾爆破/复数吞音、多音节重音错位、逐字蹦词无弱读）。
学习者刚刚跟读了以下英文句子，系统已通过语音识别拿到转写与逐词对齐结果：

【标准原句】：{target_sentence}
【学习者读出的识别文本】：{spoken_transcript}
【客观统计】：词级还原度 {alignment['accuracy_pct']}%｜语速 {wpm} WPM（参考母语自然朗读约 130~160 WPM）｜耗时 {duration_sec:.1f} 秒｜语音引擎置信度 {conf_pct}%
【已有连读提示】：{linking_hint or '无'}
【疑似读偏/吞音/漏读词清单】：
{mismatch_text}

请基于以上真实对齐数据给出极度具体、可操作的发音纠偏建议（绝不假装自己听到了原始音频波形，必须诚实立足识别偏差与本句语音学难点）。
严格返回合法 JSON（注意：字符串值内部严禁出现英文双引号 "，音标请用 /.../，引用请用「」或单引号）：
{{
  "score_100": 82,
  "ielts_pr_band": "约 PR 6.5（请给客观参考档位）",
  "summary": "2句直白总评：先肯定节奏或准确度亮点，再一针见血指出本句最影响听感清晰度的 1~2 个发音点",
  "word_issues": [
    {{
      "word": "需要重点纠正的英文词（优先挑清单里的偏差词；若全对则挑本句 1~2 个高难重音/连读词）",
      "ipa": "/国际音标/",
      "heard_as": "刚才被识别成什么（或：已读准，进阶打磨重音）",
      "fix": "具体口腔/重音/尾音改法（20~45字，直击要害）"
    }}
  ],
  "rhythm_tip": "结合本句意群与学习者实际语速（{wpm} WPM）给出的连读、弱读与停顿节奏建议（35~70字）",
  "honest_note": "本评分基于语音识别对齐与置信度推演，建议点击上方回听自己的录音并与原声对比校正语调。"
}}"""

    try:
        fb = await _chat_json(
            client,
            model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.3,
        )
        return {"metrics": base_metrics, "ai_used": True, "feedback": fb}
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


async def generate_drill_set_via_agent(
    exam: str = "cet6",
    skill: str = "listening",
    topic_hint: str = "",
    section_type: str = "",
    target_level: int = 3,
    existing_titles: list[str] | None = None,
    llm_override: dict[str, str] | None = None,
    user_space: str = "default",
) -> dict[str, Any]:
    """Generate a full CET-6 or IELTS Listening/Reading MCQ practice drill set via AI agent with exact section & difficulty."""
    client, model, base_url = _get_client_and_model(llm_override, user_space=user_space)
    avoid = "、".join((existing_titles or [])[-12:]) or "无"
    hint = topic_hint.strip()
    is_past = _is_past_exam_request(hint)
    exam_name = "大学英语六级 (CET-6)" if exam == "cet6" else "雅思学术类 (IELTS Academic)"
    sec_label = section_type.strip()
    if not sec_label:
        if exam == "cet6":
            sec_label = "Section C · 学术讲座" if skill == "listening" else "Section C · 仔细阅读 Passage 1"
        else:
            sec_label = "Part 4 · 大学学术讲座" if skill == "listening" else "Passage 2 · 跨学科研究阅读"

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

    level_map = {
        1: "Lv.1 · 基础入门（词汇常见、句式直接，约 B2 初阶 / 雅思 6.0）",
        2: "Lv.2 · 考场标准（贴合真实平均难度，约 B2+ / 雅思 6.5）",
        3: "Lv.3 · 进阶较难（高频同义替换与隐含推理，约 C1 / 雅思 7.0）",
        4: "Lv.4 · 高分攻坚（高密度学术词汇与长难句思辨，约 C1+ / 雅思 7.5+）",
    }
    level_desc = level_map.get(max(1, min(4, int(target_level or 3))), level_map[3])
    req_clause = (
        f"用户指定考次或话题方向：「{hint}」（若指定了具体年份考次且无法 100% 核实逐字官方原题，请在 source_note 如实标注「高仿真同源考点精编」，绝不冒充逐字原题）"
        if hint
        else "请自主挑选近三年高频热点话题命题"
    )

    prompt = f"""你是资深{exam_name}命题专家。请为考生编制一套高质量、严格对标真实试卷分部结构、可直接在线刷题判分的客观练习套题。
- 考试与具体分部：{exam_name} · {skill_desc}
- 目标难度档位：{level_desc}
- {req_clause}
- 严禁重复以下已有题目：{avoid}

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号或「」）：
{{
  "year_group": "简短归类标签，如：2025年12月 · 六级 / 2024年6月 · 六级 / 剑桥雅思 · AI 专项",
  "section_code": "{sec_label}",
  "badge": "例如：AI 寻题 · {sec_label}",
  "title": "英文主标题（中文副标题）",
  "source_note": "明确写出具体分部 {sec_label}、难度档位与同源考点说明（45字以内）",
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
            temperature=0.45 if is_past else 0.65,
        )
        # Sanitize questions list defensively
        qs = []
        for idx, item in enumerate(data.get("questions") or [], 1):
            opts = item.get("options") or []
            if len(opts) < 2:
                continue
            ans = int(item.get("answer", 0))
            if ans < 0 or ans >= len(opts):
                ans = 0
            qs.append(
                {
                    "q": str(item.get("q") or f"{idx}. Question {idx}"),
                    "options": [str(o) for o in opts],
                    "answer": ans,
                    "explanation": str(item.get("explanation") or ""),
                }
            )
        if not qs:
            raise RuntimeError("AI 未能生成有效选择题，请重试一次。")
        data["questions"] = qs
        data["voice"] = "en-GB-RyanNeural" if exam == "ielts" else "en-US-AriaNeural"
        return data
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc
