from __future__ import annotations

import re
from html import unescape
from typing import Any
from urllib.parse import urlencode

import httpx

WP_API = "https://www.ielts-mentor.com/wp-json/wp/v2/posts"
CAT_ACADEMIC_READING = 22
CAT_TASK1 = 25
CAT_TASK2 = 27
CAT_LISTENING = 28

_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json",
}

# Lightweight Chinese -> English keyword mapping so Chinese hints search English IELTS archives seamlessly
_ZH_EN_HINTS = {
    "城市": "urban",
    "农业": "farming",
    "海底": "submarine",
    "光缆": "cable",
    "时间": "time",
    "感知": "perception",
    "仿生": "biomimicry",
    "睡眠": "sleep",
    "记忆": "memory",
    "博物馆": "museum",
    "音乐": "music",
    "人工智能": "artificial intelligence",
    "科技": "technology",
    "教育": "education",
    "环境": "environment",
    "气候": "climate",
    "健康": "health",
    "远程": "remote work",
    "交通": "transport",
    "太空": "space",
    "隐私": "privacy",
    "媒体": "media",
    "语言": "language",
    "历史": "history",
    "科学": "science",
}


def _html_to_text(raw_html: str) -> str:
    cleaned = re.sub(r"<(script|style|noscript|svg|iframe)[^>]*>.*?</\1>", " ", raw_html, flags=re.S | re.I)
    cleaned = re.sub(r"<(br|p|div|li|h[1-6]|tr)[^>]*>", "\n", cleaned, flags=re.I)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = unescape(cleaned)
    lines = [re.sub(r"[ \t\u00a0]+", " ", ln).strip() for ln in cleaned.splitlines()]
    lines = [ln for ln in lines if ln]
    return "\n".join(lines)


def _extract_en_search_query(topic_hint: str) -> str:
    raw = (topic_hint or "").strip()
    if not raw:
        return ""
    # Drop boilerplate words that hurt WP full-text search
    cleaned = re.sub(r"(?i)\b(cambridge|ielts|test\s*\d+|passage\s*\d+|part\s*\d+|task\s*[12]|tfng)\b", " ", raw)
    en_words = re.findall(r"[A-Za-z][A-Za-z\-]{2,}", cleaned)
    if en_words:
        return " ".join(en_words[:4])
    mapped = [en for zh, en in _ZH_EN_HINTS.items() if zh in raw]
    if mapped:
        return " ".join(mapped[:2])
    return ""


async def _wp_fetch_posts(category_id: int, search: str = "", per_page: int = 8, page: int = 1) -> list[dict[str, Any]]:
    params: dict[str, Any] = {
        "categories": category_id,
        "per_page": per_page,
        "page": page,
        "_fields": "id,link,title,content",
    }
    if search.strip():
        params["search"] = search.strip()
    url = f"{WP_API}?{urlencode(params)}"
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True, headers=_HEADERS) as client:
            resp = await client.get(url)
            if resp.status_code != 200:
                return []
            data = resp.json()
            return data if isinstance(data, list) else []
    except Exception:
        return []


