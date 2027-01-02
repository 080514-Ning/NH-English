from __future__ import annotations

import re
from html import unescape
from typing import Any

import httpx

BASE_URL = "https://english-exam.lazynote.cn"

# Recent verified CET-6 exam sessions available on lazynote (3 sets per session)
RECENT_CET6_SESSIONS = [
    ("2025", "12"),
    ("2025", "06"),
    ("2024", "12"),
    ("2024", "06"),
    ("2023", "12"),
    ("2023", "06"),
    ("2022", "12"),
    ("2022", "06"),
    ("2021", "12"),
    ("2021", "06"),
]

_SET_MAP = {
    "1": "1",
    "一": "1",
    "2": "2",
    "二": "2",
    "3": "3",
    "三": "3",
}


def _decode_html(raw: bytes, fallback: str | None = "utf-8") -> str:
    m = re.search(rb'charset=["\']?([a-zA-Z0-9_\-]+)', raw[:2048], flags=re.I)
    enc = m.group(1).decode("ascii", "ignore") if m else (fallback or "utf-8")
    try:
        return raw.decode(enc, errors="replace")
    except LookupError:
        return raw.decode("utf-8", errors="replace")


def _html_to_lines(raw_html: str) -> str:
    cleaned = re.sub(r"<(script|style|noscript|svg|iframe)[^>]*>.*?</\1>", " ", raw_html, flags=re.S | re.I)
    cleaned = re.sub(r"<(br|p|div|li|h[1-6]|tr)[^>]*>", "\n", cleaned, flags=re.I)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = unescape(cleaned)
    lines = [re.sub(r"[ \t\u3000]+", " ", ln).strip() for ln in cleaned.splitlines()]
    lines = [ln for ln in lines if ln]
    return "\n".join(lines)


def parse_cet6_candidate_slugs(hint: str) -> list[tuple[str, str, str, str]]:
    """
    Parse user hint like '2025年12月六级仔细阅读 Passage 2' or '24年6月第2套'
    into ordered candidate tuples: (slug, year, month, set_no).
    """
    s = (hint or "").strip()
    year = ""
    month = ""
    set_no = ""

    m_y4 = re.search(r"(20(?:1[3-9]|2[0-6]))", s)
    if m_y4:
        year = m_y4.group(1)
    else:
        m_y2 = re.search(r"\b(1[3-9]|2[0-6])\s*年", s)
        if m_y2:
            year = "20" + m_y2.group(1)

    if re.search(r"(12\s*月|十二月|[\-\.]12\b)", s):
        month = "12"
    elif re.search(r"(0?6\s*月|六月|[\-\.]0?6\b)", s):
        month = "06"

    m_set = re.search(r"(?:第|卷|套|set|paper)\s*([123一二三])", s, flags=re.I)
    if m_set:
        set_no = _SET_MAP.get(m_set.group(1), "")

    candidates: list[tuple[str, str, str, str]] = []
    if year and month:
        sets = [set_no] if set_no else ["1", "2", "3"]
        for st in sets:
            candidates.append((f"{year}-{month}-{st}", year, month, st))
    elif year:
        months = ["12", "06"]
        sets = [set_no] if set_no else ["1", "2", "3"]
        for mm in months:
            for st in sets:
                candidates.append((f"{year}-{mm}-{st}", year, mm, st))
    else:
        for yy, mm in RECENT_CET6_SESSIONS[:6]:
            for st in ("1", "2", "3"):
                candidates.append((f"{yy}-{mm}-{st}", yy, mm, st))
    return candidates


def _parse_answer_table(ans_block: str) -> dict[int, str]:
    ans_map: dict[int, str] = {}
    for m in re.finditer(r"\b(\d{1,2})\s+([A-P])\b", ans_block):
        qnum = int(m.group(1))
        if 1 <= qnum <= 55 and qnum not in ans_map:
            ans_map[qnum] = m.group(2)
    return ans_map


