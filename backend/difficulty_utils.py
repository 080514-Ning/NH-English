from __future__ import annotations

import re
from typing import Any


LEVEL_META = {
    1: {
        "rank": 1,
        "cefr": "B1+",
        "label": "Lv.1 · 听力入门",
        "desc": "日常对话与清晰口语短句，专攻辨音热身与连读节奏",
    },
    2: {
        "rank": 2,
        "cefr": "B2",
        "label": "Lv.2 · 六级听力 / 雅思基础",
        "desc": "六级长对话/科普听力、雅思 Part 2 独白或句式平缓短文",
    },
    3: {
        "rank": 3,
        "cefr": "B2+",
        "label": "Lv.3 · 六级阅读 / 学术讲座",
        "desc": "听力学术讲座或六级书面阅读转精听，开始密集出现从句",
    },
    4: {
        "rank": 4,
        "cefr": "C1",
        "label": "Lv.4 · 雅思 7.0 阅读精听",
        "desc": "雅思书面阅读转精听，长难句与抽象词汇密集，盲听挑战较高",
    },
    5: {
        "rank": 5,
        "cefr": "C1+",
        "label": "Lv.5 · 雅思 7.5+ / 学术顶刊",
        "desc": "顶刊级学术信息密度与专业表达，精听与精读双重天花板",
    },
}

MATERIAL_META = {
    "listening": {
        "type": "listening",
        "label": "🎧 听力",
        "short": "听力",
        "note": "口语化对话/讲座原声稿，天然贴合六级与雅思听力节奏",
    },
    "reading": {
        "type": "reading",
        "label": "📖 阅读转精听",
        "short": "阅读文章",
        "note": "原为书面阅读文章，直接盲听难度显著高于听力语料，建议先 0.9x 或结合 02 精读拆句",
    },
    "academic": {
        "type": "academic",
        "label": "🎓 学术文献",
        "short": "学术文章",
        "note": "高密度学术书面语料，放精听属高阶挑战，推荐先精读主干再盲听复盘",
    },
}


_CLAUSE_MARKERS = re.compile(
    r"\b(although|though|whereas|while|because|since|unless|until|whether|which|whose|whom|whereby|wherein|"
    r"nevertheless|nonetheless|consequently|furthermore|moreover|however|therefore|despite|notwithstanding)\b",
    re.I,
)