def _extract_ielts_writing_prompt_from_post(post: dict[str, Any], is_task1: bool) -> dict[str, Any] | None:
    raw_title = unescape(re.sub(r"<[^>]+>", "", str((post.get("title") or {}).get("rendered") or ""))).strip()
    link = str(post.get("link") or "").strip()
    body = _html_to_text(str((post.get("content") or {}).get("rendered") or ""))
    if len(body) < 80:
        return None

    # Slice the official prompt BEFORE "Model Answer" / "Sample Answer"
    cut = re.split(r"\n(?:Model Answer|Sample Answer|Band \d|Useful Vocabulary|Ideas for)", body, maxsplit=1, flags=re.I)[0]
    lines = [ln for ln in cut.splitlines() if len(ln) >= 6]
    # Remove top site-header boilerplate lines if present
    kept: list[str] = []
    for ln in lines:
        low = ln.lower()
        if low.startswith("ielts writing task") or low.startswith("ielts academic writing task"):
            continue
        if low.startswith("topic:") and len(ln) < 12:
            continue
        kept.append(ln)
    prompt_text = "\n\n".join(kept).strip()
    if len(prompt_text) < 55:
        return None
    if len(prompt_text) > 1500:
        prompt_text = prompt_text[:1500].rsplit(".", 1)[0] + "."

    # Clean short title
    short_title = re.sub(r"^IELTS\s+(?:Writing Task [12]|Essay|Graph)\s*#?\s*\d*\s*[\-–—:]\s*", "", raw_title, flags=re.I).strip()
    short_title = short_title[:68] or raw_title[:68] or ("IELTS Task 1 Prompt" if is_task1 else "IELTS Task 2 Prompt")
    task_label = "IELTS Task 1" if is_task1 else "IELTS Task 2"
    return {
        "found_real": True,
        "source_type": "web_real",
        "source_url": link,
        "badge": f"🌐 联网真题 · {task_label}",
        "title": short_title,
        "prompt": prompt_text,
        "source_zh": "",
        "tip": f"来源：公开雅思真题题库（{task_label}）。请紧扣题干全部回应要点，建议 {'20 分钟 / 150+ 词' if is_task1 else '40 分钟 / 250+ 词'} 完成。",
    }


async def fetch_ielts_real_prompt(
    length_style: str = "standard",
    topic_hint: str = "",
    existing_titles: list[str] | None = None,
) -> dict[str, Any] | None:
    """Deterministically fetch a real IELTS Academic Writing Task 1 or Task 2 prompt via open WP REST API."""
    is_task1 = length_style == "task1"
    cat_id = CAT_TASK1 if is_task1 else CAT_TASK2
    existing_hay = " || ".join(existing_titles or []).lower()

    q = _extract_en_search_query(topic_hint)
    posts: list[dict[str, Any]] = []
    if q:
        posts = await _wp_fetch_posts(cat_id, search=q, per_page=6)
    if not posts:
        # Browse recent authentic prompts and rotate page lightly based on existing count
        page = 1 + (len(existing_titles or []) // 6) % 10
        posts = await _wp_fetch_posts(cat_id, search="", per_page=8, page=page)

    for post in posts:
        parsed = _extract_ielts_writing_prompt_from_post(post, is_task1=is_task1)
        if not parsed:
            continue
        if parsed["title"].lower() in existing_hay and len(posts) > 1:
            continue
        return parsed
    return None


async def fetch_ielts_real_reading_evidence(
    section_type: str = "",
    topic_hint: str = "",
    existing_titles: list[str] | None = None,
) -> dict[str, str] | None:
    """
    Fetch a real verbatim IELTS Academic Reading passage + questions/answers from open WP REST API.
    Returns {title, url, content, passage_label} so the LLM can structure it cleanly without fabricating text.
    """
    existing_hay = " || ".join(existing_titles or []).lower()
    sec_low = f"{section_type} {topic_hint}".lower()
    p_want = "passage 1" if "passage 1" in sec_low else "passage 3" if "passage 3" in sec_low else "passage 2" if "passage 2" in sec_low else ""

    q = _extract_en_search_query(topic_hint)
    posts: list[dict[str, Any]] = []
    if q:
        posts = await _wp_fetch_posts(CAT_ACADEMIC_READING, search=q, per_page=6)
    if not posts and p_want:
        page = 1 + (len(existing_titles or []) // 5) % 8
        posts = await _wp_fetch_posts(CAT_ACADEMIC_READING, search=p_want, per_page=6, page=page)
    if not posts:
        page = 1 + (len(existing_titles or []) // 5) % 8
        posts = await _wp_fetch_posts(CAT_ACADEMIC_READING, search="", per_page=6, page=page)

    for post in posts:
        raw_title = unescape(re.sub(r"<[^>]+>", "", str((post.get("title") or {}).get("rendered") or ""))).strip()
        if raw_title.lower() in existing_hay and len(posts) > 1:
            continue
        text = _html_to_text(str((post.get("content") or {}).get("rendered") or ""))
        if len(text) < 800:
            continue
        return {
            "title": raw_title,
            "url": str(post.get("link") or "").strip(),
            "content": text[:11000],
        }
    return None