def _clean_blanks_text(text: str) -> str:
    # Normalize unicode spacing around blank numbers like "\u2002 \u200326\u2003 \u2002" -> "___(26)___"
    s = re.sub(r"[\u2000-\u200b\s]+(2[6-9]|3[0-5])[\u2000-\u200b\s]+", r" ___(\1)___ ", text)
    s = re.sub(r"__\(\s*(2[6-9]|3[0-5])\s*\)__", r"___(\1)___", s)
    s = re.sub(r"[ \t]{2,}", " ", s)
    return s.strip()


async def _fetch_paper_sections(slug: str) -> dict[str, Any] | None:
    url = f"{BASE_URL}/cet6/paper/{slug}/"
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        ),
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True, headers=headers) as client:
            resp = await client.get(url)
            if resp.status_code != 200:
                return None
            txt = _html_to_lines(_decode_html(resp.content, resp.encoding))
    except Exception:
        return None

    p1_idx = txt.find("Part I Writing")
    if p1_idx == -1:
        return None
    p2_idx = txt.find("Part II Listening Comprehension", p1_idx)
    p3_idx = txt.find("Part III Reading Comprehension", p2_idx if p2_idx != -1 else p1_idx)
    p4_idx = txt.find("Part IV Translation", p3_idx if p3_idx != -1 else p1_idx)
    ans_idx = txt.find("全卷客观题答案速查", p4_idx if p4_idx != -1 else p1_idx)
    if ans_idx == -1:
        ans_idx = txt.find("答案速查", p4_idx if p4_idx != -1 else p1_idx)
    if p2_idx == -1 or p3_idx == -1 or p4_idx == -1:
        return None

    part1 = txt[p1_idx:p2_idx].strip()
    part3 = txt[p3_idx:p4_idx].strip()
    part4 = txt[p4_idx : ans_idx if ans_idx != -1 else p4_idx + 2000].strip()
    ans_map = _parse_answer_table(txt[ans_idx : ans_idx + 4000]) if ans_idx != -1 else {}

    return {
        "url": url,
        "slug": slug,
        "part1": part1,
        "part3": part3,
        "part4": part4,
        "ans_map": ans_map,
    }


def _extract_writing_from_part1(part1: str) -> str:
    m = re.search(r"(Directions\s*:.*)", part1, flags=re.S | re.I)
    if not m:
        return ""
    body = m.group(1).strip()
    # Drop trailing UI noise if any
    body = re.split(r"\n(?:相关链接|答案速查|Part II)", body)[0].strip()
    return body


def _extract_translation_from_part4(part4: str) -> str:
    lines = [ln.strip() for ln in part4.splitlines() if ln.strip()]
    zh_lines: list[str] = []
    for ln in lines:
        if ln.startswith("Part IV") or ln.startswith("英语六级") or ln.startswith("Directions"):
            continue
        if re.search(r"[\u4e00-\u9fff]{12,}", ln):
            zh_lines.append(ln)
    return "\n".join(zh_lines).strip()


