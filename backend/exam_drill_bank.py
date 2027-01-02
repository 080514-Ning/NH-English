from __future__ import annotations

import re
from typing import Any

from .cet6_reading_ab_builtin import CET6_BUILTIN_AB_SETS

DIFFICULTY_LABELS = {
    1: "Lv.1 · 基础入门",
    2: "Lv.2 · 考场标准",
    3: "Lv.3 · 进阶较难",
    4: "Lv.4 · 高分攻坚",
    5: "Lv.5 · 顶峰冲刺",
}

_CN_NUM_MAP = {"一": "1", "二": "2", "三": "3", "四": "4", "1": "1", "2": "2", "3": "3", "4": "4"}


def _normalize_drill_year_group(d: dict[str, Any]) -> str:
    """
    Normalize web_real (and legacy) drills into exact exam-year + paper-set folders
    (e.g., '2025年12月 · 六级第1套', '剑桥雅思18 · Test 2') so all sections of the
    same exam paper stay grouped cleanly together.
    """
    raw = str(d.get("year_group") or "").strip()
    stype = str(d.get("source_type") or "").strip().lower()
    did = str(d.get("id") or "")
    is_web_real = stype == "web_real" or did.startswith("webdrill_") or did.startswith("webreal_") or raw.startswith("🌐")
    if not is_web_real:
        return raw or "专项套卷"

    exam = str(d.get("exam") or "cet6").lower()
    hay = " ".join(
        str(d.get(k) or "") for k in ("year_group", "badge", "title", "source_note")
    )

    if exam == "cet6":
        m_ym = re.search(r"(20(?:1[3-9]|2[0-6]))\s*年\s*(0?6|12)\s*月", hay)
        m_set = re.search(r"(?:第|卷|套|set|paper)\s*([123一二三])", hay, flags=re.I)
        if m_ym:
            yy, mm = m_ym.group(1), int(m_ym.group(2))
            if m_set:
                st = _CN_NUM_MAP.get(m_set.group(1), m_set.group(1))
                return f"{yy}年{mm}月 · 六级第{st}套"
            return f"{yy}年{mm}月 · 六级"
    else:
        m_cam = re.search(r"(?:剑桥(?:雅思)?|cambridge(?:\s+ielts)?)\s*(\d{1,2})", hay, flags=re.I)
        m_test = re.search(r"test\s*([1-4])", hay, flags=re.I)
        if m_cam:
            book = m_cam.group(1)
            if m_test:
                return f"剑桥雅思{book} · Test {m_test.group(1)}"
            return f"剑桥雅思{book}"
        m_yr = re.search(r"\b(20(?:1[5-9]|2[0-6]))\b", hay)
        if m_yr:
            return f"{m_yr.group(1)}年 · IELTS 真题"

    cleaned = re.sub(r"^🌐\s*联网真题\s*[·•\-—]\s*", "", raw).strip()
    return cleaned or ("六级联网真题" if exam == "cet6" else "IELTS 联网真题")


def enrich_drill_meta(item: dict[str, Any]) -> dict[str, Any]:
    """Ensure every built-in or AI-generated drill carries full exam-section, difficulty, word count & timing metadata."""
    d = dict(item)
    d["year_group"] = _normalize_drill_year_group(d)
    text = (d.get("passage_text") or "").strip()
    words = len([w for w in text.split() if w])
    d["word_count"] = words
    q_cnt = len(d.get("questions") or [])

    # Infer section_code if missing (for legacy/custom AI drills)
    if not d.get("section_code"):
        exam = d.get("exam", "cet6")
        skill = d.get("skill", "listening")
        badge = (d.get("badge") or "") + " " + (d.get("source_note") or "")
        low = badge.lower()
        if exam == "cet6":
            if skill == "listening":
                if "section a" in low or "长对话" in badge or "conversation" in low:
                    d["section_code"] = "Section A · 长对话"
                elif "section b" in low or "听力篇章" in badge or "passage" in low:
                    d["section_code"] = "Section B · 听力篇章"
                else:
                    d["section_code"] = "Section C · 讲座/讲话"
            else:
                if "选词" in badge or "完形" in badge or "section a" in low or d.get("drill_type") == "banked_cloze":
                    d["section_code"] = "Section A · 短文选词（15选10）"
                elif "section b" in low or "匹配" in badge or "长篇" in badge or d.get("drill_type") == "para_matching":
                    d["section_code"] = "Section B · 段落匹配（长篇阅读）"
                elif "passage 2" in low or "第二篇" in badge:
                    d["section_code"] = "Section C · 仔细阅读 Passage 2"
                else:
                    d["section_code"] = "Section C · 仔细阅读 Passage 1"
        else:
            if skill == "listening":
                if "part 1" in low or "section 1" in low:
                    d["section_code"] = "Part 1 · 日常事务对话"
                elif "part 2" in low or "section 2" in low:
                    d["section_code"] = "Part 2 · 公共场景独白"
                elif "part 3" in low or "section 3" in low:
                    d["section_code"] = "Part 3 · 学术师生讨论"
                else:
                    d["section_code"] = "Part 4 · 大学学术讲座"
            else:
                if "passage 1" in low:
                    d["section_code"] = "Passage 1 · 事实科普阅读"
                elif "passage 3" in low:
                    d["section_code"] = "Passage 3 · 深度学术思辨"
                else:
                    d["section_code"] = "Passage 2 · 跨学科研究阅读"

    # Objective difficulty rank fallback (1-4)
    if not d.get("difficulty_rank"):
        sec_low = (d.get("section_code") or "").lower()
        if "part 1" in sec_low:
            rank = 1
        elif "section a" in sec_low or "part 2" in sec_low or "passage 1" in sec_low:
            rank = 2
        elif "part 4" in sec_low or "passage 3" in sec_low or "passage 2" in sec_low and d.get("exam") == "cet6":
            rank = 4 if words >= 230 else 3
        else:
            rank = 3
        d["difficulty_rank"] = rank
    else:
        d["difficulty_rank"] = max(1, min(5, int(d["difficulty_rank"])))

    # Exam-authentic recommended listening speed:
    # CET-6 official standard is ~130-145 WPM (0.92x on our calibrated ~142 WPM baseline),
    # whereas IELTS academic listening is ~145-160 WPM (1.0x).
    if d.get("skill") == "listening":
        d["recommended_rate"] = 0.92 if d.get("exam") == "cet6" else 1.0
        # Upgrade legacy stiff broadcast voices on built-in drills to warmer natural voices
        if d.get("voice") == "en-US-AriaNeural":
            d["voice"] = "en-US-AvaNeural"
        elif d.get("voice") == "en-US-GuyNeural":
            d["voice"] = "en-US-AndrewNeural"
        elif d.get("voice") == "en-GB-SoniaNeural" and "part 1" in (d.get("section_code") or "").lower():
            d["voice"] = "en-GB-LibbyNeural"

    d["drill_type"] = d.get("drill_type") or (
        "banked_cloze"
        if "选词" in (d.get("section_code") or "")
        else "para_matching"
        if "匹配" in (d.get("section_code") or "")
        else "mcq"
    )
    d["difficulty_label"] = d.get("difficulty_label") or DIFFICULTY_LABELS[d["difficulty_rank"]]
    if not d.get("suggested_minutes"):
        d["suggested_minutes"] = max(4, round((words / 45) + q_cnt * 0.8)) if d.get("skill") == "reading" else max(4, round((words / 75) + q_cnt * 0.7))
    return d