def _count_syllables(word: str) -> int:
    w = re.sub(r"[^a-z]", "", word.lower())
    if not w:
        return 0
    if len(w) <= 3:
        return 1
    w = re.sub(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$", "", w)
    w = re.sub(r"^y", "", w)
    groups = re.findall(r"[aeiouy]{1,2}", w)
    return max(1, len(groups))


def _grade_by_text_metrics(
    avg_sent_len: float,
    adv_ratio: float,
    fk_grade: float,
    complex_word_ratio: float,
    clause_density: float,
) -> int:
    """
    Calibrated 1..5 CEFR/exam difficulty scorer purely from objective English text complexity:
    - Lv.1 (B1+): simple short sentences, low Latinate/polysyllabic ratio (FK < 8.0)
    - Lv.2 (B2):  clear everyday news/short essays (FK 8.0 - 10.4)
    - Lv.3 (B2+): CET-6 reading / structured commentary (FK 10.5 - 12.6)
    - Lv.4 (C1):  IELTS 7.0 academic reading / dense multi-clause prose (FK 12.7 - 15.0)
    - Lv.5 (C1+): IELTS 7.5+ / Nature-level academic prose (FK >= 15.1)
    """
    composite = (
        fk_grade * 0.55
        + (avg_sent_len * 0.30)
        + (adv_ratio * 0.18)
        + (complex_word_ratio * 0.15)
        + (clause_density * 1.4)
    )
    if composite >= 22.8 or (fk_grade >= 15.2 and adv_ratio >= 34):
        return 5
    if composite >= 18.2 or (fk_grade >= 12.8 and adv_ratio >= 26):
        return 4
    if composite >= 14.0 or (fk_grade >= 10.4 and avg_sent_len >= 16.5):
        return 3
    if composite >= 10.2 or avg_sent_len >= 13.0:
        return 2
    return 1


def infer_material_type(
    passage_id: str = "",
    category: str = "ielts",
    difficulty_str: str = "",
    source_note: str = "",
    subtitle: str = "",
    sentences: list[dict[str, Any]] | None = None,
) -> str:
    pid = (passage_id or "").lower()
    d_low = (difficulty_str or "").lower().strip()
    hay = f"{source_note or ''} {subtitle or ''} {difficulty_str or ''}".lower()

    if (
        pid.startswith("listen_")
        or "listening" in d_low
        or "真听力" in hay
        or "听力语料" in hay
        or "听力原文" in hay
        or "🎧 听力" in hay
    ):
        return "listening"

    # Also detect multi-speaker dialogue transcripts imported by users
    if sentences:
        speaker_lines = sum(
            1
            for s in sentences
            if re.match(r"^\s*[A-Za-z][A-Za-z0-9 ._-]{0,14}\s*[:：]\s*", s.get("text", ""))
        )
        if speaker_lines >= 2:
            return "listening"

    # Ignore legacy hardcoded placeholder "Custom · Academic" on user-imported passages
    is_custom_imported = pid.startswith("custom_") or category == "custom" or d_low == "custom · academic"
    if is_custom_imported:
        return "reading"

    if category == "academic" or "顶刊" in hay or "nature" in d_low:
        return "academic"
    return "reading"


def compute_difficulty_profile(
    sentences: list[dict[str, Any]],
    vocab: list[dict[str, Any]],
    category: str = "ielts",
    difficulty_str: str = "",
    passage_id: str = "",
    source_note: str = "",
    subtitle: str = "",
) -> dict[str, Any]:
    all_words: list[str] = []
    sent_lengths: list[int] = []
    clause_hits = 0
    for s in sentences:
        raw_s = s.get("text", "")
        # Strip leading speaker labels like "W:" / "Tutor:" when measuring sentence length
        clean_s = re.sub(r"^\s*[A-Za-z][A-Za-z0-9 ._-]{0,14}\s*[:：]\s*", "", raw_s)
        words = re.findall(r"[A-Za-z]+(?:-[A-Za-z]+)?", clean_s)
        if words:
            all_words.extend(words)
            sent_lengths.append(len(words))
            clause_hits += len(_CLAUSE_MARKERS.findall(clean_s)) + clean_s.count(";") + clean_s.count("—")

    word_count = len(all_words)
    sent_count = max(1, len(sent_lengths))
    avg_sent_len = round(sum(sent_lengths) / sent_count, 1)
    # Academic/advanced lexical density proxy: proportion of words >= 8 chars
    long_words = [w for w in all_words if len(w.replace("-", "")) >= 8]
    adv_ratio = round(100.0 * len(long_words) / max(1, word_count))

    syllables_list = [_count_syllables(w) for w in all_words]
    avg_syllables = sum(syllables_list) / max(1, word_count)
    complex_words = sum(1 for syl in syllables_list if syl >= 3)
    complex_word_ratio = round(100.0 * complex_words / max(1, word_count), 1)
    fk_grade = max(1.0, round(0.39 * avg_sent_len + 11.8 * avg_syllables - 15.59, 1))
    clause_density = round(clause_hits / sent_count, 2)

    mat_type = infer_material_type(
        passage_id=passage_id,
        category=category,
        difficulty_str=difficulty_str,
        source_note=source_note,
        subtitle=subtitle,
        sentences=sentences,
    )
    mat_meta = MATERIAL_META[mat_type]

    # Calibrated 1..5 difficulty gradient accounting for listening-register vs written-reading-register!
    d_lower = (difficulty_str or "").lower().strip()
    pid_lower = (passage_id or "").lower()
    score = avg_sent_len * 0.65 + adv_ratio * 0.85
    is_custom_or_ai = (
        pid_lower.startswith("custom_")
        or pid_lower.startswith("ai_")
        or category == "custom"
        or d_lower == "custom · academic"
    )

    if mat_type == "listening":
        if "lv.1" in d_lower or "part 1" in d_lower:
            rank = 1
        elif "lv.2" in d_lower or "part 2" in d_lower:
            rank = 2
        elif "lv.3" in d_lower or "part 3" in d_lower or "part 4" in d_lower or "讲座" in (subtitle or ""):
            rank = 3
        elif score >= 36:
            rank = 3
        elif score >= 25:
            rank = 2
        else:
            rank = 1
    elif is_custom_or_ai:
        # User-imported & AI-discovered passages are always graded objectively by real text complexity
        rank = _grade_by_text_metrics(avg_sent_len, adv_ratio, fk_grade, complex_word_ratio, clause_density)
        if rank >= 4 and mat_type == "reading" and adv_ratio >= 34:
            mat_meta = MATERIAL_META["academic"]
    elif mat_type == "academic" or "7.5" in d_lower or "c1+" in d_lower or "nature" in d_lower:
        rank = 5
    elif category == "ielts":
        if "7.5" in d_lower or score >= 49:
            rank = 5
        elif "7.0" in d_lower or adv_ratio >= 34 or avg_sent_len >= 21.5:
            rank = 4
        else:
            rank = 3
    elif category == "cet6":
        if "cet-6+" in d_lower or adv_ratio >= 36 or avg_sent_len >= 24.0:
            rank = 4
        elif adv_ratio >= 28 or avg_sent_len >= 20.5:
            rank = 3
        else:
            rank = 2
    else:
        rank = _grade_by_text_metrics(avg_sent_len, adv_ratio, fk_grade, complex_word_ratio, clause_density)

    meta = LEVEL_META[rank]
    vocab_preview = [v.get("term", "") for v in vocab[:3] if v.get("term")]
    if not vocab_preview:
        seen: set[str] = set()
        for w in sorted(long_words, key=len, reverse=True):
            lw = w.lower()
            if lw not in seen:
                seen.add(lw)
                vocab_preview.append(w)
            if len(vocab_preview) >= 3:
                break

    return {
        "rank": meta["rank"],
        "cefr": meta["cefr"],
        "label": meta["label"],
        "desc": meta["desc"],
        "material_type": mat_meta["type"],
        "material_label": mat_meta["label"],
        "material_short": mat_meta["short"],
        "material_note": mat_meta["note"],
        "word_count": word_count,
        "avg_sentence_len": avg_sent_len,
        "adv_word_ratio": adv_ratio,
        "vocab_preview": vocab_preview,
    }
