from __future__ import annotations

import json
import re
from typing import Any
import httpx
from openai import APIConnectionError, APITimeoutError, AsyncOpenAI

from .database import get_settings
from .research_service import search_academic_sources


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
                # Look ahead to next non-whitespace char: valid closing quote is followed by : , } ] or end
                j = i + 1
                while j < n and text[j] in " \t\r\n":
                    j += 1
                if j >= n or text[j] in ":,}]":
                    in_string = False
                    out.append(ch)
                else:
                    # Unescaped internal quote inside a JSON string value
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


def _format_llm_network_error(exc: Exception, base_url: str) -> RuntimeError:
    if ".edu.cn" in base_url.lower():
        return RuntimeError(
            f"连接高校内网 API（{base_url}）超时或被拒。若你正在访问 Render 云端网页，海外云机房无法连通校园内网 API——请改用 DeepSeek / 硅基流动 / 阿里云百炼等公网 API，或在电脑本地版（127.0.0.1:8765）使用校园网免费 API。"
        )
    return RuntimeError(f"连接 AI 接口（{base_url}）超时或网络不可达，请检查 Base URL、Key 或稍后重试：{exc}")


def _get_client_and_model(
    llm_override: dict[str, str] | None = None,
    fast_timeout: bool = False,
) -> tuple[AsyncOpenAI, str, str]:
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
            "尚未配置 AI API Key。请点击右上角【设置】填入你的 DeepSeek API Key（或免费硅基流动 / OpenRouter / 阿里云百炼接口）。密钥仅保存在你的个人浏览器本地。"
        )
    # Plain float timeout avoids httpx/httpx2 mismatch across Python/OpenAI SDK versions,
    # and keeps short tasks well under Render's 30s gateway limit to prevent raw 502 errors.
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
    async with httpx.AsyncClient(timeout=4.5, follow_redirects=True) as client:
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
        try:
            gr = await client.get(
                "https://translate.googleapis.com/translate_a/single",
                params={"client": "gtx", "sl": "en", "tl": "zh-CN", "dt": "t", "q": expr},
            )
            if gr.status_code == 200:
                payload = gr.json()
                if isinstance(payload, list) and payload and isinstance(payload[0], list):
                    parts = [seg[0] for seg in payload[0] if isinstance(seg, list) and seg and seg[0]]
                    meaning = "".join(parts).strip()
        except Exception:
            pass

        # 3. Tier 2: Youdao Suggest dictionary (fast in China & overseas for words/collocations)
        if not meaning:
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

        # 4. Tier 3: MyMemory free translation API
        if not meaning:
            try:
                tr = await client.get(
                    "https://api.mymemory.translated.net/get",
                    params={"q": expr, "langpair": "en|zh-CN"},
                )
                if tr.status_code == 200:
                    meaning = ((tr.json().get("responseData") or {}).get("translatedText") or "").strip()
            except Exception:
                pass

    if not meaning:
        return None
    return {
        "front": expr,
        "phonetic": phonetic,
        "back": f"{meaning}（基础词典兜底释义；配置公网 AI API 后可显示深度语境与学术搭配）",
        "tag": "Highlight",
        "context_sentence": context_sentence,
    }


async def explain_selected_expression(
    expression: str,
    context_sentence: str = "",
    discipline: str = "General Academic",
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Quickly explain any user-highlighted word, collocation, or phrase in context for flashcard creation."""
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
        resp = await client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_msg},
            ],
            temperature=0.3,
        )
        return _extract_json(resp.choices[0].message.content or "{}")
    except (APIConnectionError, APITimeoutError, httpx.TimeoutException) as exc:
        raise _format_llm_network_error(exc, base_url) from exc


async def generate_exam_prompt_via_agent(
    mode: str,
    topic_hint: str = "",
    length_style: str = "standard",
    existing_titles: list[str] | None = None,
    llm_override: dict[str, str] | None = None,
) -> dict[str, Any]:
    """
    AI Exam Prompt Agent: generates fresh, non-repetitive, exam-authentic IELTS Writing,
    CET-6 Writing, or full-length CET-6 Translation prompts on demand.
    """
    client, model, base_url = _get_client_and_model(llm_override)
    avoid_list = "、".join((existing_titles or [])[-12:]) or "无"
    topic_clause = f"用户指定主题方向：{topic_hint.strip()}" if topic_hint.strip() else "请自主挑选近三年真实考场高频、有思辨度且未重复的新话题"

    if mode == "cet6_translation":
        char_target = "220~270 个汉字（加长强化训练篇幅，5~6 个层次丰富的长短句）" if length_style == "extended" else "165~200 个汉字（严格对标大学英语六级真题段落翻译标准篇幅，4~5 句）"
        prompt = f"""你是大学英语六级（CET-6）资深命题专家与智能寻题助手。请为考生命制一道高度还原真实六级考场风格的中文段落翻译题。
{topic_clause}
篇幅要求：{char_target}
严禁重复以下已有题目：{avoid_list}
命题要求：涵盖中国当代社会、科技发展、生态环保、传统文化、高等教育或公共基础设施等六级经典领域，自然埋入 4~6 个典型汉译英难点（无主句、四字格、长定语、专有文化/科技词汇）。

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，中文引号请用「」或“”）：
{{
  "badge": "AI 寻题 · 六级翻译（如：文化/科技/生态）",
  "title": "简练中文标题（8~14字）",
  "prompt": "请将以下中文段落翻译为地道、准确的英文（六级段落翻译标准）：",
  "source_zh": "完整的中文翻译原文段落（严格达到要求字数，不要偷工减料）",
  "tip": "3~4 个核心难点词提示与断句重构建议（40~70字）"
}}"""
    elif mode == "cet6_writing":
        prompt = f"""你是大学英语六级（CET-6）资深命题专家。请为考生命制一道高度还原近年真实六级考场风格的英文写作题（观点论证、名言阐释或社会现象评述）。
{topic_clause}
严禁重复以下已有题目：{avoid_list}

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号或「」）：
{{
  "badge": "AI 寻题 · 六级写作",
  "title": "简练英文标题（4~8词）",
  "prompt": "完整的英文六级作文 Directions 题干（要求 at least 150 words）",
  "source_zh": "",
  "tip": "审题立意与三段式展开建议（40~70字）"
}}"""
    else:
        sub_type = "IELTS Academic Task 1 数据图表/流程描述题（给出清晰具体数值以便纯文本练习）" if length_style == "task1" else "IELTS Academic Task 2 大作文议论文（Discuss both views / To what extent do you agree / Do advantages outweigh disadvantages / Problem & Solution 四选一）"
        prompt = f"""你是资深雅思写作命题专家。请为考生命制一道高度还原剑桥雅思真题风格的英文写作题。
题型定位：{sub_type}
{topic_clause}
严禁重复以下已有题目：{avoid_list}

严格返回合法 JSON（注意：JSON 字符串值内部严禁出现英文双引号 "，如需引用请用单引号或「」）：
{{
  "badge": "AI 寻题 · IELTS {'Task 1' if length_style == 'task1' else 'Task 2'}",
  "title": "简练英文标题（4~8词）",
  "prompt": "地道、严谨的完整雅思英文题干",
  "source_zh": "",
  "tip": "考官视角的审题破题点与扣分避坑提示（40~70字）"
}}"""

    try:
        resp = await client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.7,
        )
        raw_out = resp.choices[0].message.content or "{}"
        return _extract_json(raw_out)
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