def _extract_section_a_banked_cloze(part3: str, ans_map: dict[int, str]) -> dict[str, Any] | None:
    ma = re.search(r"\bSection A\b", part3)
    mb = re.search(r"\bSection B\b", part3)
    if not ma or not mb:
        return None
    sec_a = part3[ma.start() : mb.start()].strip()

    # Extract 15 word bank entries (supports both "A) word" and "A word")
    wb_matches = re.findall(r"(?:^|\n)([A-O])[\)\.\s]+([A-Za-z][A-Za-z\-]+)\s*(?=\n|$)", sec_a)
    if len(wb_matches) < 10:
        # Try inline fallback "A) word  B) word"
        wb_matches = re.findall(r"\b([A-O])\)\s*([A-Za-z][A-Za-z\-]+)\b", sec_a)
    if len(wb_matches) < 10:
        return None

    # Deduplicate by letter A..O
    wb_dict: dict[str, str] = {}
    for ltr, word in wb_matches:
        if ltr not in wb_dict:
            wb_dict[ltr] = word
    letters = sorted(wb_dict.keys())
    if len(letters) < 10:
        return None
    word_bank = [f"{ltr}) {wb_dict[ltr]}" for ltr in letters]
    letter_to_idx = {ltr: i for i, ltr in enumerate(letters)}

    # Cut passage text before word bank start & after Directions
    first_wb = re.search(rf"(?:^|\n){letters[0]}[\)\.\s]+{re.escape(wb_dict[letters[0]])}", sec_a)
    passage_raw = sec_a[: first_wb.start()].strip() if first_wb else sec_a
    # Remove header / Directions line
    p_lines = [ln.strip() for ln in passage_raw.splitlines() if ln.strip()]
    body_lines = [
        ln
        for ln in p_lines
        if not ln.startswith("Section A")
        and not ln.startswith("Directions")
        and not ln.startswith("英语六级")
    ]
    passage_text = _clean_blanks_text("\n\n".join(body_lines))
    if len(passage_text) < 120:
        return None

    # Build 10 questions (26..35)
    questions: list[dict[str, Any]] = []
    for qnum in range(26, 36):
        ans_ltr = ans_map.get(qnum, "")
        ans_idx = letter_to_idx.get(ans_ltr, 0)
        ans_word = wb_dict.get(ans_ltr, "")
        # Extract surrounding sentence snippet for quick context
        m_ctx = re.search(rf"[^\.!\?\n]*___\({qnum}\)___[^\.!\?\n]*[\.!\?]?", passage_text)
        ctx = m_ctx.group(0).strip() if m_ctx else f"Blank ({qnum})"
        if len(ctx) > 160:
            ctx = ctx[:157] + "…"
        questions.append(
            {
                "q": f"第 {qnum} 空：{ctx}",
                "options": word_bank,
                "answer": ans_idx,
                "explanation": (
                    f"官方真题答案：{ans_ltr}) {ans_word}。请结合空格前后词性与语法搭配（主谓/动宾/修饰关系）核对原句。"
                    if ans_word
                    else "请结合上下文语境与词性核对本空答案。"
                ),
            }
        )

    return {
        "drill_type": "banked_cloze",
        "word_bank": word_bank,
        "passage_text": passage_text,
        "questions": questions,
    }