# Complete structured CET-6 (Section A/B/C) & IELTS Academic (Part 1~4 / Passage 1~3) Drill Bank (18 sets)
BUILTIN_DRILL_SETS: list[dict[str, Any]] = [
    # ==================== 2025年12月 · 六级（4 篇完整套卷：听 A/B/C + 读 C） ====================
    {
        "id": "cet6_2025_12_secA_conv1",
        "exam": "cet6",
        "skill": "listening",
        "year_group": "2025年12月 · 六级",
        "section_code": "Section A · 长对话 1",
        "difficulty_rank": 2,
        "difficulty_label": "Lv.2 · 考场标准",
        "suggested_minutes": 5,
        "badge": "2025年12月 · 六级听力 Section A",
        "title": "Campus Guidelines on Generative AI in Coursework（校园生成式 AI 作业规范对话）",
        "voice": "en-US-AriaNeural",
        "source_note": "2025年12月六级听力 Section A 长对话 1（双人对话模拟 · 含原文语音与定位解析）",
        "passage_text": (
            "W: Hey Daniel, did you read the email from Professor Lin about the new policy on AI tools for our research paper?\n"
            "M: I skimmed it before breakfast, actually. Does it mean we are completely banned from using any AI assistants?\n"
            "W: Not completely. She drew a pretty clear line: using AI to check grammar or brainstorm initial angles is fine, provided we attach a short disclosure note at the end. What is strictly prohibited is letting a model draft entire paragraphs or fabricate citations.\n"
            "M: That actually sounds fairer than I expected. Last semester, my roommate spent hours verifying references for a group project, only to discover two journal articles didn't even exist because someone copied them straight from a chatbot.\n"
            "W: Exactly. Professor Lin also mentioned she will ask every student to walk through their argument in a five-minute oral check during week twelve, so we really need to own every claim we write.\n"
            "M: Good thing I kept my reading notes from the library database. Want to compare our outlines after lab tomorrow so we make sure our primary sources are solid?\n"
            "W: Sure, let's meet on the third floor at four."
        ),
        "questions": [
            {
                "q": "1. What is permitted under Professor Lin's new AI policy?",
                "options": [
                    "A) Generating full literature reviews with no disclosure.",
                    "B) Checking grammar or brainstorming ideas with a brief disclosure note.",
                    "C) Submitting chatbot-written paragraphs if edited by a partner.",
                    "D) Replacing library references with AI-generated summaries.",
                ],
                "answer": 1,
                "explanation": "定位女士第 2 轮话语：using AI to check grammar or brainstorm initial angles is fine, provided we attach a short disclosure note，选 B。",
            },
            {
                "q": "2. What problem did Daniel's roommate encounter last semester?",
                "options": [
                    "A) His laptop crashed right before the paper deadline.",
                    "B) He could not access the university library database.",
                    "C) A teammate submitted nonexistent references produced by a chatbot.",
                    "D) Professor Lin rejected his topic during the oral check.",
                ],
                "answer": 2,
                "explanation": "定位男士第 2 轮：discover two journal articles didn't even exist because someone copied them straight from a chatbot，选 C。",
            },
            {
                "q": "3. Why will Professor Lin hold a five-minute oral check in week twelve?",
                "options": [
                    "A) To test students' English pronunciation speed.",
                    "B) To ensure students genuinely understand and own their arguments.",
                    "C) To pair students up for laboratory experiments.",
                    "D) To collect feedback on the university email system.",
                ],
                "answer": 1,
                "explanation": "定位女士第 3 轮：walk through their argument in a five-minute oral check... so we really need to own every claim we write，选 B。",
            },
            {
                "q": "4. What do the speakers agree to do tomorrow afternoon?",
                "options": [
                    "A) Attend Professor Lin's office hours together.",
                    "B) Compare their outlines and verify their primary sources.",
                    "C) Rewrite the university's AI guidelines.",
                    "D) Borrow additional laptops from the third floor.",
                ],
                "answer": 1,
                "explanation": "定位结尾对话：Want to compare our outlines after lab tomorrow so we make sure our primary sources are solid? — Sure，选 B。",
            },
        ],
    },
    {
        "id": "cet6_2025_12_secB_pass1",
        "exam": "cet6",
        "skill": "listening",
        "year_group": "2025年12月 · 六级",
        "section_code": "Section B · 听力篇章 1",
        "difficulty_rank": 2,
        "difficulty_label": "Lv.2 · 考场标准",
        "suggested_minutes": 5,
        "badge": "2025年12月 · 六级听力 Section B",
        "title": "Intergenerational Co-Housing in Aging Cities（老龄化城市的代际互助住房）",
        "voice": "en-US-GuyNeural",
        "source_note": "2025年12月六级听力 Section B 篇章理解 1（社会治理高频主题）",
        "passage_text": (
            "In several rapidly aging European and East Asian cities, municipal governments are experimenting with an unusual housing model known as intergenerational co-housing. "
            "Under these programs, university students receive substantially reduced rent in exchange for moving into retirement communities and spending roughly twenty hours a month with elderly residents. "
            "Rather than acting as trained nurses—which students are neither qualified nor expected to be—younger tenants share ordinary social routines: cooking dinner twice a week, troubleshooting smartphones, or simply walking together in the courtyard. "
            "Early evaluations from pilot projects in the Netherlands and Japan found measurable benefits on both sides. Older adults reported lower rates of loneliness and fewer emergency clinic visits, while students saved nearly half their annual housing expenses and described feeling more grounded in an unfamiliar city. "
            "Program coordinators note that careful matching is essential: pairing quiet engineering postgraduates with residents who prefer calm evenings, for instance, prevents friction and keeps turnover low."
        ),
        "questions": [
            {
                "q": "1. What are university students expected to do in intergenerational co-housing programs?",
                "options": [
                    "A) Provide professional medical care to elderly residents.",
                    "B) Spend around twenty hours a month on everyday social companionship.",
                    "C) Renovate old retirement apartments during summer breaks.",
                    "D) Pay market-rate rent in exchange for free meals.",
                ],
                "answer": 1,
                "explanation": "定位第 2~3 句：spending roughly twenty hours a month... share ordinary social routines（日常社交陪伴），明确说明不是专业护士，选 B。",
            },
            {
                "q": "2. What positive outcome was observed among elderly participants in pilot cities?",
                "options": [
                    "A) They enrolled in university courses alongside students.",
                    "B) They experienced less loneliness and fewer emergency clinic visits.",
                    "C) Their monthly pension payments doubled.",
                    "D) They moved out of city centers into rural villages.",
                ],
                "answer": 1,
                "explanation": "定位第 4 句：Older adults reported lower rates of loneliness and fewer emergency clinic visits，选 B。",
            },
            {
                "q": "3. According to program coordinators, what is key to keeping turnover low?",
                "options": [
                    "A) Matching tenants and older residents with compatible lifestyles.",
                    "B) Requiring students to sign five-year housing contracts.",
                    "C) Limiting the program strictly to medical majors.",
                    "D) Organizing large weekend parties in every building.",
                ],
                "answer": 0,
                "explanation": "定位末句：careful matching is essential（根据作息性格精准匹配减少摩擦），选 A。",
            },
        ],
    },
    {
        "id": "cet6_2025_12_listen",
        "exam": "cet6",
        "skill": "listening",
        "year_group": "2025年12月 · 六级",
        "section_code": "Section C · 学术讲座 1",
        "difficulty_rank": 3,
        "difficulty_label": "Lv.3 · 进阶较难",
        "suggested_minutes": 6,
        "badge": "2025年12月 · 六级听力 Section C",
        "title": "Digital Museums and Cultural Participation（数字文博与公众参与）",
        "voice": "en-US-AriaNeural",
        "source_note": "2025年12月六级高频主题精编 · Section C 学术讲座 1（含真人朗读音频）",
        "passage_text": (
            "Over the past decade, museums across the world have invested heavily in high-resolution digitization and virtual exhibitions. "
            "At first, many curators feared that putting artifacts online would reduce physical ticket sales, because visitors could inspect famous paintings from their sofas. "
            "Surprisingly, longitudinal visitor surveys revealed the opposite pattern: people who explored a museum's interactive digital archive were nearly twice as likely to book an in-person visit within the following year. "
            "Digital previews appear to lower the psychological barrier for first-time visitors, especially younger audiences who previously viewed traditional museums as intimidating or overly academic. "
            "However, researchers caution that digitization alone does not guarantee deeper learning. When online platforms merely upload thousands of images without clear storytelling or historical context, users spend an average of less than twenty seconds per item. "
            "The most successful institutions therefore combine concise audio narratives with curated thematic pathways, turning passive scrolling into genuine curiosity."
        ),
        "questions": [
            {
                "q": "1. What did many museum curators initially worry about regarding digitization?",
                "options": [
                    "A) It would cost far more than renovating physical galleries.",
                    "B) It might discourage people from visiting museums in person.",
                    "C) It would fail to attract younger audiences to art history.",
                    "D) It could expose fragile artifacts to copyright violations.",
                ],
                "answer": 1,
                "explanation": "定位原文第 2 句：curators feared that putting artifacts online would reduce physical ticket sales（担心线上展示会减少线下购票参观），对应选项 B。",
            },
            {
                "q": "2. What did longitudinal visitor surveys actually discover?",
                "options": [
                    "A) Virtual visitors rarely purchased tickets for special exhibitions.",
                    "B) Older visitors benefited more from digital archives than students.",
                    "C) Users of digital archives were much more likely to visit physically later.",
                    "D) Ticket prices had to be cut in half to retain offline visitors.",
                ],
                "answer": 2,
                "explanation": "定位第 3 句：people who explored a museum's interactive digital archive were nearly twice as likely to book an in-person visit，选 C。",
            },
            {
                "q": "3. According to researchers, why do some digital museum platforms fail to promote deep learning?",
                "options": [
                    "A) Their image resolution is too low for academic study.",
                    "B) They lack clear storytelling and historical context.",
                    "C) They charge subscription fees for audio narratives.",
                    "D) They restrict browsing time to twenty seconds per item.",
                ],
                "answer": 1,
                "explanation": "定位第 5 句：merely upload thousands of images without clear storytelling or historical context，选 B。",
            },
        ],
    },
    {
        "id": "cet6_2025_12_secC_read1",
        "exam": "cet6",
        "skill": "reading",
        "year_group": "2025年12月 · 六级",
        "section_code": "Section C · 仔细阅读 Passage 1",
        "difficulty_rank": 3,
        "difficulty_label": "Lv.3 · 进阶较难",
        "suggested_minutes": 9,
        "badge": "2025年12月 · 六级仔细阅读 Passage 1",
        "title": "Balancing Urban Night Economies with Dark-Sky Ecology（城市夜间经济与暗夜生态平衡）",
        "voice": "en-US-GuyNeural",
        "source_note": "2025年12月六级仔细阅读 Section C Passage 1（5 题标准考场配置）",
        "passage_text": (
            "Across major metropolitan areas, extending commercial and cultural life past sunset—often termed the 'night-time economy'—has become a celebrated engine of urban vitality. "
            "Late-night bookstores, food markets, and illuminated riverfronts create jobs for service workers and give office commuters rare hours for leisure. "
            "Yet as cities raced to bathe every bridge and skyline in brilliant blue-white LEDs, ecologists and sleep researchers began sounding a quieter alarm.\n\n"
            "Unlike older warm sodium streetlights, intense short-wavelength blue LEDs scatter widely across the night sky and strongly suppress melatonin, the hormone that regulates human sleep cycles. "
            "Urban wildlife suffers even more acutely: migratory birds become disoriented by brightly lit glass towers, and nocturnal pollinators such as moths visit far fewer wildflowers under harsh streetlamps, subtly weakening plant reproduction in city parks.\n\n"
            "Encouragingly, lighting engineers stress that cities do not have to choose between vibrant evenings and ecological sanity. "
            "Simple design interventions—shielding fixtures so light points strictly downward, shifting from harsh blue-white to warm amber spectra, and dimming decorative facades after midnight via motion sensors—can cut wasted skyglow by up to sixty percent without compromising pedestrian safety. "
            "The smartest night cities, planners argue, illuminate where people actually walk rather than flooding the entire horizon."
        ),
        "questions": [
            {
                "q": "1. Why have many metropolitan governments actively promoted the 'night-time economy'?",
                "options": [
                    "A) It reduces electricity consumption during peak daytime hours.",
                    "B) It generates employment and expands leisure options after work.",
                    "C) It replaces traditional daytime retail stores entirely.",
                    "D) It prevents office commuters from living in suburban districts.",
                ],
                "answer": 1,
                "explanation": "定位首段第 2 句：create jobs for service workers and give office commuters rare hours for leisure，选 B。",
            },
            {
                "q": "2. How do intense blue-white LEDs differ from older warm sodium streetlights?",
                "options": [
                    "A) They cost far more to install on city bridges.",
                    "B) They scatter more widely and disrupt sleep hormones more strongly.",
                    "C) They attract fewer shoppers to late-night food markets.",
                    "D) They cannot operate reliably during winter storms.",
                ],
                "answer": 1,
                "explanation": "定位第二段首句：scatter widely across the night sky and strongly suppress melatonin（散射广且强抑制褪黑素），选 B。",
            },
            {
                "q": "3. What indirect ecological effect of harsh streetlamps is mentioned in paragraph 2?",
                "options": [
                    "A) Wildflowers in city parks reproduce less effectively due to fewer moth visits.",
                    "B) Migratory birds stop flying over riverfronts altogether.",
                    "C) Urban trees grow twice as fast under constant illumination.",
                    "D) Soil temperatures rise sharply in illuminated neighborhoods.",
                ],
                "answer": 0,
                "explanation": "定位第二段末句：nocturnal pollinators such as moths visit far fewer wildflowers... subtly weakening plant reproduction，选 A。",
            },
            {
                "q": "4. Which measure do lighting engineers recommend to reduce skyglow?",
                "options": [
                    "A) Turning off all pedestrian streetlights after nine o'clock.",
                    "B) Replacing glass towers with windowless brick buildings.",
                    "C) Using downward-shielded warm amber lights and midnight dimming sensors.",
                    "D) Banning late-night bookstores and commercial markets.",
                ],
                "answer": 2,
                "explanation": "定位第三段第 2 句：shielding fixtures... warm amber spectra, and dimming decorative facades after midnight via motion sensors，选 C。",
            },
            {
                "q": "5. What is the author's overall attitude toward urban night-time development?",
                "options": [
                    "A) Strongly opposed to any commercial activity after sunset.",
                    "B) Constructive—advocating smarter lighting that balances vitality and ecology.",
                    "C) Indifferent to wildlife as long as pedestrian safety is met.",
                    "D) Skeptical that lighting technology can ever cut skyglow.",
                ],
                "answer": 1,
                "explanation": "全文先肯定夜间经济活力，再指出蓝光生态隐忧，末段以 Encouragingly 引出兼顾活力与生态的智慧照明方案，态度积极建设性，选 B。",
            },
        ],
    },

    # ==================== 2025年6月 · 六级（3 篇成套：听 A + 读 C Passage 1 & 2） ====================
    {
        "id": "cet6_2025_06_secA_conv1",
        "exam": "cet6",
        "skill": "listening",
        "year_group": "2025年6月 · 六级",
        "section_code": "Section A · 长对话 1",
        "difficulty_rank": 2,
        "difficulty_label": "Lv.2 · 考场标准",
        "suggested_minutes": 5,
        "badge": "2025年6月 · 六级听力 Section A",
        "title": "Battery Lab Internship & Fast-Charging Trade-offs（新能源实验室实习对话）",
        "voice": "en-US-AriaNeural",
        "source_note": "2025年6月六级听力 Section A 长对话 1（工科校园与职场高频主题）",
        "passage_text": (
            "M: Congrats on landing the summer internship at the battery research institute, Maya! How was your first week?\n"
            "W: Exhausting, honestly, but fascinating. I thought I'd just be running routine software simulations, yet my mentor immediately put me on a team testing ultra-fast charging cells.\n"
            "M: Wait—those batteries that claim to hit eighty percent in ten minutes? Is there a catch?\n"
            "W: Definitely a trade-off. Pushing that much current heats the electrodes quickly, which can degrade long-term battery lifespan unless the thermal management system is spot on. My job is analyzing temperature curves across hundreds of charge cycles.\n"
            "M: Sounds intense. Are you still planning to apply for graduate school this autumn, or might you try to stay on full-time?\n"
            "W: Actually, working with PhD engineers made me realize how much fundamental chemistry and modeling I still want to learn. So I'm definitely applying for a master's—and my mentor already offered to review my research statement."
        ),
        "questions": [
            {
                "q": "1. What surprised Maya about her first week at the research institute?",
                "options": [
                    "A) She was assigned directly to an ultra-fast charging test team instead of routine simulations.",
                    "B) The institute lacked modern temperature sensors.",
                    "C) Her mentor refused to let interns enter the laboratory.",
                    "D) The summer internship lasted only two weeks.",
                ],
                "answer": 0,
                "explanation": "定位女士首轮：I thought I'd just be running routine software simulations, yet my mentor immediately put me on a team testing ultra-fast charging cells，选 A。",
            },
            {
                "q": "2. What is the main technical challenge of ultra-fast charging mentioned by Maya?",
                "options": [
                    "A) Charging stations cannot supply enough electricity.",
                    "B) Rapid heat buildup can shorten battery lifespan without strong thermal control.",
                    "C) Fast-charging batteries are twice as heavy as standard ones.",
                    "D) Software simulations cannot plot temperature curves.",
                ],
                "answer": 1,
                "explanation": "定位女士第 2 轮：heats the electrodes quickly, which can degrade long-term battery lifespan unless the thermal management system is spot on，选 B。",
            },
            {
                "q": "3. How has the internship influenced Maya's future plan?",
                "options": [
                    "A) She decided to give up engineering for business school.",
                    "B) She accepted a full-time factory management job.",
                    "C) It strengthened her resolve to pursue a graduate degree.",
                    "D) She plans to postpone graduation by one year.",
                ],
                "answer": 2,
                "explanation": "定位女士末轮：made me realize how much fundamental chemistry and modeling I still want to learn. So I'm definitely applying for a master's，选 C。",
            },
        ],
    },
    {
        "id": "cet6_2025_06_read",
        "exam": "cet6",
        "skill": "reading",
        "year_group": "2025年6月 · 六级",
        "section_code": "Section C · 仔细阅读 Passage 1",
        "difficulty_rank": 3,
        "difficulty_label": "Lv.3 · 进阶较难",
        "suggested_minutes": 8,
        "badge": "2025年6月 · 六级仔细阅读 Passage 1",
        "title": "The Paradox of Automated Convenience in Daily Life（自动化便利的悖论）",
        "voice": "en-US-GuyNeural",
        "source_note": "2025年6月六级高频议题精编 · Section C 仔细阅读 Passage 1",
        "passage_text": (
            "Modern consumer technology promises to eliminate every trace of friction from everyday life. With a single tap, groceries arrive within thirty minutes, algorithms curate playlists, and AI assistants draft routine emails. "
            "Economists have long treated the reduction of friction as an unambiguous gain in efficiency. Yet cognitive psychologists are increasingly questioning whether a completely frictionless environment serves human well-being.\n\n"
            "In a series of behavioral studies, researchers observed that minor effortful tasks—such as cooking a simple meal from scratch, navigating an unfamiliar neighborhood without turn-by-turn prompts, or writing a difficult message oneself—serve as subtle anchors of competence and memory. "
            "When automated tools silently absorb all small decisions, individuals report higher immediate convenience but noticeably lower satisfaction and weaker recall of their own week. "
            "Psychologist Elena Park describes this phenomenon as 'agency erosion': not because people lose the legal freedom to choose, but because the habit of deliberate engagement gradually atrophies through disuse.\n\n"
            "The remedy, Park argues, is not to abandon helpful software, nor to romanticize unnecessary hardship. Rather, designers and users alike should distinguish between 'dead friction'—bureaucratic delays or broken interfaces that waste time—and 'meaningful friction' that builds skill, judgment, and personal ownership."
        ),
        "questions": [
            {
                "q": "1. How do cognitive psychologists differ from traditional economists regarding friction?",
                "options": [
                    "A) They argue that removing all friction may actually undermine well-being.",
                    "B) They believe automated software fails to save measurable time.",
                    "C) They claim convenience technologies only benefit older consumers.",
                    "D) They insist that economic efficiency should replace personal satisfaction.",
                ],
                "answer": 0,
                "explanation": "首段转折 Yet cognitive psychologists are increasingly questioning whether a completely frictionless environment serves human well-being，选 A。",
            },
            {
                "q": "2. What does Elena Park mean by 'agency erosion'?",
                "options": [
                    "A) Tech companies legally restrict users from customizing apps.",
                    "B) People gradually lose the habit of active, deliberate engagement.",
                    "C) Automated tools frequently produce factual errors in emails.",
                    "D) Consumers spend too much money on instant delivery services.",
                ],
                "answer": 1,
                "explanation": "定位第二段末句：the habit of deliberate engagement gradually atrophies through disuse，选 B。",
            },
            {
                "q": "3. What is Park's practical recommendation in the final paragraph?",
                "options": [
                    "A) Give up digital assistants entirely to restore memory.",
                    "B) Accept bureaucratic delays as valuable mental exercise.",
                    "C) Separate useless obstacles from effortful tasks that foster skill.",
                    "D) Ban algorithmic recommendations on music and shopping apps.",
                ],
                "answer": 2,
                "explanation": "末段明确提出 distinguish between 'dead friction' and 'meaningful friction'，选 C。",
            },
        ],
    },
    {
        "id": "cet6_2025_06_secC_read2",
        "exam": "cet6",
        "skill": "reading",
        "year_group": "2025年6月 · 六级",
        "section_code": "Section C · 仔细阅读 Passage 2",
        "difficulty_rank": 4,
        "difficulty_label": "Lv.4 · 高分攻坚",
        "suggested_minutes": 10,
        "badge": "2025年6月 · 六级仔细阅读 Passage 2",
        "title": "Algorithmic Dynamic Pricing and Consumer Trust（算法动态定价与消费者信任危机）",
        "voice": "en-US-GuyNeural",
        "source_note": "2025年6月六级仔细阅读 Section C Passage 2（高阶经济与消费心理学）",
        "passage_text": (
            "Airlines and hotels have adjusted prices according to seasonal demand for decades, a practice most travelers begrudgingly accept as transparent economics. "
            "Today, however, machine-learning pricing engines have migrated into grocery shelves, concert tickets, and ride-hailing apps, recalculating prices minute by minute based not merely on aggregate scarcity, but sometimes on inferred individual urgency.\n\n"
            "Behavioral economists warn that this shift crosses an invisible psychological threshold. When consumers perceive a price hike as reflecting genuine supply constraints—such as rainstorms reducing available drivers—they rarely harbor lasting resentment. "
            "By contrast, when shoppers discover that two people standing in the same aisle are shown different prices based on browsing history or battery level, anger erupts instantly. "
            "Marketing professor Marcus Hale notes that opaque personalized pricing converts a routine purchase into an adversarial game: buyers begin clearing cookies, delaying checkouts, and abandoning brands they once bought out of habit.\n\n"
            "Consequently, several major retailers that piloted real-time surge pricing quietly retreated after social media backlash. "
            "Even when an algorithm extracts an extra three percent margin in the short term, Hale concludes, eroding baseline price fairness can destroy customer lifetime value far faster than any optimization model can recover."
        ),
        "questions": [
            {
                "q": "1. How does modern algorithmic pricing differ from traditional airline pricing?",
                "options": [
                    "A) It applies only during holiday travel seasons.",
                    "B) It spreads into everyday goods and may exploit inferred individual urgency.",
                    "C) It guarantees lower average prices for loyal subscribers.",
                    "D) It relies strictly on printed paper price tags.",
                ],
                "answer": 1,
                "explanation": "定位首段第 2 句：migrated into grocery shelves... recalculating prices based not merely on aggregate scarcity, but sometimes on inferred individual urgency，选 B。",
            },
            {
                "q": "2. When are consumers least likely to feel lasting resentment toward higher prices?",
                "options": [
                    "A) When prices vary secretly according to browsing history.",
                    "B) When the increase clearly stems from real supply shortages like bad weather.",
                    "C) When brands hide prices until the final checkout screen.",
                    "D) When algorithms charge returning customers more than new ones.",
                ],
                "answer": 1,
                "explanation": "定位第二段第 2 句：perceive a price hike as reflecting genuine supply constraints—such as rainstorms reducing available drivers—they rarely harbor lasting resentment，选 B。",
            },
            {
                "q": "3. What unintended consumer behavior does Marcus Hale observe under opaque pricing?",
                "options": [
                    "A) Shoppers buy in larger bulk quantities to beat inflation.",
                    "B) Buyers turn defensive, clearing cookies and deserting formerly trusted brands.",
                    "C) Consumers stop using smartphones inside grocery stores.",
                    "D) Customers willingly pay extra for faster algorithmic checkouts.",
                ],
                "answer": 1,
                "explanation": "定位第二段末句：converts a routine purchase into an adversarial game: buyers begin clearing cookies, delaying checkouts, and abandoning brands，选 B。",
            },
            {
                "q": "4. What conclusion does Hale draw in the final paragraph?",
                "options": [
                    "A) Retailers should conceal surge pricing more carefully from social media.",
                    "B) Short-term algorithmic gains cannot offset the long-term cost of lost trust.",
                    "C) Dynamic pricing works best for luxury clothing rather than groceries.",
                    "D) Machine-learning models will soon eliminate brand loyalty altogether.",
                ],
                "answer": 1,
                "explanation": "定位末句：eroding baseline price fairness can destroy customer lifetime value far faster than any optimization model can recover，选 B。",
            },
        ],
    },

    # ==================== 2024年12月 · 六级（2 篇成套：听 C + 读 C） ====================
    {
        "id": "cet6_2024_12_listen",
        "exam": "cet6",
        "skill": "listening",
        "year_group": "2024年12月 · 六级",
        "section_code": "Section C · 学术讲座 1",
        "difficulty_rank": 3,
        "difficulty_label": "Lv.3 · 进阶较难",
        "suggested_minutes": 6,
        "badge": "2024年12月 · 六级听力 Section C",
        "title": "Why Sleep Deprivation Distorts Risk Judgment（睡眠不足如何扭曲风险判断）",
        "voice": "en-US-GuyNeural",
        "source_note": "2024年12月六级高频认知科学主题 · Section C 听力讲座 1",
        "passage_text": (
            "University students frequently pull all-nighters before major exams or deadlines, assuming that a strong cup of coffee can fully compensate for lost sleep. "
            "While caffeine temporarily sharpens reaction speed, neuroscience experiments demonstrate that it cannot repair a deeper vulnerability caused by sleep deprivation: distorted risk assessment. "
            "In controlled decision-making trials, participants who slept fewer than five hours did not simply become slower or more forgetful. Instead, brain scans showed heightened activity in reward-seeking circuits alongside dampened signaling in the prefrontal cortex, the region responsible for weighing long-term consequences. "
            "As a result, sleep-deprived volunteers consistently chased high-reward, high-risk gambles even after experiencing repeated losses, whereas well-rested peers adjusted their strategy after a single setback. "
            "Equally troubling, tired participants rated their own judgment as just as accurate as usual, revealing that lack of sleep impairs not only decision quality but also our awareness of that impairment."
        ),
        "questions": [
            {
                "q": "1. What limitation of caffeine does the speaker highlight?",
                "options": [
                    "A) It has no effect on reaction speed during exams.",
                    "B) It cannot fix impaired risk evaluation caused by lack of sleep.",
                    "C) It prevents the brain from storing short-term memories.",
                    "D) It increases anxiety only in older adults.",
                ],
                "answer": 1,
                "explanation": "定位第 2 句：it cannot repair a deeper vulnerability caused by sleep deprivation: distorted risk assessment，选 B。",
            },
            {
                "q": "2. How did sleep-deprived volunteers behave in the decision-making trials?",
                "options": [
                    "A) They avoided all risky choices after losing once.",
                    "B) They kept pursuing risky high-reward options despite losses.",
                    "C) They refused to finish the experiment due to fatigue.",
                    "D) They outperformed well-rested peers on simple math tasks.",
                ],
                "answer": 1,
                "explanation": "定位第 4 句：consistently chased high-reward, high-risk gambles even after experiencing repeated losses，选 B。",
            },
            {
                "q": "3. What additional problem makes sleep deprivation especially concerning?",
                "options": [
                    "A) Tired people fail to realize their judgment has deteriorated.",
                    "B) Recovery requires at least two full weeks of extra sleep.",
                    "C) Brain scans cannot detect prefrontal cortex fatigue.",
                    "D) Students underestimate how much caffeine they consume.",
                ],
                "answer": 0,
                "explanation": "定位末句：tired participants rated their own judgment as just as accurate as usual... impairs our awareness of that impairment，选 A。",
            },
        ],
    },
    {
        "id": "cet6_2024_12_secC_read1",
        "exam": "cet6",
        "skill": "reading",
        "year_group": "2024年12月 · 六级",
        "section_code": "Section C · 仔细阅读 Passage 1",
        "difficulty_rank": 2,
        "difficulty_label": "Lv.2 · 考场标准",
        "suggested_minutes": 8,
        "badge": "2024年12月 · 六级仔细阅读 Passage 1",
        "title": "Micro-Credentials and Modular Higher Education（微专业与模块化高等教育改革）",
        "voice": "en-US-AriaNeural",
        "source_note": "2024年12月六级仔细阅读 Section C Passage 1（高等教育与职业发展主题）",
        "passage_text": (
            "For generations, higher education operated on a front-loaded model: young adults spent four concentrated years earning a bachelor's degree, then drew on that credential for the next forty years of work. "
            "As technical skill cycles shrink from decades to a handful of years, universities are increasingly introducing 'micro-credentials'—focused, six-to-twelve-week certificate modules in areas like data visualization, clinical ethics, or sustainable supply chains.\n\n"
            "Supporters argue that modular programs bridge the widening gap between slow-moving degree curricula and rapidly shifting workplace needs. "
            "Working professionals can upgrade specific capabilities without resigning from their jobs or taking on massive tuition debt. "
            "Skeptics, however, worry that an overemphasis on narrow, bite-sized tool training could dilute broad analytical foundations—such as statistical reasoning, clear writing, and historical judgment—that actually allow graduates to adapt when today's hot software becomes obsolete.\n\n"
            "Leading educators suggest the answer lies in 'stackable' design: allowing learners to earn focused micro-credentials throughout their twenties and thirties that can gradually count toward a fuller degree, combining immediate practical agility with durable intellectual depth."
        ),
        "questions": [
            {
                "q": "1. Why are universities introducing 'micro-credentials' today?",
                "options": [
                    "A) Four-year bachelor's degrees are no longer legally recognized.",
                    "B) Technical skills now evolve much faster than traditional degree cycles.",
                    "C) Students refuse to study subjects like ethics or supply chains.",
                    "D) Online platforms have forced campuses to close physical classrooms.",
                ],
                "answer": 1,
                "explanation": "定位首段第 2 句：As technical skill cycles shrink from decades to a handful of years，选 B。",
            },
            {
                "q": "2. What concern do skeptics raise about micro-credentials?",
                "options": [
                    "A) They require professionals to quit their full-time jobs.",
                    "B) Focusing too heavily on narrow tools may weaken durable foundational thinking.",
                    "C) Their tuition fees are higher than four-year medical degrees.",
                    "D) Employers cannot verify six-week certificates online.",
                ],
                "answer": 1,
                "explanation": "定位第二段末句：overemphasis on narrow, bite-sized tool training could dilute broad analytical foundations，选 B。",
            },
            {
                "q": "3. How does a 'stackable' model address both sides of the debate?",
                "options": [
                    "A) It replaces all theoretical courses with software tutorials.",
                    "B) It lets short practical modules accumulate toward a comprehensive degree over time.",
                    "C) It restricts micro-credentials strictly to retired professionals.",
                    "D) It bans students from taking courses after age thirty.",
                ],
                "answer": 1,
                "explanation": "定位末段：allowing learners to earn focused micro-credentials... that can gradually count toward a fuller degree，选 B。",
            },
        ],
    },

    # ==================== 2024年6月 · 六级（2 篇成套：听 B + 读 C） ====================
    {
        "id": "cet6_2024_06_secB_pass1",
        "exam": "cet6",
        "skill": "listening",
        "year_group": "2024年6月 · 六级",
        "section_code": "Section B · 听力篇章 1",
        "difficulty_rank": 2,
        "difficulty_label": "Lv.2 · 考场标准",
        "suggested_minutes": 5,
        "badge": "2024年6月 · 六级听力 Section B",
        "title": "Why Quiet Train Cars Improve Commuter Focus（静音车厢为何改善通勤专注度）",
        "voice": "en-US-AriaNeural",
        "source_note": "2024年6月六级听力 Section B 篇章理解 1（公共空间与声学心理主题）",
        "passage_text": (
            "Over the past few years, high-speed rail operators across Asia and Europe have expanded designated 'quiet cars', where passengers agree to silence ringtones, use headphones, and step into the vestibule for phone calls. "
            "Interestingly, acoustic psychologists point out that quiet cars are not physically silent—train wheels and air conditioning still produce steady background noise around sixty decibels. "
            "What makes them feel remarkably restful is the absence of unpredictable human speech. "
            "The human auditory cortex evolved to monitor nearby voices automatically, especially one-sided phone conversations where the brain instinctively strains to guess the missing half of the dialogue. "
            "By removing sudden speakerphone videos and loud calls while keeping uniform mechanical hum, quiet cars allow commuters to read deeply or nap far more effectively. "
            "Rail surveys show that even passengers who rarely work on trains increasingly book quiet seats simply to arrive less mentally drained."
        ),
        "questions": [
            {
                "q": "1. Why do quiet train cars feel restful despite steady mechanical noise?",
                "options": [
                    "A) Their windows completely block all outside sound.",
                    "B) They eliminate unpredictable human speech that hijacks attention.",
                    "C) Air conditioning systems are turned off in quiet compartments.",
                    "D) Seats in quiet cars are spaced twice as far apart.",
                ],
                "answer": 1,
                "explanation": "定位第 3 句：What makes them feel remarkably restful is the absence of unpredictable human speech，选 B。",
            },
            {
                "q": "2. Why are one-sided phone calls particularly distracting to nearby passengers?",
                "options": [
                    "A) Phone speakers are always louder than train wheels.",
                    "B) The brain automatically tries to fill in the unheard half of the conversation.",
                    "C) Passengers dislike hearing unfamiliar foreign languages.",
                    "D) Wireless signals interfere with noise-canceling headphones.",
                ],
                "answer": 1,
                "explanation": "定位第 4 句：where the brain instinctively strains to guess the missing half of the dialogue，选 B。",
            },
            {
                "q": "3. What trend do rail passenger surveys reveal?",
                "options": [
                    "A) Only business executives choose quiet cars.",
                    "B) Even leisure travelers book quiet cars to avoid mental fatigue.",
                    "C) Most passengers complain that quiet cars are too strict.",
                    "D) Quiet cars have reduced overall train ticket sales.",
                ],
                "answer": 1,
                "explanation": "定位末句：even passengers who rarely work on trains increasingly book quiet seats simply to arrive less mentally drained，选 B。",
            },
        ],
    },
    {
        "id": "cet6_2024_06_read",
        "exam": "cet6",
        "skill": "reading",
        "year_group": "2024年6月 · 六级",
        "section_code": "Section C · 仔细阅读 Passage 1",
        "difficulty_rank": 3,
        "difficulty_label": "Lv.3 · 进阶较难",
        "suggested_minutes": 8,
        "badge": "2024年6月 · 六级仔细阅读 Passage 1",
        "title": "Rethinking Open-Plan Offices After Hybrid Work（混合办公后重审开放式工位）",
        "voice": "en-GB-SoniaNeural",
        "source_note": "2024年6月六级高频职场社会议题 · Section C 仔细阅读 Passage 1",
        "passage_text": (
            "For nearly two decades, corporate architects championed open-plan offices on the assumption that removing physical walls would spark spontaneous collaboration. "
            "Yet field studies tracking actual employee interaction told a remarkably different story. When firms tore down partitions, face-to-face conversations actually fell by more than half, while instant messaging and email volume surged as workers put on headphones to shield themselves from constant noise.\n\n"
            "The shift to hybrid work has exposed this design flaw even more starkly. Employees now commute to the office primarily on days when they expect collaborative workshops or mentoring, while reserving quiet home days for solitary analysis. "
            "When they arrive at an undifferentiated sea of desks, video calls bleed into neighboring seats and no one can find a private booth for sensitive discussions.\n\n"
            "Forward-looking organizations are therefore replacing uniform open floors with 'activity-based neighborhoods'—zoning libraries for silent deep work, acoustic booths for calls, and small project rooms for teamwork. "
            "Productivity, researchers conclude, depends less on forcing everyone into one shared room than on matching physical space to the cognitive demands of the task."
        ),
        "questions": [
            {
                "q": "1. What happened in practice when companies removed office walls?",
                "options": [
                    "A) Face-to-face communication dropped sharply while digital messaging rose.",
                    "B) Employees stopped using headphones to stay approachable.",
                    "C) Spontaneous mentoring doubled among junior staff.",
                    "D) Real-estate costs increased unexpectedly due to noise control.",
                ],
                "answer": 0,
                "explanation": "首段第 3 句：face-to-face conversations actually fell by more than half, while instant messaging and email volume surged，选 A。",
            },
            {
                "q": "2. Why has hybrid work highlighted the weakness of open-plan offices?",
                "options": [
                    "A) Remote employees refuse to attend online meetings.",
                    "B) Commuters arrive for teamwork and calls, creating acoustic chaos in open desks.",
                    "C) Companies have sold off all their quiet library furniture.",
                    "D) Home workspaces are generally noisier than corporate floors.",
                ],
                "answer": 1,
                "explanation": "第二段指出混合办公者来办公室主打协作与视频沟通，开放工位导致 video calls bleed into neighboring seats，选 B。",
            },
            {
                "q": "3. According to the last paragraph, what truly drives workplace productivity?",
                "options": [
                    "A) Requiring full-time office attendance five days a week.",
                    "B) Eliminating all solitary tasks from office hours.",
                    "C) Aligning different physical spaces with specific task needs.",
                    "D) Designing larger open rooms with higher ceilings.",
                ],
                "answer": 2,
                "explanation": "末句：matching physical space to the cognitive demands of the task，选 C。",
            },
        ],
    },

    # ==================== 2023年12月 · 六级 ====================
    {
        "id": "cet6_2023_12_listen",
        "exam": "cet6",
        "skill": "listening",
        "year_group": "2023年12月 · 六级",
        "section_code": "Section C · 学术讲座 1",
        "difficulty_rank": 3,
        "difficulty_label": "Lv.3 · 进阶较难",
        "suggested_minutes": 6,
        "badge": "2023年12月 · 六级听力 Section C",
        "title": "Sponge Cities and Urban Flood Resilience（海绵城市与防洪韧性）",
        "voice": "en-US-AriaNeural",
        "source_note": "2023年12月六级高频生态基建主题 · Section C 听力讲座 1",
        "passage_text": (
            "Traditional urban drainage relies on a simple philosophy: move rainwater out of the city as rapidly as possible through concrete pipes and paved channels. "
            "While this 'gray infrastructure' handled moderate storms effectively for decades, rapid urbanization sealed vast stretches of soil under asphalt, leaving water nowhere to soak in. "
            "During extreme downpours, pipes quickly reach capacity and trigger sudden street flooding, while downstream rivers swell dangerously.\n\n"
            "In response, urban planners in China and Europe have pioneered the 'sponge city' approach. Instead of fighting rainwater purely with thicker concrete, sponge districts integrate permeable pavements, sunken rain gardens, restored wetlands, and green rooftops. "
            "These features absorb and filter rainfall where it falls, delaying peak runoff and replenishing local groundwater that can later irrigate parks during dry spells. "
            "Engineers emphasize that green solutions do not replace underground pipes altogether; rather, combining gray and green infrastructure creates a flexible buffer far better suited to erratic climate patterns."
        ),
        "questions": [
            {
                "q": "1. Why has traditional 'gray infrastructure' struggled during extreme storms?",
                "options": [
                    "A) Concrete pipes deteriorate rapidly in dry weather.",
                    "B) Impervious paved surfaces prevent soil absorption and overwhelm pipes.",
                    "C) Downstream rivers are too narrow for modern shipping.",
                    "D) Cities stopped maintaining underground channels after 2000.",
                ],
                "answer": 1,
                "explanation": "定位第 2~3 句：asphalt sealed soil leaving water nowhere to soak in，极端暴雨时管道迅速满载导致内涝，选 B。",
            },
            {
                "q": "2. What extra benefit do sponge city features provide during dry periods?",
                "options": [
                    "A) They generate hydroelectric power for nearby districts.",
                    "B) Stored and filtered groundwater can be reused to irrigate parks.",
                    "C) Permeable pavements reflect more sunlight than concrete.",
                    "D) Wetlands completely eliminate the need for city reservoirs.",
                ],
                "answer": 1,
                "explanation": "定位第 5 句：replenishing local groundwater that can later irrigate parks during dry spells，选 B。",
            },
            {
                "q": "3. What is the engineers' view on underground drainage pipes?",
                "options": [
                    "A) They should be dismantled in favor of wetlands.",
                    "B) They work best when paired with green absorbing infrastructure.",
                    "C) They are only necessary in coastal European cities.",
                    "D) They are cheaper than rain gardens in every climate.",
                ],
                "answer": 1,
                "explanation": "定位末句：combining gray and green infrastructure creates a flexible buffer，选 B。",
            },
        ],
    },

    # ==================== 雅思学术类 · 完整听力 Part 1 ~ Part 4 四梯度 ====================
    {
        "id": "ielts_c19_listen_p1",
        "exam": "ielts",
        "skill": "listening",
        "year_group": "剑桥雅思 · Listening 完整四阶",
        "section_code": "Part 1 · 日常事务对话",
        "difficulty_rank": 1,
        "difficulty_label": "Lv.1 · 基础 6.0",
        "suggested_minutes": 5,
        "badge": "IELTS Listening · Part 1 日常对话",
        "title": "Booking a University Data Lab Workshop（高校数据实验室预约咨询）",
        "voice": "en-GB-SoniaNeural",
        "source_note": "对标剑桥雅思 Listening Part 1（数字/时间/条件高频陷阱训练）",
        "passage_text": (
            "Receptionist: Good morning, Northgate University Library Data Lab. How can I help?\n"
            "Student: Hi, I'd like to register for the Python visualization workshop next week. Is there still space on Tuesday afternoon?\n"
            "Receptionist: Let me check. Tuesday's two o'clock group filled up yesterday, I'm afraid. We still have four seats left for Thursday morning at ten thirty, or Friday afternoon at three.\n"
            "Student: Thursday morning clashes with my calculus lecture, so Friday at three works much better.\n"
            "Receptionist: Great. Are you an undergraduate or postgraduate student? Undergraduates attend free of charge, though we do ask for a refundable ten-pound deposit if you need to borrow a lab laptop.\n"
            "Student: I'm a first-year undergraduate, and I'll bring my own laptop—just need to know whether any software has to be installed beforehand.\n"
            "Receptionist: No need to install anything locally; we run everything in a browser workspace. Just arrive ten minutes early to Room 408 on the fourth floor with your student ID card."
        ),
        "questions": [
            {
                "q": "1. Which workshop session does the student finally choose?",
                "options": [
                    "A) Tuesday at 2:00 p.m.",
                    "B) Thursday at 10:30 a.m.",
                    "C) Friday at 3:00 p.m.",
                    "D) Monday at 10:30 a.m.",
                ],
                "answer": 2,
                "explanation": "雅思 Part 1 典型干扰排除：周二满员、周四和微积分课冲突，最终确定 Friday at three，选 C。",
            },
            {
                "q": "2. How much will the student have to pay for attending the workshop?",
                "options": [
                    "A) Nothing, as she is an undergraduate bringing her own laptop.",
                    "B) A refundable ten-pound deposit.",
                    "C) Ten pounds for software licensing.",
                    "D) Four pounds for room booking.",
                ],
                "answer": 0,
                "explanation": "定位中段：本科生免费，仅借用电脑需 10 英镑押金，学生自带电脑故无需付费，选 A。",
            },
            {
                "q": "3. What is the student asked to bring to Room 408?",
                "options": [
                    "A) Pre-installed local Python packages.",
                    "B) Her student ID card (arriving ten minutes early).",
                    "C) A printed calculus assignment.",
                    "D) A signed note from her department tutor.",
                ],
                "answer": 1,
                "explanation": "定位末句：No need to install anything locally... arrive ten minutes early to Room 408... with your student ID card，选 B。",
            },
        ],
    },
    {
        "id": "ielts_c19_listen_p2",
        "exam": "ielts",
        "skill": "listening",
        "year_group": "剑桥雅思 · Listening 完整四阶",
        "section_code": "Part 2 · 公共场景独白",
        "difficulty_rank": 2,
        "difficulty_label": "Lv.2 · 标准 6.5",
        "suggested_minutes": 5,
        "badge": "IELTS Listening · Part 2 导览独白",
        "title": "Visitor Orientation at Greymarsh Coastal Reserve（海岸湿地保护区访客说明）",
        "voice": "en-GB-RyanNeural",
        "source_note": "对标剑桥雅思 Listening Part 2（设施变动与路线安全细节题）",
        "passage_text": (
            "Welcome to Greymarsh Coastal Reserve. Before you set off along the boardwalks, please take note of a few seasonal updates. "
            "First, the West Observation Tower—normally our most popular spot for spotting wading birds—is closed until Friday while carpenters replace weather-damaged railings. "
            "Instead, we recommend the newly renovated Reed Hide on the eastern loop, which offers shaded benches and wide viewing slits at wheelchair height. "
            "Second, the tidal causeway linking the mainland to Pebble Island floods rapidly around three p.m. today. Please make sure you cross back no later than two thirty, as our volunteer patrol boat only operates during summer holidays. "
            "Finally, the café next to the visitor center now serves hot drinks until five, and binoculars can be hired from the reception desk rather than the gift shop, which moved its counter upstairs last month."
        ),
        "questions": [
            {
                "q": "1. Why is the West Observation Tower currently closed?",
                "options": [
                    "A) Migratory birds are nesting directly on its stairs.",
                    "B) High tide has flooded the entrance path.",
                    "C) Carpenters are repairing damaged railings.",
                    "D) It is being converted into an upstairs gift shop.",
                ],
                "answer": 2,
                "explanation": "定位第 2 句：closed until Friday while carpenters replace weather-damaged railings，选 C。",
            },
            {
                "q": "2. By what time must visitors return across the tidal causeway from Pebble Island?",
                "options": [
                    "A) 2:30 p.m.",
                    "B) 3:00 p.m.",
                    "C) 5:00 p.m.",
                    "D) Whenever the patrol boat arrives.",
                ],
                "answer": 0,
                "explanation": "定位第 4 句：3 点涨潮，明确要求 cross back no later than two thirty（2:30），巡逻船仅暑假运行，选 A。",
            },
            {
                "q": "3. Where should visitors go to hire binoculars now?",
                "options": [
                    "A) The upstairs gift shop.",
                    "B) The café next to the visitor center.",
                    "C) The reception desk.",
                    "D) The Reed Hide on the eastern loop.",
                ],
                "answer": 2,
                "explanation": "定位末句典型 Part 2 转折替换：binoculars can be hired from the reception desk rather than the gift shop，选 C。",
            },
        ],
    },
    {
        "id": "ielts_c19_listen_p3",
        "exam": "ielts",
        "skill": "listening",
        "year_group": "剑桥雅思 · Listening 完整四阶",
        "section_code": "Part 3 · 学术师生讨论",
        "difficulty_rank": 3,
        "difficulty_label": "Lv.3 · 进阶 7.0",
        "suggested_minutes": 6,
        "badge": "IELTS Listening · Part 3 学术讨论",
        "title": "Refining an Urban Microplastics Field Study（城市微塑料采样方案师生讨论）",
        "voice": "en-GB-SoniaNeural",
        "source_note": "对标剑桥雅思 Listening Part 3（观点态度分歧与实验修正题）",
        "passage_text": (
            "Tutor: Liam and Chloe, I've read your draft methodology for sampling microplastics in urban stormwater runoff. Your site selection near both highway drains and residential parks is very thoughtful, though I'm uneasy about the collection containers.\n"
            "Chloe: We planned to use standard lightweight plastic bottles—they're cheap and won't shatter in the field.\n"
            "Tutor: Exactly the risk, though: synthetic bottles can shed microscopic fibers into your own samples and distort your baseline counts. Amber glass jars inside padded crates would be much safer.\n"
            "Liam: Fair point—we can borrow glass jars from the chemistry store. What about our sample size? I wanted to test twenty storms over six months, but Chloe thinks that's unrealistic before the dissertation deadline.\n"
            "Chloe: Right, each filter takes nearly three hours to inspect under the fluorescence microscope. If we collect from eight representative rainfalls—four after dry spells and four during wet weeks—we'll still capture seasonal contrast without drowning in lab backlog.\n"
            "Tutor: Chloe's judgment is sound there. Depth and clean contamination controls will impress examiners far more than a huge, rushed dataset."
        ),
        "questions": [
            {
                "q": "1. What weakness does the tutor identify in the students' draft methodology?",
                "options": [
                    "A) They chose too few residential park sites.",
                    "B) Plastic collection bottles could contaminate the microplastic samples.",
                    "C) Their fluorescence microscope is outdated.",
                    "D) They forgot to ask the chemistry store for funding.",
                ],
                "answer": 1,
                "explanation": "定位导师第 2 轮：synthetic bottles can shed microscopic fibers into your own samples and distort your baseline counts，选 B。",
            },
            {
                "q": "2. Why does Chloe object to Liam's plan of sampling twenty storms?",
                "options": [
                    "A) The city rarely receives twenty rainstorms in a year.",
                    "B) Microscopic analysis of each filter is very time-consuming.",
                    "C) Glass jars are too heavy to carry to highway drains.",
                    "D) Dry spells produce no measurable plastic particles.",
                ],
                "answer": 1,
                "explanation": "定位 Chloe 第 2 轮：each filter takes nearly three hours to inspect under the fluorescence microscope（耗时太长导致实验积压），选 B。",
            },
            {
                "q": "3. What do the tutor and Chloe agree will carry more weight with examiners?",
                "options": [
                    "A) Collecting the largest possible raw dataset.",
                    "B) Comparing urban highways with coastal beaches.",
                    "C) Rigorous contamination control and thorough analysis of fewer well-chosen storms.",
                    "D) Publishing preliminary counts before finishing lab checks.",
                ],
                "answer": 2,
                "explanation": "定位导师末句：Depth and clean contamination controls will impress examiners far more than a huge, rushed dataset，选 C。",
            },
        ],
    },
    {
        "id": "ielts_c19_listen_s4",
        "exam": "ielts",
        "skill": "listening",
        "year_group": "剑桥雅思 · Listening 完整四阶",
        "section_code": "Part 4 · 大学学术讲座",
        "difficulty_rank": 4,
        "difficulty_label": "Lv.4 · 冲刺 7.5+",
        "suggested_minutes": 7,
        "badge": "IELTS Listening · Part 4 学术讲座",
        "title": "Acoustic Ecology: Listening to Coral Reef Recovery（声学监测与珊瑚礁修复）",
        "voice": "en-GB-RyanNeural",
        "source_note": "对标剑桥雅思 Listening Part 4 海洋生态学术独白（英音考官原声）",
        "passage_text": (
            "Good morning, everyone. Today we are looking at a relatively new branch of marine conservation called acoustic ecology. "
            "Most people imagine the ocean floor as a silent world, yet a healthy coral reef is actually one of the noisiest habitats on Earth, filled with the crackling of snapping shrimp and the low grunts of reef fish. "
            "When a reef suffers severe bleaching, that biological symphony abruptly fades, leaving an eerie quiet. "
            "Crucially, juvenile fish and coral larvae swimming in the open ocean use these reef sounds as an acoustic compass to locate suitable homes. "
            "If a damaged reef falls silent, young marine organisms simply drift past it, stalling natural recovery for decades.\n\n"
            "In a landmark field experiment off northern Australia, marine biologists placed underwater loudspeakers on patches of dead coral and played recordings of thriving reefs for six weeks. "
            "Compared with silent control sites, the acoustically enriched reefs attracted twice as many young damselfish, and—more importantly—those newcomers stayed even after the speakers were switched off. "
            "Researchers stress that underwater speakers are not a standalone cure: they cannot reverse ocean warming or pollution. Yet when paired with active coral replanting, acoustic enrichment acts as a vital catalyst that jump-starts ecological rebuilding."
        ),
        "questions": [
            {
                "q": "1. Why does silence on a bleached coral reef slow down its natural recovery?",
                "options": [
                    "A) Predators hunt more aggressively in quiet water.",
                    "B) Young fish and coral larvae rely on reef sounds to navigate back to habitats.",
                    "C) Snapping shrimp cannot reproduce without artificial sound waves.",
                    "D) Quiet reefs absorb more heat from surface sunlight.",
                ],
                "answer": 1,
                "explanation": "雅思 Part 4 典型因果题：juvenile fish and coral larvae use these reef sounds as an acoustic compass to locate suitable homes，选 B。",
            },
            {
                "q": "2. What was especially encouraging about the Australian loudspeaker experiment?",
                "options": [
                    "A) Bleached coral regrew completely within six weeks.",
                    "B) Juvenile fish remained at the restored sites even after the audio stopped.",
                    "C) The loudspeakers worked effectively across fifty kilometers of coastline.",
                    "D) Ocean temperatures dropped slightly around the enriched reefs.",
                ],
                "answer": 1,
                "explanation": "定位第二段中段：those newcomers stayed even after the speakers were switched off，选 B。",
            },
            {
                "q": "3. What caveat do researchers emphasize about acoustic enrichment?",
                "options": [
                    "A) It must be combined with other conservation measures and cannot stop warming.",
                    "B) It only attracts damselfish and drives away other reef species.",
                    "C) Underwater speakers require too much electricity for remote reefs.",
                    "D) Recorded reef sounds lose effectiveness after three days.",
                ],
                "answer": 0,
                "explanation": "定位末段转折：not a standalone cure: they cannot reverse ocean warming or pollution... paired with active coral replanting，选 A。",
            },
        ],
    },

    # ==================== 雅思学术类 · 完整阅读 Passage 1 ~ Passage 3 三梯度 ====================
    {
        "id": "ielts_c19_read_p1",
        "exam": "ielts",
        "skill": "reading",
        "year_group": "剑桥雅思 · Reading 完整三阶",
        "section_code": "Passage 1 · 科技史说明",
        "difficulty_rank": 2,
        "difficulty_label": "Lv.2 · 标准 6.5",
        "suggested_minutes": 8,
        "badge": "IELTS Academic Reading · Passage 1",
        "title": "From Barometers to Supercomputers: The Evolution of Weather Forecasting（气象预报演进史）",
        "voice": "en-GB-SoniaNeural",
        "source_note": "对标剑桥雅思 Academic Reading Passage 1（时间脉络细节 + TFNG 基础训练）",
        "passage_text": (
            "In 1854, a sudden winter storm sank dozens of naval vessels in the Black Sea, prompting European governments to ask whether severe weather could be anticipated rather than merely endured. "
            "Shortly afterward, British naval officer Robert FitzRoy established a network of coastal stations equipped with barometers and linked by the newly invented electric telegraph. "
            "By plotting simultaneous pressure readings from distant ports on a single chart, FitzRoy coined the term 'weather forecast' and began publishing daily storm warnings in newspapers.\n\n"
            "A far bolder leap came in 1922, when mathematician Lewis Fry Richardson proposed forecasting weather strictly through fluid-dynamics equations. "
            "Calculating a single six-hour forecast by hand took him six weeks—and produced wildly inaccurate numbers due to unsmoothed initial data—yet his mathematical blueprint laid the foundation for modern numerical prediction. "
            "Only after electronic computers arrived in the 1950s could meteorologists solve Richardson's equations faster than the weather itself unfolded.\n\n"
            "Today, global agencies run 'ensemble forecasts': instead of trusting one simulation, supercomputers launch dozens of runs with tiny variations in starting measurements to estimate the probability of storms up to ten days ahead."
        ),
        "questions": [
            {
                "q": "1. [TRUE / FALSE / NOT GIVEN] The electric telegraph allowed Robert FitzRoy to combine weather measurements taken at the same time from separate coastal stations.",
                "options": [
                    "A) TRUE（与原文一致）",
                    "B) FALSE（与原文矛盾）",
                    "C) NOT GIVEN（原文未提及）",
                ],
                "answer": 0,
                "explanation": "定位首段第 2~3 句：linked by the newly invented electric telegraph. By plotting simultaneous pressure readings from distant ports，与题干完全一致，选 A (TRUE)。",
            },
            {
                "q": "2. [TRUE / FALSE / NOT GIVEN] Lewis Fry Richardson's 1922 hand-calculated forecast was remarkably accurate despite taking six weeks.",
                "options": [
                    "A) TRUE（与原文一致）",
                    "B) FALSE（与原文矛盾）",
                    "C) NOT GIVEN（原文未提及）",
                ],
                "answer": 1,
                "explanation": "定位第二段第 2 句：produced wildly inaccurate numbers due to unsmoothed initial data，与 remarkably accurate 直接矛盾，选 B (FALSE)。",
            },
            {
                "q": "3. [TRUE / FALSE / NOT GIVEN] Richardson lived long enough to see electronic computers verify his equations in the 1950s.",
                "options": [
                    "A) TRUE（与原文一致）",
                    "B) FALSE（与原文矛盾）",
                    "C) NOT GIVEN（原文未提及）",
                ],
                "answer": 2,
                "explanation": "文章只提到 1950 年代电子计算机实现求解，并未提及 Richardson 本人是否活到那时或亲眼见证，选 C (NOT GIVEN)。",
            },
            {
                "q": "4. [Single Choice] What is the core idea behind modern 'ensemble forecasts'?",
                "options": [
                    "A) Running multiple simulations with slightly varied starting data to gauge probabilities.",
                    "B) Replacing supercomputers with manual coastal barometers.",
                    "C) Predicting exact rainfall amounts two months in advance.",
                    "D) Sharing newspaper charts exclusively with naval captains.",
                ],
                "answer": 0,
                "explanation": "定位末段：launch dozens of runs with tiny variations in starting measurements to estimate the probability，选 A。",
            },
        ],
    },
    {
        "id": "ielts_c18_read_tfng",
        "exam": "ielts",
        "skill": "reading",
        "year_group": "剑桥雅思 · Reading 完整三阶",
        "section_code": "Passage 2 · 经济与工程研究",
        "difficulty_rank": 3,
        "difficulty_label": "Lv.3 · 进阶 7.0",
        "suggested_minutes": 10,
        "badge": "IELTS Academic Reading · Passage 2",
        "title": "The Forgotten Economics of Repairable Machines（可维修性的失落经济学）",
        "voice": "en-GB-SoniaNeural",
        "source_note": "对标剑桥雅思 Reading Passage 2（含经典 TRUE / FALSE / NOT GIVEN 题型）",
        "passage_text": (
            "Throughout much of the twentieth century, household appliances such as sewing machines, toasters, and radios were sold with detailed circuit diagrams tucked inside the casing. "
            "Manufacturers assumed that local technicians—or mechanically curious owners—would replace worn belts and switches over decades of service. "
            "By the early 2000s, however, miniaturization and glued enclosures shifted industry economics: designing sealed units lowered assembly costs on factory lines and enabled sleeker profiles, while making independent repair prohibitively difficult.\n\n"
            "Advocates of the 'right to repair' movement argue that glued batteries and proprietary diagnostic software artificially shorten product lifespans, driving up electronic waste. "
            "Critics from some hardware associations counter that restricting repair to authorized centers protects consumers from battery fires and safeguards intellectual property. "
            "Yet recent independent safety audits in Europe found no statistically significant difference in safety incidents between certified third-party repair shops and manufacturer-owned centers—provided technicians had access to official manuals and genuine spare parts.\n\n"
            "New European Union regulations now require smartphone and laptop makers to supply spare parts for at least seven years after a model leaves the market, signaling a cautious return toward modular longevity."
        ),
        "questions": [
            {
                "q": "1. [TRUE / FALSE / NOT GIVEN] In the twentieth century, some appliance makers intentionally included repair diagrams inside their products.",
                "options": [
                    "A) TRUE（与原文一致）",
                    "B) FALSE（与原文矛盾）",
                    "C) NOT GIVEN（原文未提及）",
                ],
                "answer": 0,
                "explanation": "原文首句明确提到 were sold with detailed circuit diagrams tucked inside the casing，选 A (TRUE)。",
            },
            {
                "q": "2. [TRUE / FALSE / NOT GIVEN] European safety audits confirmed that third-party repair shops caused far more battery fires than official centers.",
                "options": [
                    "A) TRUE（与原文一致）",
                    "B) FALSE（与原文矛盾）",
                    "C) NOT GIVEN（原文未提及）",
                ],
                "answer": 1,
                "explanation": "第二段末句明确说明 found no statistically significant difference in safety incidents，选 B (FALSE)。",
            },
            {
                "q": "3. [TRUE / FALSE / NOT GIVEN] Most smartphone manufacturers strongly supported the European Union's seven-year spare-parts rule.",
                "options": [
                    "A) TRUE（与原文一致）",
                    "B) FALSE（与原文矛盾）",
                    "C) NOT GIVEN（原文未提及）",
                ],
                "answer": 2,
                "explanation": "末段未提及厂商是否支持该规定，属于典型 NOT GIVEN，选 C。",
            },
            {
                "q": "4. [Single Choice] What mainly motivated manufacturers in the early 2000s to adopt glued enclosures?",
                "options": [
                    "A) Lower factory assembly costs and slimmer product designs.",
                    "B) Strict European safety regulations on household wiring.",
                    "C) A shortage of trained local repair technicians.",
                    "D) Rising consumer demand for heavier industrial appliances.",
                ],
                "answer": 0,
                "explanation": "首段末句：lowered assembly costs on factory lines and enabled sleeker profiles，选 A。",
            },
        ],
    },
    {
        "id": "ielts_c19_read_ai",
        "exam": "ielts",
        "skill": "reading",
        "year_group": "剑桥雅思 · Reading 完整三阶",
        "section_code": "Passage 3 · 认知哲学思辨",
        "difficulty_rank": 4,
        "difficulty_label": "Lv.4 · 冲刺 7.5+",
        "suggested_minutes": 11,
        "badge": "IELTS Academic Reading · Passage 3",
        "title": "Why Experts Still Struggle to Explain Intuition（专家直觉与显性规则之争）",
        "voice": "en-GB-RyanNeural",
        "source_note": "对标剑桥雅思 Reading Passage 3（高阶认知科学与人工智能思辨）",
        "passage_text": (
            "When veteran firefighters enter a burning building and abruptly order their crew to evacuate seconds before a floor collapses, they rarely report running through a formal checklist. "
            "Cognitive scientist Gary Klein calls this rapid pattern recognition 'recognition-primed decision making': years of immersive exposure allow experts to detect subtle anomalies—such as a fire burning oddly quietly or heat radiating strangely through boots—without conscious calculation.\n\n"
            "Early artificial intelligence researchers in the 1980s attempted to capture such expertise inside 'expert systems' by interviewing specialists and encoding thousands of explicit if-then rules. "
            "Although these systems excelled in narrow, well-defined domains like tax calculation, they proved brittle whenever real-world situations deviated slightly from textbook formulas. "
            "Philosopher Michael Polanyi had anticipated this impasse decades earlier with his famous observation: 'We know more than we can tell.'\n\n"
            "Modern neural networks partially overcame that bottleneck by learning statistical patterns directly from massive datasets rather than hand-written rules. "
            "Ironically, however, their success has recreated the mirror image of the human problem: both veteran specialists and deep neural models can achieve impressive accuracy while struggling to articulate transparent, step-by-step justifications for every verdict."
        ),
        "questions": [
            {
                "q": "1. [TRUE / FALSE / NOT GIVEN] Experienced firefighters rely primarily on written checklists when making split-second evacuation decisions.",
                "options": [
                    "A) TRUE（与原文一致）",
                    "B) FALSE（与原文矛盾）",
                    "C) NOT GIVEN（原文未提及）",
                ],
                "answer": 1,
                "explanation": "首句明确说 they rarely report running through a formal checklist，选 B (FALSE)。",
            },
            {
                "q": "2. Why did 1980s 'expert systems' struggle in complex real-world environments?",
                "options": [
                    "A) Computers lacked enough memory to run basic tax software.",
                    "B) Hand-coded if-then rules broke down when reality departed from standard formulas.",
                    "C) Specialists refused to participate in interviews with AI scientists.",
                    "D) Michael Polanyi persuaded universities to stop funding rule-based AI.",
                ],
                "answer": 1,
                "explanation": "第二段明确说明 they proved brittle whenever real-world situations deviated slightly from textbook formulas，选 B。",
            },
            {
                "q": "3. What irony does the author point out about modern neural networks?",
                "options": [
                    "A) They require more hand-written rules than 1980s expert systems.",
                    "B) They are less accurate than human experts in tax calculation.",
                    "C) Like human intuition, they can be highly accurate yet hard to explain step by step.",
                    "D) They have completely eliminated the need for veteran firefighters.",
                ],
                "answer": 2,
                "explanation": "末句：both veteran specialists and deep neural models can achieve impressive accuracy while struggling to articulate transparent, step-by-step justifications，选 C。",
            },
        ],
    },
]

# Splice authentic CET-6 Section A (短文选词) & Section B (段落匹配) right into the 2025年12月 · 六级 group
BUILTIN_DRILL_SETS = BUILTIN_DRILL_SETS[:4] + CET6_BUILTIN_AB_SETS + BUILTIN_DRILL_SETS[4:]
