from __future__ import annotations

import json
import re
from typing import Any
from openai import AsyncOpenAI

from .database import get_settings
from .research_service import search_academic_sources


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
    return json.loads(text)


def _get_client_and_model(llm_override: dict[str, str] | None = None) -> tuple[AsyncOpenAI, str]:
    override = llm_override or {}
    settings = get_settings()
    api_key = (override.get("api_key") or "").strip() or settings.get("llm_api_key", "").strip()
    base_url = (
        (override.get("base_url") or "").strip()
        or settings.get("llm_base_url", "").strip()
        or "https://api.deepseek.com"
    )
    model = (
        (override.get("model") or "").strip()
        or settings.get("llm_model", "").strip()
        or "deepseek-chat"
    )
    if not api_key:
        raise RuntimeError(
            "尚未配置 AI API Key。请点击右上角【设置】填入你的 DeepSeek API Key（或免费硅基流动 / OpenRouter / 高校免费 OpenAI 兼容接口）。密钥仅保存在你的个人浏览器本地。"
        )
    client = AsyncOpenAI(api_key=api_key, base_url=base_url, timeout=75.0)
    return client, model


async def test_connection(llm_override: dict[str, str] | None = None) -> dict[str, Any]:
    client, model = _get_client_and_model(llm_override)
    resp = await client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": "Reply with exactly: OK"}],
        max_tokens=10,
        temperature=0,
    )
    reply = (resp.choices[0].message.content or "").strip()
    return {"ok": True, "model": model, "reply": reply}


async def explain_selected_expression(
    expression: str,
    context_sentence: str = "",
    discipline: str = "General Academic",
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Quickly explain any user-highlighted word, collocation, or phrase in context for flashcard creation."""
    client, model = _get_client_and_model(llm_override)
    prompt = f"""你是六级、雅思 7.5+ 与学术英语导师。学习者在精读文章（领域：{discipline}）时手动划选了以下表达，请结合所在原句给出简洁精准的记忆卡片释义。
选中表达："{expression}"
所在原句："{context_sentence}"

严格返回合法 JSON，不要额外文字：
{{
  "front": "规范整理后的英文表达（保留核心搭配或原形，不要冗长）",
  "phonetic": "音标（单词或短搭配可给，长片段留空）",
  "back": "精准中文释义（结合本句语境）｜雅思或学术写作中的地道用法简注（35字以内）",
  "tag": "从 IELTS / CET-6 / Academic / Collocation 中选最贴切的一个",
  "context_sentence": "原句（若原句过长可保留最清晰的一句）"
}}"""
    resp = await client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": prompt}],
        temperature=0.2,
    )
    return _extract_json(resp.choices[0].message.content or "{}")


async def deconstruct_sentence(
    sentence: str,
    discipline: str = "General Academic",
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    client, model = _get_client_and_model(llm_override)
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
    resp = await client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": prompt}],
        temperature=0.25,
    )
    return _extract_json(resp.choices[0].message.content or "{}")


async def grade_writing(
    passage_title: str,
    prompt_text: str,
    user_text: str,
    discipline: str = "General Academic",
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    client, model = _get_client_and_model(llm_override)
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
    resp = await client.chat.completions.create(
        model=model,
        messages=[
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user_prompt},
        ],
        temperature=0.3,
    )
    return _extract_json(resp.choices[0].message.content or "{}")


async def grade_exam_submission(
    mode: str,
    prompt_text: str,
    user_text: str,
    source_zh: str = "",
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Dedicated official-rubric grading for IELTS Writing, CET-6 Writing, and CET-6 Translation."""
    client, model = _get_client_and_model(llm_override)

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

    resp = await client.chat.completions.create(
        model=model,
        messages=[
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user_msg},
        ],
        temperature=0.3,
    )
    return _extract_json(resp.choices[0].message.content or "{}")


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
    client, model = _get_client_and_model(llm_override)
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
            client, model = _get_client_and_model(llm_override)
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