def _extract_section_b_para_matching(part3: str, ans_map: dict[int, str]) -> dict[str, Any] | None:
    mb = re.search(r"\bSection B\b", part3)
    mc = re.search(r"\bSection C\b", part3)
    if not mb or not mc:
        return None
    sec_b = part3[mb.start() : mc.start()].strip()

    # Locate question 36 start
    m36 = re.search(r"\n36[\.\s]", sec_b)
    if not m36:
        return None
    pass_raw = sec_b[: m36.start()].strip()
    qs_raw = sec_b[m36.start() :].strip()

    # Clean header/Directions and detect title + lettered paragraphs [A]..[P]
    p_lines = [ln.strip() for ln in pass_raw.splitlines() if ln.strip()]
    filtered = [
        ln
        for ln in p_lines
        if not ln.startswith("Section B")
        and not ln.startswith("Directions")
        and not ln.startswith("英语六级")
    ]
    if not filtered:
        return None

    title = ""
    start_idx = 0
    if not re.match(r"^[A-P][\)\.]?\s*$", filtered[0]) and not re.match(r"^\[?[A-P]\]?[\)\.]\s+\S", filtered[0]):
        title = filtered[0]
        start_idx = 1

    # Assemble clean lettered paragraphs "[A] text..."
    paras: list[tuple[str, str]] = []
    cur_letter = ""
    cur_buf: list[str] = []
    for ln in filtered[start_idx:]:
        m_only = re.match(r"^\[?([A-P])\]?[\)\.]?$", ln)
        m_inline = re.match(r"^\[?([A-P])\]?[\)\.]\s+(.+)$", ln)
        if m_only:
            if cur_letter and cur_buf:
                paras.append((cur_letter, " ".join(cur_buf).strip()))
            cur_letter = m_only.group(1)
            cur_buf = []
        elif m_inline:
            if cur_letter and cur_buf:
                paras.append((cur_letter, " ".join(cur_buf).strip()))
            cur_letter = m_inline.group(1)
            cur_buf = [m_inline.group(2).strip()]
        else:
            if cur_letter:
                cur_buf.append(ln)
    if cur_letter and cur_buf:
        paras.append((cur_letter, " ".join(cur_buf).strip()))

    if len(paras) < 6:
        return None

    para_letters = [p[0] for p in paras]
    letter_to_idx = {ltr: i for i, ltr in enumerate(para_letters)}
    para_options = [f"{ltr} 段" for ltr in para_letters]
    passage_text = "\n\n".join(f"[{ltr}] {body}" for ltr, body in paras)

    # Parse statements 36..45
    q_blocks = re.split(r"(?:^|\n)(3[6-9]|4[0-5])[\.\s]+", "\n" + qs_raw)
    statements: list[tuple[int, str]] = []
    for i in range(1, len(q_blocks) - 1, 2):
        qnum = int(q_blocks[i])
        qtxt = re.sub(r"\s+", " ", q_blocks[i + 1]).strip()
        if qtxt:
            statements.append((qnum, qtxt))
    if len(statements) < 5:
        return None

    questions: list[dict[str, Any]] = []
    for qnum, qtxt in statements[:10]:
        ans_ltr = ans_map.get(qnum, para_letters[0])
        ans_idx = letter_to_idx.get(ans_ltr, 0)
        questions.append(
            {
                "q": f"{qnum}. {qtxt}",
                "options": para_options,
                "answer": ans_idx,
                "explanation": f"官方真题答案：[{ans_ltr}] 段。请在左侧定位 [{ans_ltr}] 段核对同义改写原句。",
            }
        )

    return {
        "drill_type": "para_matching",
        "title": title,
        "para_letters": para_letters,
        "passage_text": passage_text,
        "questions": questions,
    }


def _extract_section_c_passage(part3: str, ans_map: dict[int, str], passage_no: int = 1) -> dict[str, Any] | None:
    mc = re.search(r"\bSection C\b", part3)
    if not mc:
        return None
    sec_c = part3[mc.start() :].strip()
    p1_m = re.search(r"\bPassage One\b", sec_c)
    p2_m = re.search(r"\bPassage Two\b", sec_c)
    if not p1_m or not p2_m:
        return None

    if passage_no == 2:
        chunk = sec_c[p2_m.start() :].strip()
        q_start, q_end = 51, 55
    else:
        chunk = sec_c[p1_m.start() : p2_m.start()].strip()
        q_start, q_end = 46, 50

    m_first_q = re.search(rf"\n{q_start}[\.\s]", chunk)
    if not m_first_q:
        return None
    pass_raw = chunk[: m_first_q.start()].strip()
    qs_raw = chunk[m_first_q.start() :].strip()

    p_lines = [
        ln.strip()
        for ln in pass_raw.splitlines()
        if ln.strip()
        and not ln.strip().startswith("Passage ")
        and not ln.strip().startswith("Questions ")
        and not ln.strip().startswith("Directions")
    ]
    passage_text = "\n\n".join(p_lines).strip()
    if len(passage_text) < 150:
        return None

    # Split questions 46..50 or 51..55
    q_pat = "|".join(str(n) for n in range(q_start, q_end + 1))
    parts = re.split(rf"(?:^|\n)({q_pat})[\.\s]+", "\n" + qs_raw)
    letter_idx = {"A": 0, "B": 1, "C": 2, "D": 3}
    questions: list[dict[str, Any]] = []
    for i in range(1, len(parts) - 1, 2):
        qnum = int(parts[i])
        block = parts[i + 1].strip()
        m_opt_a = re.search(r"(?:^|\n)A\)\s*", block)
        if not m_opt_a:
            continue
        stem = re.sub(r"\s+", " ", block[: m_opt_a.start()]).strip()
        opts_part = block[m_opt_a.start() :].strip()
        raw_opts = re.findall(r"([A-D]\)\s*[^\n]+)", opts_part)
        if len(raw_opts) < 4:
            continue
        ans_ltr = ans_map.get(qnum, "A")
        ans_i = letter_idx.get(ans_ltr, 0)
        questions.append(
            {
                "q": f"{qnum}. {stem}",
                "options": [o.strip() for o in raw_opts[:4]],
                "answer": ans_i,
                "explanation": f"官方真题答案：{ans_ltr}。请结合左侧文章对应段落定位推理句核对。",
            }
        )

    if len(questions) < 3:
        return None
    return {
        "drill_type": "mcq",
        "passage_text": passage_text,
        "questions": questions,
    }


