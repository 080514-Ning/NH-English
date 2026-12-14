from __future__ import annotations

import re
from typing import Any


LEVEL_META = {
    1: {"rank": 1, "cefr": "B2", "label": "Lv.1 · 六级打底", "desc": "句式清晰、高频实词为主，适合顺手热身"},
    2: {"rank": 2, "cefr": "B2+", "label": "Lv.2 · 六级高分 / 雅思 6.5", "desc": "含典型从句与书面搭配，稳固阅读与写作底座"},
    3: {"rank": 3, "cefr": "C1", "label": "Lv.3 · 雅思 7.0 核心", "desc": "复合长难句与抽象词汇密集，主力冲刺档"},
    4: {"rank": 4, "cefr": "C1+", "label": "Lv.4 · 雅思 7.5+ / 学术期刊", "desc": "高密度学术名词与严谨论证结构，对标顶刊阅读"},
}


def compute_difficulty_profile(
    sentences: list[dict[str, Any]],
    vocab: list[dict[str, Any]],
    category: str = "ielts",
    difficulty_str: str = "",
) -> dict[str, Any]:
    all_words: list[str] = []
    sent_lengths: list[int] = []
    for s in sentences:
        words = re.findall(r"[A-Za-z]+(?:-[A-Za-z]+)?", s.get("text", ""))
        if words:
            all_words.extend(words)
            sent_lengths.append(len(words))

    word_count = len(all_words)
    avg_sent_len = round(sum(sent_lengths) / max(1, len(sent_lengths)), 1)
    # Academic/advanced lexical density proxy: proportion of words >= 8 chars
    long_words = [w for w in all_words if len(w.replace("-", "")) >= 8]
    adv_ratio = round(100.0 * len(long_words) / max(1, word_count))

    # Determine calibrated 1..4 rank combining editorial label + real lexical/syntactic metrics
    d_lower = (difficulty_str or "").lower()
    if "7.5" in d_lower or "c1+" in d_lower or "nature" in d_lower or (category == "academic" and adv_ratio >= 27):
        rank = 4
    elif "7.0" in d_lower or "c1" in d_lower or category == "academic":
        rank = 3
    elif "6.5" in d_lower or "cet-6+" in d_lower or "b2+" in d_lower:
        rank = 2
    elif "cet-6" in d_lower or "b2" in d_lower:
        rank = 1
    else:
        # Fallback purely from text statistics (for custom imported passages)
        score = avg_sent_len * 0.65 + adv_ratio * 0.9
        if score >= 44:
            rank = 4
        elif score >= 36:
            rank = 3
        elif score >= 29:
            rank = 2
        else:
            rank = 1

    meta = LEVEL_META[rank]
    vocab_preview = [v.get("term", "") for v in vocab[:3] if v.get("term")]
    if not vocab_preview:
        # Pick top 3 distinct long content words as preview for offline custom imports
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
        "word_count": word_count,
        "avg_sentence_len": avg_sent_len,
        "adv_word_ratio": adv_ratio,
        "vocab_preview": vocab_preview,
    }
