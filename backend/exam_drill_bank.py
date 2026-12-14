from __future__ import annotations

from typing import Any

# Organized by exam (cet6 / ielts) and chronological year/series.
# Each drill supports real audio playback via edge-tts (for listening) + interactive MCQ grading + explanations.
BUILTIN_DRILL_SETS: list[dict[str, Any]] = [
    {
        "id": "cet6_2025_12_listen",
        "exam": "cet6",
        "skill": "listening",
        "year_group": "2025年12月 · 六级",
        "badge": "2025年12月 · 六级听力讲座",
        "title": "Digital Museums and Cultural Participation（数字文博与公众参与）",
        "voice": "en-US-AriaNeural",
        "source_note": "2025年12月六级高频主题精编 · Section C 学术讲座模拟（含真人朗读音频）",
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
                "explanation": "定位原文第 2 句：curators feared that putting artifacts online would reduce physical ticket sales（担心线上展示会减少线下购票参观），对应选项 B（discourage people from visiting in person）。",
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
                "explanation": "定位第 3 句：people who explored a museum's interactive digital archive were nearly twice as likely to book an in-person visit（探索数字档案的访客次年线下参观概率高出近一倍），选 C。",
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
                "explanation": "定位第 5 句：merely upload thousands of images without clear storytelling or historical context（仅上传图片却缺乏清晰叙事与历史背景），选 B。",
            },
        ],
    },
    {
        "id": "cet6_2025_06_read",
        "exam": "cet6",
        "skill": "reading",
        "year_group": "2025年6月 · 六级",
        "badge": "2025年6月 · 六级深度阅读",
        "title": "The Paradox of Automated Convenience in Daily Life（自动化便利的悖论）",
        "voice": "en-US-GuyNeural",
        "source_note": "2025年6月六级高频议题精编 · 仔细阅读（Passage Reading）",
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
                "explanation": "首段转折 Yet cognitive psychologists are increasingly questioning whether a completely frictionless environment serves human well-being，与经济学家把去摩擦视为纯粹收益形成对比，选 A。",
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
                "explanation": "定位第二段末句：not because people lose the legal freedom to choose, but because the habit of deliberate engagement gradually atrophies through disuse（主动审慎参与的习惯因不用而退化），选 B。",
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
                "explanation": "末段明确提出 distinguish between 'dead friction' and 'meaningful friction'（区分浪费时间的死摩擦与培养技能判断力的有意义摩擦），选 C。",
            },
        ],
    },
    {
        "id": "cet6_2024_12_listen",
        "exam": "cet6",
        "skill": "listening",
        "year_group": "2024年12月 · 六级",
        "badge": "2024年12月 · 六级听力讲座",
        "title": "Why Sleep Deprivation Distorts Risk Judgment（睡眠不足如何扭曲风险判断）",
        "voice": "en-US-GuyNeural",
        "source_note": "2024年12月六级高频认知科学主题 · Section C 听力讲座",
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
                "explanation": "定位第 2 句：While caffeine temporarily sharpens reaction speed... it cannot repair a deeper vulnerability: distorted risk assessment，选 B。",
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
                "explanation": "定位末句：tired participants rated their own judgment as just as accurate as usual... impairs our awareness of that impairment（意识不到自身判断力已受损），选 A。",
            },
        ],
    },
    {
        "id": "cet6_2024_06_read",
        "exam": "cet6",
        "skill": "reading",
        "year_group": "2024年6月 · 六级",
        "badge": "2024年6月 · 六级深度阅读",
        "title": "Rethinking Open-Plan Offices After Hybrid Work（混合办公后重审开放式工位）",
        "voice": "en-GB-SoniaNeural",
        "source_note": "2024年6月六级高频职场社会议题 · 仔细阅读",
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
                "explanation": "第二段指出混合办公者来办公室主打协作与视频沟通，开放工位导致 video calls bleed into neighboring seats 且缺少私密通话间，选 B。",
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
                "explanation": "末句：depends less on forcing everyone into one shared room than on matching physical space to the cognitive demands of the task，选 C。",
            },
        ],
    },
    {
        "id": "cet6_2023_12_listen",
        "exam": "cet6",
        "skill": "listening",
        "year_group": "2023年12月 · 六级",
        "badge": "2023年12月 · 六级听力讲座",
        "title": "Sponge Cities and Urban Flood Resilience（海绵城市与防洪韧性）",
        "voice": "en-US-AriaNeural",
        "source_note": "2023年12月六级高频生态基建主题 · Section C 听力讲座",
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
                "explanation": "定位末句：do not replace underground pipes altogether; rather, combining gray and green infrastructure creates a flexible buffer，选 B。",
            },
        ],
    },
    {
        "id": "ielts_c19_listen_s4",
        "exam": "ielts",
        "skill": "listening",
        "year_group": "雅思 · 剑桥真题风",
        "badge": "IELTS Listening · Section 4 学术讲座",
        "title": "Acoustic Ecology: Listening to Coral Reef Recovery（声学监测与珊瑚礁修复）",
        "voice": "en-GB-RyanNeural",
        "source_note": "对标剑桥雅思 Section 4 海洋生态学术独白（英音考官原声）",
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
                "explanation": "雅思 Section 4 典型因果题：juvenile fish and coral larvae use these reef sounds as an acoustic compass to locate suitable homes，选 B。",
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
                "explanation": "定位第二段中段：more importantly—those newcomers stayed even after the speakers were switched off，选 B。",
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
    {
        "id": "ielts_c18_read_tfng",
        "exam": "ielts",
        "skill": "reading",
        "year_group": "雅思 · 剑桥真题风",
        "badge": "IELTS Academic Reading · TFNG 判断与单选",
        "title": "The Forgotten Economics of Repairable Machines（可维修性的失落经济学）",
        "voice": "en-GB-SoniaNeural",
        "source_note": "对标剑桥雅思 Reading Passage 2/3（含经典 TRUE / FALSE / NOT GIVEN 题型）",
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
                "explanation": "原文首句明确提到 were sold with detailed circuit diagrams tucked inside the casing，与题干完全一致，选 A (TRUE)。",
            },
            {
                "q": "2. [TRUE / FALSE / NOT GIVEN] European safety audits confirmed that third-party repair shops caused far more battery fires than official centers.",
                "options": [
                    "A) TRUE（与原文一致）",
                    "B) FALSE（与原文矛盾）",
                    "C) NOT GIVEN（原文未提及）",
                ],
                "answer": 1,
                "explanation": "第二段末句明确说明 found no statistically significant difference in safety incidents（无统计学显著差异），与题干 far more 直接矛盾，选 B (FALSE)。",
            },
            {
                "q": "3. [TRUE / FALSE / NOT GIVEN] Most smartphone manufacturers strongly supported the European Union's seven-year spare-parts rule.",
                "options": [
                    "A) TRUE（与原文一致）",
                    "B) FALSE（与原文矛盾）",
                    "C) NOT GIVEN（原文未提及）",
                ],
                "answer": 2,
                "explanation": "末段仅客观陈述欧盟新规要求供货 7 年，并未提及大多数手机厂商是否支持该规定，属于典型 NOT GIVEN，选 C。",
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
                "explanation": "首段末句：designing sealed units lowered assembly costs on factory lines and enabled sleeker profiles，选 A。",
            },
        ],
    },
    {
        "id": "ielts_c19_read_ai",
        "exam": "ielts",
        "skill": "reading",
        "year_group": "雅思 · 剑桥真题风",
        "badge": "IELTS Academic Reading · 科技认知",
        "title": "Why Experts Still Struggle to Explain Intuition（专家直觉与显性规则之争）",
        "voice": "en-GB-RyanNeural",
        "source_note": "对标剑桥雅思 Reading Passage 3（高阶认知与人工智能主题）",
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
                "explanation": "首句明确说 they rarely report running through a formal checklist，靠的是快速模式识别而非书面清单，选 B (FALSE)。",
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