async def fetch_cet6_real_prompt(
    mode: str,
    topic_hint: str = "",
    existing_titles: list[str] | None = None,
) -> dict[str, Any] | None:
    """Deterministically fetch verbatim official CET-6 Writing or Translation prompt from public archive."""
    if mode not in ("cet6_writing", "cet6_translation"):
        return None
    existing_hay = " || ".join((existing_titles or [])).lower()
    candidates = parse_cet6_candidate_slugs(topic_hint)

    for slug, yy, mm, st in candidates[:4]:
        paper = await _fetch_paper_sections(slug)
        if not paper:
            continue
        label_base = f"{yy}年{int(mm)}月六级第{st}套"
        if mode == "cet6_translation":
            zh = _extract_translation_from_part4(paper["part4"])
            if len(zh) < 60:
                continue
            snippet_key = zh[:10]
            if snippet_key in existing_hay and len(candidates) > 1:
                continue
            title_snip = re.split(r"[，。！？]", zh)[0][:14]
            return {
                "found_real": True,
                "source_type": "web_real",
                "source_url": paper["url"],
                "badge": f"🌐 联网真题 · {label_base}翻译",
                "title": f"{yy}年{int(mm)}月第{st}套：{title_snip}",
                "prompt": "请将以下中文段落翻译为地道、准确的英文（大学英语六级真题段落翻译）：",
                "source_zh": zh,
                "tip": f"来源：{label_base}官方真题原题。翻译时注意拆分中文长句、准确处理主谓结构与核心专有名词。",
            }
        else:
            prompt_en = _extract_writing_from_part1(paper["part1"])
            if len(prompt_en) < 60:
                continue
            if label_base.lower() in existing_hay and len(candidates) > 1:
                continue
            return {
                "found_real": True,
                "source_type": "web_real",
                "source_url": paper["url"],
                "badge": f"🌐 联网真题 · {label_base}写作",
                "title": f"{label_base} · Writing 真题",
                "prompt": prompt_en,
                "source_zh": "",
                "tip": f"来源：{label_base}官方真题原题。建议 30 分钟内完成 150–200 词，严格紧扣 Directions 要求展开。",
            }
    return None


async def fetch_cet6_real_reading_drill(
    section_type: str = "",
    topic_hint: str = "",
    existing_titles: list[str] | None = None,
) -> dict[str, Any] | None:
    """
    Deterministically fetch verbatim official CET-6 Reading drill from public archive:
    - Section A: 短文选词（15选10 / banked_cloze）
    - Section B: 段落匹配（长篇阅读 / para_matching）
    - Section C Passage 1 / Passage 2: 仔细阅读（四选一 / mcq）
    """
    sec_low = f"{section_type} {topic_hint}".lower()
    if any(k in sec_low for k in ("选词", "短文选词", "完形", "section a", "banked")):
        target = "sec_a"
    elif any(k in sec_low for k in ("段落匹配", "信息匹配", "长篇阅读", "section b", "matching")):
        target = "sec_b"
    elif any(k in sec_low for k in ("passage 2", "passage two", "第二篇", "p2", "51-55")):
        target = "sec_c2"
    else:
        target = "sec_c1"

    existing_hay = " || ".join((existing_titles or [])).lower()
    candidates = parse_cet6_candidate_slugs(topic_hint)

    for slug, yy, mm, st in candidates[:4]:
        paper = await _fetch_paper_sections(slug)
        if not paper:
            continue
        year_group = f"{yy}年{int(mm)}月 · 六级第{st}套"
        if target == "sec_a":
            parsed = _extract_section_a_banked_cloze(paper["part3"], paper["ans_map"])
            if not parsed:
                continue
            first_line = parsed["passage_text"].splitlines()[0][:58].rstrip(" .,;")
            title = f"{yy}年{int(mm)}月第{st}套 · 短文选词（{first_line}…）"
            if title.lower() in existing_hay and len(candidates) > 1:
                continue
            return {
                "found_real": True,
                "source_type": "web_real",
                "source_url": paper["url"],
                "drill_type": "banked_cloze",
                "word_bank": parsed["word_bank"],
                "year_group": year_group,
                "section_code": "Section A · 短文选词（15选10）",
                "badge": f"🌐 联网真题 · 第{st}套 短文选词",
                "title": title,
                "source_note": f"联网提取自 {yy}年{int(mm)}月六级第{st}套真题原卷 Part III Section A（15选10，含官方标准答案）",
                "passage_text": parsed["passage_text"],
                "questions": parsed["questions"],
                "voice": "en-US-AriaNeural",
                "difficulty_rank": 3,
            }
        elif target == "sec_b":
            parsed = _extract_section_b_para_matching(paper["part3"], paper["ans_map"])
            if not parsed:
                continue
            raw_title = parsed.get("title") or f"Long Passage Matching (Set {st})"
            title = f"{raw_title}（{yy}年{int(mm)}月第{st}套·段落匹配）"
            if title.lower() in existing_hay and len(candidates) > 1:
                continue
            return {
                "found_real": True,
                "source_type": "web_real",
                "source_url": paper["url"],
                "drill_type": "para_matching",
                "para_letters": parsed["para_letters"],
                "year_group": year_group,
                "section_code": "Section B · 段落匹配（长篇阅读）",
                "badge": f"🌐 联网真题 · 第{st}套 段落匹配",
                "title": title,
                "source_note": f"联网提取自 {yy}年{int(mm)}月六级第{st}套真题原卷 Part III Section B（{len(parsed['para_letters'])}段，10题匹配，含官方答案）",
                "passage_text": parsed["passage_text"],
                "questions": parsed["questions"],
                "voice": "en-US-AriaNeural",
                "difficulty_rank": 3,
            }
        else:
            pno = 2 if target == "sec_c2" else 1
            parsed = _extract_section_c_passage(paper["part3"], paper["ans_map"], passage_no=pno)
            if not parsed:
                continue
            first_line = parsed["passage_text"].splitlines()[0][:58].rstrip(" .,;")
            title = f"{yy}年{int(mm)}月第{st}套 Passage {pno}（{first_line}…）"
            if title.lower() in existing_hay and len(candidates) > 1:
                continue
            return {
                "found_real": True,
                "source_type": "web_real",
                "source_url": paper["url"],
                "drill_type": "mcq",
                "year_group": year_group,
                "section_code": f"Section C · 仔细阅读 Passage {pno}",
                "badge": f"🌐 联网真题 · 第{st}套 Passage {pno}",
                "title": title,
                "source_note": f"联网提取自 {yy}年{int(mm)}月六级第{st}套真题原卷 Part III Section C Passage {pno}（含官方标准答案）",
                "passage_text": parsed["passage_text"],
                "questions": parsed["questions"],
                "voice": "en-US-AriaNeural",
                "difficulty_rank": 4 if pno == 2 else 3,
            }
    return None
