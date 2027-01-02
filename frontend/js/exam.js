// NH English — Module: exam.js
/* ==================== Unified 4-Module View Router (Reading / Exam / Cards / Books) ==================== */

async function setMainView(view) {
  hideSelectionPopover();
  closeUnifiedMenu();
  if (state.books.readingOpen) {
    closeBookReader(false);
  }
  const isReading = view === "reading";
  const isExam = view === "exam";
  const isCards = view === "cards";
  const isBooks = view === "books";

  state.examStudioOpen = isExam;
  state.cardsStudioOpen = isCards;
  state.booksStudioOpen = isBooks;

  if ($("#navReadingBtn")) $("#navReadingBtn").classList.toggle("active", isReading);
  if ($("#toggleExamStudioBtn")) $("#toggleExamStudioBtn").classList.toggle("active", isExam);
  if ($("#navCardsBtn")) $("#navCardsBtn").classList.toggle("active", isCards);
  if ($("#navBooksBtn")) $("#navBooksBtn").classList.toggle("active", isBooks);

  // Automatically hide the 43-passage bookshelf sidebar outside daily listening/reading
  const ws = $("#workspace");
  if (ws) ws.classList.toggle("exam-full-mode", !isReading);
  if ($("#toggleSidebarBtn")) $("#toggleSidebarBtn").classList.toggle("hidden", !isReading);
  if (!isReading) {
    $("#sidebar").classList.remove("open");
    $("#sidebarBackdrop").classList.add("hidden");
  }

  $("#passageHero").classList.toggle("hidden", !isReading);
  $("#stepper").classList.toggle("hidden", !isReading);
  ["listen", "read", "write", "review"].forEach((s) => {
    $(`#panel-${s}`).classList.toggle("hidden", !isReading || s !== state.activeStep);
  });
  $("#examStudioView").classList.toggle("hidden", !isExam);
  if ($("#cardsStudioView")) $("#cardsStudioView").classList.toggle("hidden", !isCards);
  if ($("#booksStudioView")) $("#booksStudioView").classList.toggle("hidden", !isBooks);

  if (!isExam) {
    stopSpeakingRecording();
    clearInterval(state.speaking.prepTimerId);
    $("#examStudioView")?.classList.remove("drill-focus-active");
    if (typeof drillTimer !== "undefined" && drillTimer.isRunning()) drillTimer.pause(false);
    if (typeof writingTimer !== "undefined" && writingTimer.isRunning()) writingTimer.pause(false);
  }
  if (!isReading && !isExam) {
    stopAudio();
  }

  if (isExam) {
    if (!state.examPrompts.length) {
      const res = await api("/api/exam-studio/prompts");
      state.examPrompts = res.prompts || [];
    }
    if (!state.drill.sets.length) {
      await loadExamDrills();
    } else {
      loadDrillRecentHistory().catch(() => {});
    }
    $$("#examModeSwitch .seg-btn").forEach((x) =>
      x.classList.toggle("active", x.dataset.emode === state.examMode)
    );
    syncExamSubWorkspace();
    await loadExamHistory();
    updateApiInlineHint();
  } else if (isCards) {
    await loadCards();
  } else if (isBooks) {
    await loadBooksShelf();
  }
  syncContextualTips();
}

async function toggleExamStudio(open) {
  await setMainView(open ? "exam" : "reading");
}

function checkCloudCampusWarning() {
  const isCloud = !["127.0.0.1", "localhost"].includes(window.location.hostname);
  const urlVal = ($("#setBaseUrl")?.value || "").toLowerCase();
  if ($("#cloudCampusWarn")) {
    $("#cloudCampusWarn").classList.toggle("hidden", !(isCloud && urlVal.includes(".edu.cn")));
  }
}

const EXAM_CHIP_POOLS = {
  cet6_translation: [
    "2025年12月六级翻译", "2025年6月六级翻译", "2024年12月六级翻译", "2024年6月六级翻译",
    "2023年12月六级翻译", "2023年6月六级翻译", "2022年12月六级翻译", "2021年12月六级翻译",
    "中国数字文博与文化遗产", "新能源汽车与绿色出行", "中国高铁与区域协同", "中医药传承与现代创新",
  ],
  cet6_writing: [
    "2025年12月六级写作", "2025年6月六级写作", "2024年12月六级写作", "2024年6月六级写作",
    "2023年12月六级写作", "2023年6月六级写作", "2022年12月六级写作", "2021年12月六级写作",
    "AI时代大学生独立思考", "终身学习与职业转型", "团队协作与个人创新", "信息过载与深度阅读",
  ],
  ielts_writing: [
    "剑桥雅思19 Test 2 Task 2", "剑桥雅思19 Test 1 Task 2", "剑桥雅思18 Test 4 Task 2", "剑桥雅思18 Test 1 Task 2",
    "剑桥雅思17 Test 3 Task 2", "剑桥雅思16 Test 2 Task 2", "AI replacing entry-level jobs", "Urban green spaces & public health",
    "Public funding for space exploration", "Remote work vs office culture", "University tuition & social mobility", "Digital privacy regulation",
  ],
};

const DRILL_SECTION_OPTIONS = {
  cet6: [
    { value: "listening|Section A · 长对话", label: "🎧 听力 · Section A 长对话（双人）", skill: "listening", section: "Section A · 长对话", level: 2 },
    { value: "listening|Section B · 听力篇章", label: "🎧 听力 · Section B 听力篇章", skill: "listening", section: "Section B · 听力篇章", level: 2 },
    { value: "listening|Section C · 学术讲座", label: "🎧 听力 · Section C 学术讲座/讲话", skill: "listening", section: "Section C · 学术讲座", level: 3 },
    { value: "reading|Section A · 短文选词（15选10）", label: "📖 阅读 · Section A 短文选词（15选10）", skill: "reading", section: "Section A · 短文选词（15选10）", level: 3 },
    { value: "reading|Section B · 段落匹配（长篇阅读）", label: "📖 阅读 · Section B 段落匹配（长篇阅读）", skill: "reading", section: "Section B · 段落匹配（长篇阅读）", level: 3 },
    { value: "reading|Section C · 仔细阅读 Passage 1", label: "📖 阅读 · Section C 仔细阅读 Passage 1", skill: "reading", section: "Section C · 仔细阅读 Passage 1", level: 3 },
    { value: "reading|Section C · 仔细阅读 Passage 2", label: "📖 阅读 · Section C 仔细阅读 Passage 2", skill: "reading", section: "Section C · 仔细阅读 Passage 2", level: 4 },
  ],
  ielts: [
    { value: "listening|Part 1 · 日常事务对话", label: "🎧 Listening · Part 1 日常对话 (Lv.1)", skill: "listening", section: "Part 1 · 日常事务对话", level: 1 },
    { value: "listening|Part 2 · 公共场景独白", label: "🎧 Listening · Part 2 公共独白 (Lv.2)", skill: "listening", section: "Part 2 · 公共场景独白", level: 2 },
    { value: "listening|Part 3 · 学术师生讨论", label: "🎧 Listening · Part 3 师生讨论 (Lv.3)", skill: "listening", section: "Part 3 · 学术师生讨论", level: 3 },
    { value: "listening|Part 4 · 大学学术讲座", label: "🎧 Listening · Part 4 学术讲座 (Lv.4)", skill: "listening", section: "Part 4 · 大学学术讲座", level: 4 },
    { value: "reading|Passage 1 · 科普说明阅读", label: "📖 Reading · Passage 1 科普细节 (Lv.2)", skill: "reading", section: "Passage 1 · 科普说明阅读", level: 2 },
    { value: "reading|Passage 2 · 跨学科研究阅读", label: "📖 Reading · Passage 2 学术研究 (Lv.3)", skill: "reading", section: "Passage 2 · 跨学科研究阅读", level: 3 },
    { value: "reading|Passage 3 · 深度学术思辨", label: "📖 Reading · Passage 3 深度思辨 (Lv.4)", skill: "reading", section: "Passage 3 · 深度学术思辨", level: 4 },
  ],
};

const DRILL_CHIP_POOLS = {
  cet6: [
    { label: "2025年12月 仔细阅读 Passage 2", exam: "cet6", skill: "reading", section: "Section C · 仔细阅读 Passage 2", level: 4, topic: "2025年12月六级仔细阅读 Passage 2", matchKey: "2025年12月|passage 2" },
    { label: "2025年6月 短文选词（15选10）", exam: "cet6", skill: "reading", section: "Section A · 短文选词（15选10）", level: 3, topic: "2025年6月六级第1套短文选词", matchKey: "2025年6月|短文选词" },
    { label: "2025年6月 段落匹配（长篇阅读）", exam: "cet6", skill: "reading", section: "Section B · 段落匹配（长篇阅读）", level: 3, topic: "2025年6月六级第1套段落匹配", matchKey: "2025年6月|段落匹配" },
    { label: "2024年12月 短文选词（15选10）", exam: "cet6", skill: "reading", section: "Section A · 短文选词（15选10）", level: 3, topic: "2024年12月六级第1套短文选词", matchKey: "2024年12月|短文选词" },
    { label: "2024年12月 段落匹配（长篇阅读）", exam: "cet6", skill: "reading", section: "Section B · 段落匹配（长篇阅读）", level: 3, topic: "2024年12月六级第1套段落匹配", matchKey: "2024年12月|段落匹配" },
    { label: "2024年12月 仔细阅读 Passage 2", exam: "cet6", skill: "reading", section: "Section C · 仔细阅读 Passage 2", level: 4, topic: "2024年12月六级仔细阅读 Passage 2", matchKey: "2024年12月|passage 2" },
    { label: "2024年6月 短文选词（15选10）", exam: "cet6", skill: "reading", section: "Section A · 短文选词（15选10）", level: 3, topic: "2024年6月六级第1套短文选词", matchKey: "2024年6月|短文选词" },
    { label: "2023年12月 仔细阅读 Passage 1", exam: "cet6", skill: "reading", section: "Section C · 仔细阅读 Passage 1", level: 3, topic: "2023年12月六级仔细阅读 Passage 1", matchKey: "2023年12月|passage 1" },
    { label: "2023年6月 段落匹配（长篇阅读）", exam: "cet6", skill: "reading", section: "Section B · 段落匹配（长篇阅读）", level: 3, topic: "2023年6月六级第1套段落匹配", matchKey: "2023年6月|段落匹配" },
    { label: "2025年6月 Section C 学术讲座", exam: "cet6", skill: "listening", section: "Section C · 学术讲座", level: 3, topic: "2025年6月六级听力 Section C 讲座", matchKey: "2025年6月|section c" },
  ],
  ielts: [
    { label: "剑桥19 Test 2 Part 3 师生讨论", exam: "ielts", skill: "listening", section: "Part 3 · 学术师生讨论", level: 3, topic: "Cambridge IELTS 19 Test 2 Part 3 Research Methods Discussion", matchKey: "test 2|part 3" },
    { label: "剑桥19 Test 3 Passage 2 海底光缆", exam: "ielts", skill: "reading", section: "Passage 2 · 跨学科研究阅读", level: 3, topic: "Cambridge IELTS 19 Test 3 Passage 2 History of Submarine Cables TFNG", matchKey: "submarine" },
    { label: "剑桥18 Test 1 Part 4 音乐厅声学", exam: "ielts", skill: "listening", section: "Part 4 · 大学学术讲座", level: 4, topic: "Cambridge IELTS 18 Test 1 Part 4 Acoustic Design of Historic Concert Halls", matchKey: "concert" },
    { label: "剑桥18 Test 4 Passage 3 时间感知", exam: "ielts", skill: "reading", section: "Passage 3 · 深度学术思辨", level: 4, topic: "Cambridge IELTS 18 Test 4 Passage 3 Human Perception of Time", matchKey: "perception of time" },
    { label: "剑桥17 Test 2 Part 2 博物馆导览", exam: "ielts", skill: "listening", section: "Part 2 · 公共场景独白", level: 2, topic: "Cambridge IELTS 17 Test 2 Part 2 Maritime Museum Orientation", matchKey: "maritime" },
    { label: "剑桥17 Test 3 Passage 1 仿生空气动力", exam: "ielts", skill: "reading", section: "Passage 1 · 科普说明阅读", level: 2, topic: "Cambridge IELTS 17 Test 3 Passage 1 Biomimicry in Aerodynamics", matchKey: "biomimicry" },
    { label: "剑桥16 Test 1 Part 4 极地冰芯", exam: "ielts", skill: "listening", section: "Part 4 · 大学学术讲座", level: 4, topic: "Cambridge IELTS 16 Test 1 Part 4 Polar Ice Core Climate Records", matchKey: "ice core" },
    { label: "剑桥16 Test 4 Passage 3 睡眠与记忆", exam: "ielts", skill: "reading", section: "Passage 3 · 深度学术思辨", level: 4, topic: "Cambridge IELTS 16 Test 4 Passage 3 Sleep and Memory Consolidation", matchKey: "memory consolidation" },
  ],
};

function isDrillCandidateInBank(cand) {
  const tokens = (cand.matchKey || cand.label || "").toLowerCase().split("|").filter(Boolean);
  return state.drill.sets.some((d) => {
    if (d.exam !== cand.exam || d.skill !== cand.skill) return false;
    const hay = `${d.year_group || ""} ${d.section_code || ""} ${d.badge || ""} ${d.title || ""} ${d.source_note || ""}`.toLowerCase();
    return tokens.length > 0 && tokens.every((tk) => hay.includes(tk));
  });
}

function showDrillHub() {
  stopAudio();
  state.drill.activeId = null;
  if (typeof drillTimer !== "undefined") drillTimer.pause(false);
  $("#examStudioView")?.classList.remove("drill-focus-active");
  if ($("#drillHubView")) $("#drillHubView").classList.remove("hidden");
  if ($("#activeDrillStage")) $("#activeDrillStage").classList.add("hidden");
  renderDrillCatalog();
  renderDrillQuickChips();
}

async function switchExamMode(mode) {
  if (!mode) return;
  state.examMode = mode;
  $$("#examModeSwitch .seg-btn").forEach((x) => {
    x.classList.toggle("active", x.dataset.emode === mode);
  });
  $("#examGradingResult")?.classList.add("hidden");
  $("#examReviseBanner")?.classList.add("hidden");
  if (mode !== "exam_drill") {
    $("#examStudioView")?.classList.remove("drill-focus-active");
    if (typeof drillTimer !== "undefined") drillTimer.pause(false);
  }
  if (mode === "exam_drill" || mode === "ielts_speaking") {
    if (typeof writingTimer !== "undefined") writingTimer.pause(false);
  }
  syncExamSubWorkspace();
  await loadExamHistory();
}

function syncExamSubWorkspace() {
  const mode = state.examMode;
  const isDrill = mode === "exam_drill";
  const isSpeaking = mode === "ielts_speaking";
  $("#examDrillWorkspace").classList.toggle("hidden", !isDrill);
  $("#examWritingWorkspace").classList.toggle("hidden", isDrill || isSpeaking);
  $("#speakingStudioPanel").classList.toggle("hidden", !isSpeaking);
  $("#examHistoryList").classList.toggle("hidden", isDrill);
  if (isDrill) {
    if (!state.drill.activeId) {
      if ($("#drillHubView")) $("#drillHubView").classList.remove("hidden");
      if ($("#activeDrillStage")) $("#activeDrillStage").classList.add("hidden");
    }
    syncDrillExamUiMeta();
    renderDrillQuickChips();
    renderDrillCatalog();
  } else if (isSpeaking) {
    updateSpeakingBrowserSupport();
  } else {
    populateExamPrompts();
  }
}

function getExamSourceType(item) {
  if (!item) return "builtin";
  if (item.source_type === "web_real" || item.source_type === "ai_mock" || item.source_type === "builtin") {
    return item.source_type;
  }
  const idStr = String(item.id || "");
  if (idStr.startsWith("webreal_") || idStr.startsWith("webdrill_")) return "web_real";
  if (item.is_agent || idStr.startsWith("drill_") || idStr.startsWith("agent_")) return "ai_mock";
  return "builtin";
}

function buildSafeOriginLinkHtml(url) {
  const s = String(url || "").trim();
  if (!/^https?:\/\//i.test(s)) return "";
  return `<a class="source-origin-link" href="${esc(s)}" target="_blank" rel="noopener noreferrer">查看真题来源网页 ↗</a>`;
}

function syncDrillSourceModeUI() {
  const isWeb = (state.drill.sourceMode || "web_real") === "web_real";
  const isIelts = state.drill.examFilter === "ielts";
  $$("#drillSourceModeToggle .seg-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.smode === (isWeb ? "web_real" : "ai_mock"))
  );
  if ($("#drillAgentGenBtn") && !$("#drillAgentGenBtn").disabled) {
    $("#drillAgentGenBtn").textContent = isWeb ? "🌐 搜真题入库" : "✨ 生成 AI 模拟卷";
  }
  if ($("#drillAgentTopicInput")) {
    $("#drillAgentTopicInput").placeholder = isWeb
      ? isIelts
        ? "如：剑桥18 Test 1 Reading / Listening"
        : "如：2024年12月六级听力 / 阅读"
      : isIelts
        ? "如：城市生态规划 / 深海探索（留空自动命题）"
        : "如：人工智能伦理 / 绿色交通（留空自动命题）";
  }
}

function syncExamSourceModeUI() {
  const isWeb = (state.examSourceMode || "web_real") === "web_real";
  const mode = state.examMode;
  $$("#examSourceModeToggle .seg-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.smode === (isWeb ? "web_real" : "ai_mock"))
  );
  if ($("#examAgentGenBtn") && !$("#examAgentGenBtn").disabled) {
    $("#examAgentGenBtn").textContent = isWeb ? "🌐 搜真题入库" : "✨ 生成模拟题";
  }
  if ($("#examAgentTopicInput")) {
    if (isWeb) {
      $("#examAgentTopicInput").placeholder =
        mode === "ielts_writing"
          ? "如：剑桥18 Test 1 Task 2"
          : "如：2024年12月六级 / 2023年6月六级";
    } else {
      $("#examAgentTopicInput").placeholder =
        mode === "ielts_writing"
          ? "如：AI ethics / Urban green spaces"
          : "如：数字文博 / 终身学习（留空自动命题）";
    }
  }
}

function syncDrillExamUiMeta() {
  const isIelts = state.drill.examFilter === "ielts";
  $$("#drillExamFilter .drill-exam-bigtab").forEach((b) =>
    b.classList.toggle("active", b.dataset.dexam === state.drill.examFilter)
  );
  if ($("#drillCatalogHeading")) {
    const examTotal = state.drill.sets.filter((d) => d.exam === state.drill.examFilter).length;
    $("#drillCatalogHeading").textContent = isIelts
      ? `🎓 雅思套卷（${examTotal} 篇）`
      : `📘 六级套卷（${examTotal} 篇）`;
  }
  const secSel = $("#drillAgentSection");
  if (secSel) {
    const opts = DRILL_SECTION_OPTIONS[isIelts ? "ielts" : "cet6"];
    secSel.innerHTML = opts.map((o) => `<option value="${esc(o.value)}" data-lvl="${o.level}">${esc(o.label)}</option>`).join("");
  }
  syncDrillSourceModeUI();
}

async function loadExamDrills() {
  try {
    const res = await api("/api/exam-studio/drills");
    state.drill.sets = res.drills || [];
    syncDrillExamUiMeta();
    renderDrillCatalog();
    renderDrillQuickChips();
  } catch (err) {
    showToast("加载刷题库失败：" + err.message);
  }
}

const DRILL_MOCK_CHIP_POOLS = {
  cet6: [
    { label: "数字疲劳与认知恢复 · 短文选词", exam: "cet6", skill: "reading", section: "Section A · 短文选词（15选10）", level: 3, topic: "Digital Fatigue and Cognitive Recovery", matchKey: "digital fatigue" },
    { label: "全球城市韧性与微电网 · 段落匹配", exam: "cet6", skill: "reading", section: "Section B · 段落匹配（长篇阅读）", level: 3, topic: "Urban Resilience and Community Microgrids", matchKey: "microgrids" },
    { label: "AI 医疗诊断与伦理 · 学术讲座", exam: "cet6", skill: "listening", section: "Section C · 学术讲座", level: 3, topic: "AI Medical Diagnosis and Clinical Ethics", matchKey: "medical diagnosis" },
    { label: "算法推荐与注意力经济 · 仔细阅读", exam: "cet6", skill: "reading", section: "Section C · 仔细阅读 Passage 2", level: 4, topic: "Algorithmic Feeds and the Attention Economy", matchKey: "attention economy" },
  ],
  ielts: [
    { label: "Part 3 · 海洋微塑料采样讨论", exam: "ielts", skill: "listening", section: "Part 3 · 学术师生讨论", level: 3, topic: "Marine Microplastic Sampling Seminar Discussion", matchKey: "microplastic" },
    { label: "Part 4 · 古建筑抗震声学讲座", exam: "ielts", skill: "listening", section: "Part 4 · 大学学术讲座", level: 4, topic: "Seismic Resilience in Historic Timber Structures", matchKey: "seismic" },
    { label: "Passage 2 · 垂直农业能源效率", exam: "ielts", skill: "reading", section: "Passage 2 · 跨学科研究阅读", level: 3, topic: "Energy Economics of Vertical Farming TFNG", matchKey: "vertical farming" },
    { label: "Passage 3 · 双语认知与决策偏差", exam: "ielts", skill: "reading", section: "Passage 3 · 深度学术思辨", level: 4, topic: "Bilingual Cognition and Decision Bias", matchKey: "bilingual cognition" },
  ],
};

function renderDrillQuickChips() {
  const el = $("#drillAgentQuickChips");
  if (!el) return;
  const examKey = state.drill.examFilter === "ielts" ? "ielts" : "cet6";
  const isWeb = (state.drill.sourceMode || "web_real") === "web_real";
  const fullPool = isWeb
    ? (DRILL_CHIP_POOLS[examKey] || DRILL_CHIP_POOLS.cet6)
    : (DRILL_MOCK_CHIP_POOLS[examKey] || DRILL_MOCK_CHIP_POOLS.cet6);
  const outOfBankPool = fullPool.filter((item) => !isDrillCandidateInBank(item));

  if (!outOfBankPool.length) {
    el.innerHTML = `<div class="hint-note">${
      isWeb
        ? "预设真题年份已全部检索收录！可在下方输入更多年份/套别继续联网搜真题。"
        : "预设模拟方向已全部生成！可在下方指定 Section、难度与话题继续由 AI 定制模拟卷。"
    }</div>`;
    return;
  }

  const count = Math.min(4, outOfBankPool.length);
  const start = (state.drill.chipBatch * count) % outOfBankPool.length;
  const batch = [];
  for (let i = 0; i < count; i++) {
    batch.push(outOfBankPool[(start + i) % outOfBankPool.length]);
  }
  const icon = isWeb ? "🌐" : "✨";
  el.innerHTML = batch
    .map(
      (item, idx) =>
        `<button type="button" class="quick-action-btn drill-quick-btn" data-dqidx="${idx}">${icon} ${esc(item.label)} <span style="opacity:0.7;font-size:11px;">Lv.${item.level}</span></button>`
    )
    .join("");
  $$(".drill-quick-btn").forEach((b) => {
    b.addEventListener("click", () => {
      const item = batch[Number(b.dataset.dqidx)];
      $("#drillAgentTopicInput").value = item.topic;
      if ($("#drillAgentLevel")) $("#drillAgentLevel").value = String(item.level || 3);
      triggerDrillAgent(b, item.exam, item.skill, item.section, item.level);
    });
  });
}

async function triggerDrillAgent(
  triggerBtn = null,
  forcedExam = null,
  forcedSkill = null,
  forcedSection = null,
  forcedLevel = null
) {
  const mainBtn = $("#drillAgentGenBtn");
  const sourceMode = state.drill.sourceMode || "web_real";
  const isWeb = sourceMode === "web_real";
  const origMain = isWeb ? "🌐 搜真题入库" : "✨ 生成 AI 模拟卷";
  const exam = forcedExam || state.drill.examFilter || "cet6";
  const rawSec = ($("#drillAgentSection")?.value || "listening|Section C · 学术讲座").split("|");
  const skill = forcedSkill || rawSec[0] || "listening";
  const sectionType = forcedSection || rawSec[1] || "";
  const targetLevel = Number(forcedLevel || $("#drillAgentLevel")?.value || 3);

  mainBtn.disabled = true;
  mainBtn.textContent = isWeb ? "🌐 正在联网搜真题…" : "✨ 正在生成模拟卷…";
  if (triggerBtn && triggerBtn !== mainBtn) triggerBtn.disabled = true;
  try {
    const res = await api("/api/exam-studio/agent-drill", {
      method: "POST",
      body: JSON.stringify({
        exam,
        skill,
        section_type: sectionType,
        target_level: targetLevel,
        source_mode: sourceMode,
        topic_hint: $("#drillAgentTopicInput").value.trim(),
      }),
    });
    const created = res.drill;
    state.drill.sets = [created, ...state.drill.sets];
    state.drill.examFilter = created.exam || exam;
    state.drill.skillFilter = "all";
    state.drill.levelFilter = "all";
    $$("#drillSkillFilter .seg-btn").forEach((x) => x.classList.toggle("active", x.dataset.dskill === "all"));
    if ($("#drillLevelFilter")) $("#drillLevelFilter").value = "all";
    syncDrillExamUiMeta();
    $("#drillAgentTopicInput").value = "";
    renderDrillCatalog();
    renderDrillQuickChips();
    selectDrillSet(created.id, true);
    const createdType = getExamSourceType(created);
    showToast(
      createdType === "web_real"
        ? `🌐 已联网检索并收录真题入库（${created.section_code}）`
        : `✨ 已生成 AI 高仿模拟卷（${created.section_code} · Lv.${created.difficulty_rank}）`
    );
  } catch (err) {
    showToast(err.message, 6000);
  } finally {
    mainBtn.disabled = false;
    mainBtn.textContent = origMain;
    if (triggerBtn && triggerBtn !== mainBtn) triggerBtn.disabled = false;
  }
}

function getFilteredDrillSets() {
  return state.drill.sets.filter((d) => {
    const okExam = d.exam === state.drill.examFilter;
    const okSkill = state.drill.skillFilter === "all" || d.skill === state.drill.skillFilter;
    const okLevel = state.drill.levelFilter === "all" || String(d.difficulty_rank || 3) === String(state.drill.levelFilter);
    return okExam && okSkill && okLevel;
  });
}

function getDrillGroupSortWeight(name) {
  const s = String(name || "");
  if (s.includes("AI 高仿模拟")) return -999999;
  const mYm = s.match(/(20\d\d)\s*年\s*(\d{1,2})\s*月/);
  if (mYm) {
    const yy = Number(mYm[1]);
    const mm = Number(mYm[2]);
    const mSet = s.match(/第\s*([123])\s*套/);
    const setOrder = mSet ? 9 - Number(mSet[1]) : 9;
    return yy * 10000 + mm * 100 + setOrder;
  }
  const mCam = s.match(/剑桥(?:雅思)?\s*(\d{1,2})/);
  if (mCam) {
    const book = Number(mCam[1]);
    const mTest = s.match(/Test\s*([1-4])/i);
    const tOrder = mTest ? 9 - Number(mTest[1]) : 9;
    return 1000000 + book * 100 + tOrder;
  }
  if (s.includes("剑桥雅思")) return 500000;
  return 0;
}

function getDrillSectionOrder(d) {
  const sec = String(d.section_code || "").toLowerCase();
  const isListen = d.skill === "listening";
  if (d.exam === "cet6") {
    if (isListen) {
      if (sec.includes("section a")) return 10;
      if (sec.includes("section b")) return 11;
      return 12;
    }
    if (d.drill_type === "banked_cloze" || sec.includes("section a") || sec.includes("选词")) return 20;
    if (d.drill_type === "para_matching" || sec.includes("section b") || sec.includes("段落匹配")) return 21;
    if (sec.includes("passage 2")) return 23;
    return 22;
  }
  if (isListen) {
    if (sec.includes("part 1")) return 10;
    if (sec.includes("part 2")) return 11;
    if (sec.includes("part 3")) return 12;
    return 13;
  }
  if (sec.includes("passage 1")) return 20;
  if (sec.includes("passage 2")) return 21;
  return 22;
}

function isRealPaperGroupName(name) {
  const s = String(name || "");
  return /20\d\d\s*年\s*\d{1,2}\s*月/.test(s) || /剑桥雅思\s*\d{1,2}/.test(s);
}

function pickNextMissingSectionForPaper(groupItems, exam) {
  const existingSecs = groupItems.map((d) => `${d.skill}|${d.section_code || ""}|${d.drill_type || ""}`.toLowerCase());
  const candidates =
    exam === "ielts"
      ? [
          "reading|Passage 1 · 事实科普阅读",
          "reading|Passage 2 · 跨学科研究阅读",
          "reading|Passage 3 · 深度学术思辨",
          "listening|Part 3 · 学术师生讨论",
          "listening|Part 4 · 大学学术讲座",
        ]
      : [
          "reading|Section C · 仔细阅读 Passage 1",
          "reading|Section C · 仔细阅读 Passage 2",
          "reading|Section B · 段落匹配（长篇阅读）",
          "reading|Section A · 短文选词（15选10）",
          "listening|Section C · 学术讲座",
        ];
  const hasSec = (cand) => {
    const low = cand.toLowerCase();
    if (low.includes("选词")) return existingSecs.some((s) => s.includes("banked_cloze") || s.includes("选词"));
    if (low.includes("段落匹配")) return existingSecs.some((s) => s.includes("para_matching") || s.includes("段落匹配"));
    if (low.includes("passage 1")) return existingSecs.some((s) => s.includes("passage 1"));
    if (low.includes("passage 2")) return existingSecs.some((s) => s.includes("passage 2"));
    if (low.includes("passage 3")) return existingSecs.some((s) => s.includes("passage 3"));
    if (low.includes("part 3")) return existingSecs.some((s) => s.includes("part 3"));
    if (low.includes("part 4")) return existingSecs.some((s) => s.includes("part 4"));
    if (low.includes("section c · 学术讲座")) return existingSecs.some((s) => s.startsWith("listening|") && s.includes("section c"));
    return false;
  };
  return candidates.find((c) => !hasSec(c)) || candidates[0];
}

function getPaperReadingSlots(exam) {
  if (exam === "ielts") {
    return [
      { key: "p1", label: "P1", section: "Passage 1 · 事实科普阅读", level: 2, match: (d) => d.skill === "reading" && /passage\s*1/i.test(d.section_code || "") },
      { key: "p2", label: "P2", section: "Passage 2 · 跨学科研究阅读", level: 3, match: (d) => d.skill === "reading" && /passage\s*2/i.test(d.section_code || "") },
      { key: "p3", label: "P3", section: "Passage 3 · 深度学术思辨", level: 4, match: (d) => d.skill === "reading" && /passage\s*3/i.test(d.section_code || "") },
    ];
  }
  return [
    { key: "sec_a", label: "选词", section: "Section A · 短文选词（15选10）", level: 3, match: (d) => d.skill === "reading" && (d.drill_type === "banked_cloze" || /section\s*a|选词/i.test(d.section_code || "")) },
    { key: "sec_b", label: "匹配", section: "Section B · 段落匹配（长篇阅读）", level: 3, match: (d) => d.skill === "reading" && (d.drill_type === "para_matching" || /section\s*b|段落匹配/i.test(d.section_code || "")) },
    { key: "p1", label: "P1", section: "Section C · 仔细阅读 Passage 1", level: 3, match: (d) => d.skill === "reading" && /passage\s*1/i.test(d.section_code || "") },
    { key: "p2", label: "P2", section: "Section C · 仔细阅读 Passage 2", level: 4, match: (d) => d.skill === "reading" && /passage\s*2/i.test(d.section_code || "") },
  ];
}

function renderPaperGapStripHtml(groupName, groupItems, exam) {
  if (!isRealPaperGroupName(groupName)) return "";
  const slots = getPaperReadingSlots(exam);
  const allExamItems = state.drill.sets.filter((d) => d.exam === exam && (d.year_group || "专项套卷") === groupName);
  const pills = slots
    .map((slot) => {
      const hit = allExamItems.find((d) => slot.match(d)) || groupItems.find((d) => slot.match(d));
      if (hit) {
        const isDone = Boolean(state.drill.historyById?.[hit.id]);
        return `<button type="button" class="paper-gap-dot ${isDone ? "is-done" : "is-ready"}" data-gap-open="${esc(hit.id)}" title="${isDone ? "已完成，点击直接打开再刷" : "已收录，点击直接开刷"}"><span class="gap-sym">${isDone ? "✓" : "●"}</span>${esc(slot.label)}</button>`;
      }
      return `<button type="button" class="paper-gap-dot is-missing" data-gap-paper="${esc(groupName)}" data-gap-sec="${esc(slot.section)}" data-gap-lvl="${slot.level}" title="本卷尚未收录「${esc(slot.section)}」，点击一键联网搜真题入库"><span class="gap-sym">○</span>${esc(slot.label)}</button>`;
    })
    .join("");
  return `<div class="paper-gap-strip" aria-label="本卷阅读题型完整度">${pills}</div>`;
}

function renderDrillCatalog() {
  const el = $("#drillSetCatalog");
  if (!el) return;
  const list = getFilteredDrillSets();
  if (!list.length) {
    el.innerHTML = `<div class="hint-note">当前筛选（技能 / 难度）下暂无套题，可切换筛选条件或点击右侧「🌐 搜真题入库 / ✨ AI 高仿模拟」按指定 Section 与难度立刻获取！</div>`;
    return;
  }

  // Group drills cleanly by year/paper (e.g. 2025年12月 · 六级第1套 / 剑桥雅思18 · Test 2)
  const groups = [];
  const groupMap = new Map();
  list.forEach((d) => {
    const key = d.year_group || "专项套卷";
    if (!groupMap.has(key)) {
      const grp = { name: key, items: [] };
      groupMap.set(key, grp);
      groups.push(grp);
    }
    groupMap.get(key).items.push(d);
  });
  groups.sort((a, b) => getDrillGroupSortWeight(b.name) - getDrillGroupSortWeight(a.name));
  groups.forEach((g) => {
    g.items.sort((a, b) => getDrillSectionOrder(a) - getDrillSectionOrder(b));
  });

  const activeExam = state.drill.examFilter || "cet6";
  el.innerHTML = groups
    .map(
      (g) => {
        const canFetchMore = isRealPaperGroupName(g.name);
        const gapStripHtml = renderPaperGapStripHtml(g.name, g.items, activeExam);
        return `
      <div class="drill-group-block">
        <div class="drill-group-head">
          <span>📅 ${esc(g.name)}</span>
          <span class="drill-group-head-right">
            ${
              canFetchMore
                ? `<button type="button" class="drill-group-fetch-btn" data-paper-group="${esc(g.name)}" title="按本套真题年份卷别，一键预填搜索其他未做题型">＋ 搜本卷其他题型</button>`
                : ""
            }
            <span class="label-muted">${g.items.length} 篇</span>
          </span>
        </div>
        ${gapStripHtml}
        ${g.items
          .map((d) => {
            const rank = d.difficulty_rank || 3;
            const sec = d.section_code || (d.skill === "listening" ? "听力" : "阅读");
            const diffLbl = d.difficulty_label || `Lv.${rank}`;
            const stype = getExamSourceType(d);
            const originBadgeHtml =
              stype === "web_real"
                ? `<span class="badge badge-web-real">🌐 联网真题</span>`
                : stype === "ai_mock"
                  ? `<span class="badge badge-ai-mock">AI 高仿模拟</span>`
                  : "";
            return `
              <button type="button" class="drill-card-item ${d.id === state.drill.activeId ? "active" : ""}" data-drill-id="${esc(d.id)}">
                <div class="drill-card-meta-row">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    ${originBadgeHtml}
                    <span class="badge ${d.skill === "listening" ? "badge-accent" : "badge-warm"}">${d.skill === "listening" ? "🎧" : "📖"} ${esc(sec)}</span>
                    <span class="badge lv-badge lv-${rank}">${renderLevelBars(rank)} ${esc(diffLbl)}</span>
                  </div>
                  ${(() => {
                    const draft = typeof getDrillDraft === "function" ? getDrillDraft(d.id) : null;
                    const draftCnt = draft ? Object.keys(draft.answers || {}).length : 0;
                    const qLen = (d.questions || []).length;
                    if (draftCnt > 0) {
                      return `<span class="drill-draft-pill" title="已暂存未交卷草稿，点击继续">草稿 ${draftCnt}/${qLen}</span>`;
                    }
                    const hist = state.drill.historyById?.[d.id];
                    if (!hist) return `<span class="drill-card-cta">开刷 →</span>`;
                    const durPart = hist.durationSec > 0 ? ` · ⏱ ${formatDurationMmSs(hist.durationSec)}` : "";
                    const highCls = hist.pct >= 80 ? " is-high" : "";
                    return `<span class="drill-card-done-pill${highCls}" title="上一轮成绩与耗时（点击再刷）">${esc(hist.pctText)}${durPart}</span>`;
                  })()}
                </div>
                <div class="drill-card-title">${renderBilingualTitleHtml(d.title)}</div>
                <div class="drill-card-foot">
                  <span>${
                    d.drill_type === "banked_cloze"
                      ? `${(d.questions || []).length} 空（15选10 短文选词）`
                      : d.drill_type === "para_matching"
                        ? `${(d.questions || []).length} 题（长篇段落匹配）`
                        : `${(d.questions || []).length} 道选择题`
                  } · 约 ${d.suggested_minutes || 6} 分钟 · ${d.word_count || 0} 词${
                    state.drill.historyById?.[d.id]?.dateShort
                      ? ` <span class="drill-card-last-date">· 上次 ${esc(state.drill.historyById[d.id].dateShort)}</span>`
                      : ""
                  }</span>
                </div>
              </button>`;
          })
          .join("")}
      </div>`;
      }
    )
    .join("");

  $$(".drill-card-item").forEach((b) => {
    b.addEventListener("click", () => {
      selectDrillSet(b.dataset.drillId, true);
    });
  });

  $$(".drill-group-fetch-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const paperName = btn.dataset.paperGroup || "";
      const grp = groupMap.get(paperName);
      const exam = state.drill.examFilter || "cet6";
      state.drill.sourceMode = "web_real";
      syncDrillSourceModeUI();
      renderDrillQuickChips();
      const secSel = $("#drillAgentSection");
      const nextSec = pickNextMissingSectionForPaper(grp ? grp.items : [], exam);
      if (secSel && nextSec) {
        const hasOpt = Array.from(secSel.options).some((o) => o.value === nextSec);
        if (hasOpt) secSel.value = nextSec;
      }
      const topicEl = $("#drillAgentTopicInput");
      if (topicEl) {
        topicEl.value = paperName.replace(/\s*·\s*/g, " ");
        topicEl.focus();
        topicEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      const secLabel = secSel?.selectedOptions?.[0]?.textContent || "其他题型";
      showToast(`📌 已锁定「${paperName}」，已预选：${secLabel}，点「🌐 搜真题入库」即可获取`);
    });
  });

  $$(".paper-gap-dot[data-gap-open]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      selectDrillSet(btn.dataset.gapOpen, true);
    });
  });

  $$(".paper-gap-dot[data-gap-sec]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const paperName = btn.dataset.gapPaper || "";
      const sec = btn.dataset.gapSec || "";
      const lvl = Number(btn.dataset.gapLvl || 3);
      const exam = state.drill.examFilter || "cet6";
      state.drill.sourceMode = "web_real";
      syncDrillSourceModeUI();
      if ($("#drillAgentTopicInput")) {
        $("#drillAgentTopicInput").value = paperName.replace(/\s*·\s*/g, " ");
      }
      if ($("#drillAgentLevel")) $("#drillAgentLevel").value = String(lvl);
      triggerDrillAgent(btn, exam, "reading", sec, lvl);
    });
  });
}

function getDrillQuestionPauseSec(item) {
  if (!item) return state.cet6QuestionPauseSec || 13;
  return item.exam === "cet6" ? (state.cet6QuestionPauseSec || 13) : 5;
}

function getDrillAudioCacheKey(item) {
  if (!item) return "";
  const dVoice = item.voice || (item.exam === "cet6" ? "en-US-AvaNeural" : "en-GB-LibbyNeural");
  const dRate = Number(state.drill.rate || (item.exam === "cet6" ? 0.92 : 1.0));
  const incQ = state.drill.includeQuestions ? `q1_p${getDrillQuestionPauseSec(item)}` : "q0";
  return `${item.id}|${dVoice}|${dRate.toFixed(2)}|${incQ}`;
}

function syncDrillSpeedUI(item) {
  const rate = Number(state.drill.rate || 0.92);
  $$("#drillSpeedGroup .chip").forEach((c) => {
    c.classList.toggle("active", Math.abs(Number(c.dataset.drate) - rate) < 0.01);
  });
  const readQChk = $("#drillReadQuestionsToggle");
  const readQWrap = $("#drillReadQuestionsWrap");
  const blindChk = $("#drillBlindStemToggle");
  const isCet6 = Boolean(item && item.exam === "cet6");
  if (!isCet6) {
    // Authentic IELTS listening never reads questions aloud at the end
    state.drill.includeQuestions = false;
  }
  if (readQWrap) readQWrap.classList.toggle("hidden", !isCet6);
  if (readQChk) readQChk.checked = Boolean(state.drill.includeQuestions);
  if (blindChk) blindChk.checked = Boolean(state.drill.blindStemMode);
  const qpWrap = $("#drillQPauseWrap");
  if (qpWrap) {
    const showQp = Boolean(isCet6 && state.drill.includeQuestions);
    qpWrap.classList.toggle("hidden", !showQp);
    $$("#drillQPauseWrap [data-qpause]").forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.qpause) === state.cet6QuestionPauseSec);
    });
  }

  const dPlayer = $("#drillAudioPlayer");
  if (!dPlayer || !item) return;
  const cacheKey = getDrillAudioCacheKey(item);
  const cached = state.drill.audioCache[cacheKey];
  if (cached) {
    dPlayer.classList.remove("hidden");
    if (!dPlayer.src || !dPlayer.src.includes(cached.audio_url)) {
      dPlayer.src = cached.audio_url;
    }
  } else {
    dPlayer.classList.add("hidden");
  }
  setDrillAudioStatus("");
}

async function playDrillAudio(targetQuestionIdx = null) {
  const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
  if (!item || !item.passage_text) return;

  const dPlayer = $("#drillAudioPlayer");
  const playBtn = $("#drillPlayAudioBtn");
  const dVoice = item.voice || (item.exam === "cet6" ? "en-US-AvaNeural" : "en-GB-LibbyNeural");
  const dRate = Number(state.drill.rate || (item.exam === "cet6" ? 0.92 : 1.0));
  const includeQ = Boolean(item.exam === "cet6" && state.drill.includeQuestions);
  // If user clicks single-question listen on IELTS (or when spoken questions are off), speak just that question without mutating exam mode
  if (targetQuestionIdx !== null && !includeQ) {
    const q = (item.questions || [])[targetQuestionIdx];
    if (q?.q) speakText(q.q, null, { voice: dVoice, rate: dRate });
    return;
  }
  const cacheKey = getDrillAudioCacheKey(item);
  const qsText = (item.questions || []).map((q) => q.q).filter(Boolean);

  const seekAndPlayQuestion = (data, qi) => {
    if (!dPlayer || !data) return;
    const seg = (data.question_segments || []).find((x) => x.qi === qi);
    if (!seg) {
      const q = (item.questions || [])[qi];
      if (q?.q) speakText(q.q, null, { voice: dVoice, rate: dRate });
      return;
    }
    stopAudio();
    dPlayer.classList.remove("hidden");
    if (!dPlayer.src || !dPlayer.src.includes(data.audio_url)) {
      dPlayer.src = data.audio_url;
    }
    state.activeSegmentStopAt = seg.end;
    const go = () => {
      try { dPlayer.currentTime = Math.max(0, seg.start - 0.02); } catch (_) {}
      dPlayer.play().catch(() => {});
    };
    if (dPlayer.readyState >= 1) go();
    else {
      dPlayer.addEventListener("loadedmetadata", go, { once: true });
      dPlayer.load();
    }
    setDrillAudioStatus(`播放第 ${qi + 1} 题题干（${dRate}x）`);
  };

  const existing = state.drill.audioCache[cacheKey];
  if (existing && dPlayer) {
    if (targetQuestionIdx !== null) {
      seekAndPlayQuestion(existing, targetQuestionIdx);
      return;
    }
    stopAudio();
    dPlayer.classList.remove("hidden");
    if (!dPlayer.src || !dPlayer.src.includes(existing.audio_url)) {
      dPlayer.src = existing.audio_url;
    }
    dPlayer.currentTime = 0;
    dPlayer.play().catch(() => {});
    setDrillAudioStatus(`播放中（${formatAudioClock(existing.duration_sec)} · ${dRate}x）`);
    return;
  }

  stopAudio();
  const reqId = state.ttsReqId;
  if (playBtn) {
    playBtn.disabled = true;
    playBtn.textContent = "⏳ 合成中…";
  }
  setDrillAudioStatus(includeQ ? "合成听力原声 + 题干中…" : "合成听力原声中…");

  const controller = new AbortController();
  state.ttsAbortController = controller;
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 50000);

  try {
    const resp = await fetch("/api/tts/drill", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        passage_text: item.passage_text,
        questions: includeQ ? qsText : [],
        voice: dVoice,
        rate: dRate,
        include_questions: includeQ,
        exam: item.exam || "cet6",
        question_pause_ms: includeQ ? getDrillQuestionPauseSec(item) * 1000 : null,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (reqId !== state.ttsReqId) return;
    if (!resp.ok) {
      let msg = `HTTP ${resp.status}`;
      try {
        const j = await resp.json();
        if (j.detail) msg = j.detail;
      } catch (_) {}
      throw new Error(msg);
    }
    const data = await resp.json();
    if (reqId !== state.ttsReqId) return;
    state.drill.audioCache[cacheKey] = data;
    if (targetQuestionIdx !== null) {
      seekAndPlayQuestion(data, targetQuestionIdx);
      return;
    }
    if (dPlayer) {
      dPlayer.classList.remove("hidden");
      dPlayer.src = data.audio_url;
      dPlayer.onended = () => setDrillAudioStatus("");
      await dPlayer.play();
    }
    setDrillAudioStatus(`播放中（${formatAudioClock(data.duration_sec)} · ${dRate}x）`);
  } catch (err) {
    clearTimeout(timeoutId);
    if (reqId !== state.ttsReqId) return;
    if (err && err.name === "AbortError" && !timedOut) {
      setDrillAudioStatus("");
      return;
    }
    setDrillAudioStatus(`云端音频暂不可达（${err.message}），已切本机朗读`);
    speakWithBrowserFallback(item.passage_text, null, true, dRate, dVoice);
  } finally {
    if (state.ttsAbortController === controller) {
      state.ttsAbortController = null;
    }
    if (playBtn) {
      playBtn.disabled = false;
      playBtn.textContent = "▶ 播放听力原声";
    }
  }
}

function findImportedPassageForDrill(drillId) {
  if (!drillId) return null;
  if (state.importedDrillPassageMap[drillId]) return state.importedDrillPassageMap[drillId];
  const safeDid = String(drillId).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  const hit = (state.passages || []).find(
    (p) => p.id && (p.id.includes(`listen_drill_${safeDid}_`) || p.id.includes(`read_drill_${safeDid}_`))
  );
  if (hit) {
    state.importedDrillPassageMap[drillId] = hit.id;
    return hit.id;
  }
  return null;
}

function syncDrillAddToLibraryBtn(item) {
  const btn = $("#drillAddToLibraryBtn");
  if (!btn || !item) return;
  const importedId = findImportedPassageForDrill(item.id);
  if (importedId) {
    btn.classList.remove("btn-warm", "btn-subtle", "drill-lib-secondary");
    btn.classList.add("btn-saved");
    btn.textContent = "✓ 已在精听库 · 去精听 →";
    btn.disabled = false;
  } else if (state.drill.submitted) {
    btn.classList.remove("btn-saved", "btn-subtle", "drill-lib-secondary");
    btn.classList.add("btn-warm");
    btn.textContent = "＋ 一键添加到精听库";
    btn.disabled = false;
  } else {
    btn.classList.remove("btn-saved", "btn-warm");
    btn.classList.add("btn-subtle", "drill-lib-secondary");
    btn.textContent = "＋ 加入精听库";
    btn.disabled = false;
  }
}

async function importActiveDrillToLibrary() {
  const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
  const btn = $("#drillAddToLibraryBtn");
  if (!item || !btn) return;

  const existingId = findImportedPassageForDrill(item.id);
  if (existingId) {
    await selectPassage(existingId);
    // Backfill questions automatically if this passage was imported earlier before questions were preserved
    if ((!state.currentPassage?.questions || !state.currentPassage.questions.length) && (item.questions || []).length) {
      try {
        const fixRes = await api("/api/exam-studio/drills/import-to-library", {
          method: "POST",
          body: JSON.stringify({
            drill_id: item.id,
            exam: item.exam || "cet6",
            skill: item.skill || "listening",
            drill_type: item.drill_type || "mcq",
            section_code: item.section_code || "",
            difficulty_rank: item.difficulty_rank || 2,
            title: item.title || "考场精听篇",
            passage_text: item.passage_text || "",
            source_note: item.source_note || "",
            word_bank: item.word_bank || [],
            para_letters: item.para_letters || [],
            questions: item.questions || [],
          }),
        });
        if (fixRes.passage) {
          state.currentPassage = fixRes.passage;
          renderCurrentPassage();
          scheduleSilentCloudSync();
        }
      } catch (_) {}
    }
    switchStep("listen");
    return;
  }

  btn.disabled = true;
  btn.textContent = "⏳ 正在生成整句释义并导入题目…";
  try {
    const res = await api("/api/exam-studio/drills/import-to-library", {
      method: "POST",
      body: JSON.stringify({
        drill_id: item.id,
        exam: item.exam || "cet6",
        skill: item.skill || "listening",
        drill_type: item.drill_type || "mcq",
        section_code: item.section_code || "",
        difficulty_rank: item.difficulty_rank || 2,
        title: item.title || "考场精听篇",
        passage_text: item.passage_text || "",
        source_note: item.source_note || "",
        word_bank: item.word_bank || [],
        para_letters: item.para_letters || [],
        questions: item.questions || [],
      }),
    });
    const saved = res.passage;
    if (saved && saved.id) {
      state.importedDrillPassageMap[item.id] = saved.id;
      if (res.stats) updateTopStats(res.stats);
      await loadPassages();
      syncDrillAddToLibraryBtn(item);
      scheduleSilentCloudSync();
      const qCnt = (saved.questions || []).length;
      const qTag = qCnt ? `含 ${qCnt} 道配套考题` : "含完整原文";
      showToast(
        res.already_exists
          ? `该套题已在你的精听库中（${qTag}），再点一次按钮即可直接前往精听！`
          : res.ai_enriched
            ? `✓ 已添加到精听库（${qTag}、整句中文释义与连读拆解），再点即可直达精听！`
            : `✓ 已添加到精听库（${qTag}，已自动补全基础译文与连读，再点即可前往精听）`,
        4800
      );
    }
  } catch (err) {
    showToast("导入精听库失败：" + err.message, 4500);
    syncDrillAddToLibraryBtn(item);
  }
}

function selectDrillSet(drillId, scrollIntoView = false, opts = {}) {
  stopAudio();
  const item = state.drill.sets.find((d) => d.id === drillId);
  if (!item) return;
  const ignoreDraft = Boolean(opts && opts.ignoreDraft);
  const savedDraft = !ignoreDraft && typeof getDrillDraft === "function" ? getDrillDraft(item.id) : null;
  const restoredAnswers =
    savedDraft && savedDraft.answers && Object.keys(savedDraft.answers).length > 0
      ? { ...savedDraft.answers }
      : {};
  const restoredSec = savedDraft && Number(savedDraft.elapsedSec) > 0 ? Number(savedDraft.elapsedSec) : 0;

  state.drill.activeId = item.id;
  state.drill.answers = restoredAnswers;
  state.drill.submitted = false;
  state.drill.showScript = item.skill !== "listening";
  state.drill.rate = item.recommended_rate || (item.exam === "cet6" ? 0.92 : 1.0);
  // CET-6 authentic exam: questions read aloud at end + stems hidden until clicked/submitted;
  // IELTS authentic exam: stems printed on paper so visible by default.
  state.drill.includeQuestions = item.exam === "cet6";
  state.drill.blindStemMode = item.exam === "cet6";
  state.drill.revealedStems = new Set();
  state.drill.activeClozeIdx = 0;
  if ($("#drillHubView")) $("#drillHubView").classList.add("hidden");
  $("#examStudioView")?.classList.add("drill-focus-active");
  if (typeof drillTimer !== "undefined") {
    drillTimer.reset({
      mode: "up",
      targetSec: getDrillSuggestedSeconds(item),
      autoStart: true,
    });
    if (restoredSec > 0) {
      drillTimer.accumulatedMs = restoredSec * 1000;
      drillTimer.render();
    }
  }
  renderActiveDrill();
  completeStarterTask("exam");
  if (Object.keys(restoredAnswers).length > 0) {
    showToast(`📌 已恢复上次未交卷草稿（已选 ${Object.keys(restoredAnswers).length} 题）`, 2400);
  }
  if (scrollIntoView && $("#activeDrillStage")) {
    $("#activeDrillStage").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function renderActiveDrill() {
  const stage = $("#activeDrillStage");
  const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
  if (!item) {
    stage.classList.add("hidden");
    $("#examStudioView")?.classList.remove("drill-focus-active");
    return;
  }
  stage.classList.remove("hidden");
  $("#examStudioView")?.classList.add("drill-focus-active");
  const stype = getExamSourceType(item);
  const srcTag = $("#drillActiveSourceTag");
  if (srcTag) {
    if (stype === "web_real") {
      srcTag.textContent = "🌐 联网真题";
      srcTag.classList.remove("hidden");
    } else if (stype === "ai_mock") {
      srcTag.textContent = "AI 模拟";
      srcTag.classList.remove("hidden");
    } else {
      srcTag.textContent = "";
      srcTag.classList.add("hidden");
    }
  }
  $("#drillActiveBadge").textContent = `${item.year_group} · ${item.section_code || item.badge}`;
  if ($("#drillActiveMetaText")) {
    $("#drillActiveMetaText").textContent = `${(item.questions || []).length} 题 · ${item.word_count || 0} 词`;
  }
  $("#drillActiveTitle").innerHTML = renderBilingualTitleHtml(item.title);
  const noteEl = $("#drillActiveNote");
  if (noteEl) {
    const linkHtml = stype === "web_real" ? buildSafeOriginLinkHtml(item.source_url) : "";
    noteEl.innerHTML = linkHtml;
    noteEl.classList.toggle("hidden", !linkHtml);
  }

  const isListening = item.skill === "listening";
  const dtype = item.drill_type || "mcq";
  $("#drillAudioBox").classList.toggle("hidden", !isListening);
  $("#drillToggleScriptBtn").textContent = state.drill.showScript ? "🙈 隐藏原文" : "👁 查看原文";
  if (isListening) syncDrillSpeedUI(item);
  syncDrillAddToLibraryBtn(item);

  const pBox = $("#drillPassageBox");
  const showPassage = !(isListening && !state.drill.showScript);
  pBox.classList.toggle("hidden", !showPassage);
  const showHlHint = showPassage && Boolean(state.drill.submitted);
  if ($("#drillPaneTools")) {
    $("#drillPaneTools").classList.toggle("hidden", !showHlHint);
  }
  const submitDrillBtn = $("#drillSubmitBtn");
  if (submitDrillBtn) {
    submitDrillBtn.disabled = Boolean(state.drill.submitted);
    submitDrillBtn.textContent = state.drill.submitted ? "✓ 已核验答案" : "✅ 核验答案";
  }

  const hlBar = $("#drillHighlightBar");
  if (hlBar) {
    hlBar.classList.toggle("hidden", !showHlHint);
    hlBar.classList.toggle("post-submit", Boolean(state.drill.submitted));
    if (showHlHint) {
      hlBar.innerHTML = `<span>✓ 已交卷 · 原文与解析可划词入卡</span>`;
    } else {
      hlBar.replaceChildren();
    }
  }

  const qs = item.questions || [];
  const drillAiCtx = `drill:${item.id}`;
  const drillAiEntry = getAiExplainEntry(drillAiCtx);
  const drillAiDoneCount = Object.keys(drillAiEntry.byIndex || {}).length;
  const drillAiAllDone = qs.length > 0 && drillAiDoneCount >= qs.length;
  const aiAllBtn = $("#drillAiExplainAllBtn");
  if (aiAllBtn) {
    aiAllBtn.classList.toggle("hidden", !state.drill.submitted);
    aiAllBtn.disabled = Boolean(drillAiEntry.loadingAll);
    aiAllBtn.textContent = drillAiEntry.loadingAll
      ? "⏳ AI 正在逐题精析…"
      : drillAiAllDone
        ? "↻ 重新 AI 逐题解析"
        : "✦ AI 一键逐题解析";
  }
  const drillSummaryHtml = state.drill.submitted ? renderAiSummaryCardHtml(drillAiEntry) : "";
  let correctCnt = 0;
  if (state.drill.submitted) {
    qs.forEach((q, qi) => {
      if (state.drill.answers[qi] === q.answer) correctCnt += 1;
    });
    const pct = qs.length ? Math.round((correctCnt / qs.length) * 100) : 0;
    $("#drillScorePill").classList.remove("hidden");
    $("#drillScorePill").innerHTML = `<span class="band-score" style="padding:6px 14px;font-size:16px;">${correctCnt} / ${qs.length}（${pct}%）</span>`;
  } else {
    $("#drillScorePill").classList.add("hidden");
  }

  // Left Pane Passage Rendering (3 authentic formats)
  const extractClozeNum = (q, fallbackIdx) => {
    const s = String(q?.q || "");
    const m =
      s.match(/第\s*(\d+)\s*空/) ||
      s.match(/_{2,}\s*\((\d+)\)\s*_{2,}/) ||
      s.match(/^\s*(?:Q(?:uestion)?\s*)?(\d+)\b/i);
    return m ? m[1] : String(fallbackIdx + 1);
  };
  if (dtype === "banked_cloze") {
    const wordBank = item.word_bank || (qs[0]?.options || []);
    const activeIdx = Math.max(0, Math.min(qs.length - 1, Number(state.drill.activeClozeIdx || 0)));
    let passageHtml = esc(item.passage_text || "").replace(/\n\n+/g, "<br/><br/>").replace(/\n/g, "<br/>");
    passageHtml = passageHtml.replace(/_{2,}\((\d+)\)_{2,}/g, (_, numStr) => {
      const qIdx = qs.findIndex((q, i) => extractClozeNum(q, i) === numStr);
      const picked = qIdx >= 0 ? state.drill.answers[qIdx] : undefined;
      const pickedRaw = picked !== undefined && wordBank[picked] ? wordBank[picked] : "";
      const pickedWord = pickedRaw ? splitWordBankEntry(pickedRaw).word : "";
      const ansIdx = qIdx >= 0 ? qs[qIdx].answer : -1;
      const ansRaw = ansIdx >= 0 && wordBank[ansIdx] ? wordBank[ansIdx] : "";
      const ansWord = ansRaw ? splitWordBankEntry(ansRaw).word : "";

      let cls = "cloze-inline-blank";
      if (!state.drill.submitted && qIdx === activeIdx) cls += " active-blank";
      if (picked !== undefined || state.drill.submitted) cls += " filled";
      if (state.drill.submitted && qIdx >= 0) {
        const isRight = picked === ansIdx;
        cls += isRight ? " correct" : " wrong";
        if (isRight) {
          return `<span class="${cls}" data-blank-focus="${qIdx}"><span class="blank-num">[${esc(numStr)}]</span> <span class="blank-ans">${esc(ansWord || pickedWord)}</span></span>`;
        }
        return `<span class="${cls}" data-blank-focus="${qIdx}"><span class="blank-num">[${esc(numStr)}] ${pickedWord ? `<del>${esc(pickedWord)}</del> → ` : ""}</span><span class="blank-ans">${esc(ansWord || "___")}</span></span>`;
      }
      return `<span class="${cls}" data-blank-focus="${qIdx}" title="点击定位右侧第 ${esc(numStr)} 空"><span class="blank-num">[${esc(numStr)}]</span> ${pickedWord ? `<span class="blank-ans">${esc(pickedWord)}</span>` : "___"}</span>`;
    });
    // Keep Left Pane purely for clean passage text (word bank moved to Right Pane top)
    pBox.innerHTML = `<div class="cloze-passage-body" data-mark-scope="cloze_body">${passageHtml}</div>`;
  } else if (dtype === "para_matching") {
    const blocks = (item.passage_text || "")
      .split(/\n\n+/)
      .map((b) => b.trim())
      .filter(Boolean);
    pBox.innerHTML = blocks
      .map((blk, bIdx) => {
        const m = blk.match(/^\[([A-P])\]\s*([\s\S]*)$/);
        if (m) {
          return `<div class="para-match-block" id="drill-para-${m[1]}"><span class="para-match-letter">[${m[1]}]</span><span class="para-match-text" data-mark-scope="pm_${m[1]}">${esc(m[2])}</span></div>`;
        }
        return `<div class="para-match-block"><span class="para-match-text" data-mark-scope="pm_i_${bIdx}">${esc(blk)}</span></div>`;
      })
      .join("");
  } else {
    pBox.innerHTML = `<div class="drill-passage-body">${renderSelectableParagraphs(item.passage_text || "", "drill-para", "p_")}</div>`;
  }

  // Right Pane Questions Rendering (3 authentic formats)
  if (dtype === "banked_cloze") {
    const wordBank = item.word_bank || (qs[0]?.options || []);
    const usedSet = new Set(Object.values(state.drill.answers).filter((v) => v !== undefined && v !== null));
    const activeIdx = Math.max(0, Math.min(qs.length - 1, Number(state.drill.activeClozeIdx || 0)));
    const getBlankNum = (q, qi) => extractClozeNum(q, qi);
    const activeNum = qs[activeIdx] ? getBlankNum(qs[activeIdx], activeIdx) : "";

    const bankHtml = `
      <div class="word-bank-box">
        <div class="word-bank-head">
          <span class="word-bank-title">🗂 候选词库（15 选 10）</span>
          ${!state.drill.submitted && activeNum ? `<span class="word-bank-active-hint">点词填入第 <strong>${esc(activeNum)}</strong> 空</span>` : ""}
        </div>
        <div class="word-bank-grid">
          ${wordBank
            .map((w, wi) => {
              const { letter, word } = splitWordBankEntry(w);
              return `<button type="button" class="word-bank-chip ${usedSet.has(wi) ? "used" : ""}" data-wb-pick="${wi}" ${state.drill.submitted ? "disabled" : ""}>${letter ? `<span class="wb-letter">${esc(letter)}</span> ` : ""}<span class="wb-word">${esc(word)}</span></button>`;
            })
            .join("")}
        </div>
      </div>`;

    const slotsHtml = `
      <div class="cloze-answer-grid">
        ${qs
          .map((q, qi) => {
            const num = getBlankNum(q, qi);
            const picked = state.drill.answers[qi];
            const opts = q.options && q.options.length ? q.options : wordBank;
            let rowCls = "cloze-slot-row";
            let selCls = "drill-cloze-select";
            if (!state.drill.submitted && qi === activeIdx) rowCls += " active-slot";
            if (state.drill.submitted) {
              const isOk = picked === q.answer;
              rowCls += isOk ? " correct" : " wrong";
              selCls += isOk ? " correct" : " wrong";
            }
            return `
              <div class="${rowCls}" data-slot-qi="${qi}">
                <button type="button" class="cloze-slot-num" data-slot-focus="${qi}" title="选中第 ${esc(num)} 空">${esc(num)}</button>
                <select class="${selCls}" data-cloze-qi="${qi}" aria-label="第 ${esc(num)} 空选项" ${state.drill.submitted ? "disabled" : ""}>
                  <option value="">— 选择 —</option>
                  ${opts
                    .map((opt, oi) => `<option value="${oi}" ${picked === oi ? "selected" : ""}>${esc(opt)}</option>`)
                    .join("")}
                </select>
              </div>`;
          })
          .join("")}
      </div>`;

    const explainHtml = state.drill.submitted
      ? `<div class="cloze-explain-list">
          ${qs
            .map((q, qi) => {
              const num = getBlankNum(q, qi);
              const picked = state.drill.answers[qi];
              const opts = q.options && q.options.length ? q.options : wordBank;
              const isOk = picked === q.answer;
              const aiItem = drillAiEntry.byIndex?.[qi];
              const aiLoading = drillAiEntry.loadingAll || drillAiEntry.loadingSet?.has(qi);
              return `
                <div class="cloze-explain-item">
                  <div class="drill-explain-head">
                    <strong>[${esc(num)}] ${isOk ? "✓ " + esc(opts[q.answer] || "") : "✗ 正确：" + esc(opts[q.answer] || "")}</strong>
                    <button type="button" class="ai-q-explain-btn" data-drill-ai-q="${qi}" ${aiLoading ? "disabled" : ""}>${
                      aiLoading ? "⏳ 精析中…" : aiItem ? "↻ 重析本题" : "✦ 精析本题"
                    }</button>
                  </div>
                  ${q.explanation ? `<div>${esc(q.explanation)}</div>` : ""}
                  ${renderAiQuestionAnalysisHtml(aiItem, !isOk)}
                </div>`;
            })
            .join("")}
        </div>`
      : "";

    $("#drillQuestionsList").innerHTML = drillSummaryHtml + bankHtml + slotsHtml + explainHtml;

    const advanceToNextEmpty = (fromIdx) => {
      for (let k = fromIdx + 1; k < qs.length; k++) {
        if (state.drill.answers[k] === undefined) {
          state.drill.activeClozeIdx = k;
          return;
        }
      }
      for (let k = 0; k < fromIdx; k++) {
        if (state.drill.answers[k] === undefined) {
          state.drill.activeClozeIdx = k;
          return;
        }
      }
    };

    $$("[data-blank-focus]").forEach((el) => {
      el.addEventListener("click", () => {
        if (state.drill.submitted) return;
        const qi = Number(el.dataset.blankFocus);
        if (!Number.isNaN(qi) && qi >= 0) {
          state.drill.activeClozeIdx = qi;
          renderActiveDrill();
        }
      });
    });
    $$("[data-slot-focus]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.drill.submitted) return;
        state.drill.activeClozeIdx = Number(btn.dataset.slotFocus);
        renderActiveDrill();
      });
    });
    $$("[data-wb-pick]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.drill.submitted) return;
        const wi = Number(btn.dataset.wbPick);
        const targetQi = Math.max(0, Math.min(qs.length - 1, Number(state.drill.activeClozeIdx || 0)));
        state.drill.answers[targetQi] = wi;
        if (typeof saveDrillDraft === "function") saveDrillDraft(item.id, state.drill.answers);
        advanceToNextEmpty(targetQi);
        renderActiveDrill();
      });
    });
    $$("[data-cloze-qi]").forEach((sel) => {
      sel.addEventListener("focus", () => {
        state.drill.activeClozeIdx = Number(sel.dataset.clozeQi);
      });
      sel.addEventListener("change", () => {
        if (state.drill.submitted) return;
        const qi = Number(sel.dataset.clozeQi);
        if (sel.value === "") delete state.drill.answers[qi];
        else {
          state.drill.answers[qi] = Number(sel.value);
          advanceToNextEmpty(qi);
        }
        if (typeof saveDrillDraft === "function") saveDrillDraft(item.id, state.drill.answers);
        renderActiveDrill();
      });
    });
  } else if (dtype === "para_matching") {
    const letters = item.para_letters || (qs[0]?.options || []).map((o) => String(o).trim()[0]);
    $("#drillQuestionsList").innerHTML =
      drillSummaryHtml +
      qs
      .map((q, qi) => {
        const picked = state.drill.answers[qi];
        const ansLetter = letters[q.answer] || String((q.options || [])[q.answer] || "");
        const btnsHtml = letters
          .map((ltr, oi) => {
            let cls = "para-match-btn";
            if (state.drill.submitted) {
              if (oi === q.answer) cls += " correct";
              else if (picked === oi && oi !== q.answer) cls += " wrong";
            } else if (picked === oi) {
              cls += " selected";
            }
            return `<button type="button" class="${cls}" data-pm-qi="${qi}" data-pm-oi="${oi}">${esc(ltr)}</button>`;
          })
          .join("");
        const aiItem = drillAiEntry.byIndex?.[qi];
        const aiLoading = drillAiEntry.loadingAll || drillAiEntry.loadingSet?.has(qi);
        const expHtml = state.drill.submitted
          ? `<div class="drill-explain-box">
               <div class="drill-explain-head">
                 <div>
                   <strong>${picked === q.answer ? `✓ 匹配正确：[${esc(ansLetter)}] 段` : `✗ 正确段落：[${esc(ansLetter)}] 段`}</strong>
                   <button type="button" class="btn btn-xs btn-subtle jump-para-btn" data-jump-para="${esc(ansLetter)}" style="margin-left:8px;">定位 [${esc(ansLetter)}] 段</button>
                 </div>
                 <button type="button" class="ai-q-explain-btn" data-drill-ai-q="${qi}" ${aiLoading ? "disabled" : ""}>${
                   aiLoading ? "⏳ 精析中…" : aiItem ? "↻ 重析本题" : "✦ 精析本题"
                 }</button>
               </div>
               ${q.explanation ? `<div>${esc(q.explanation)}</div>` : ""}
               ${renderAiQuestionAnalysisHtml(aiItem, picked !== q.answer)}
             </div>`
          : "";
        return `
          <div class="drill-q-card">
            <div class="drill-q-stem" data-mark-scope="q_${qi}">${esc(q.q)}</div>
            <div class="para-match-grid">${btnsHtml}</div>
            ${expHtml}
          </div>`;
      })
      .join("");

    $$("[data-pm-qi]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.drill.submitted) return;
        state.drill.answers[Number(btn.dataset.pmQi)] = Number(btn.dataset.pmOi);
        if (typeof saveDrillDraft === "function") saveDrillDraft(item.id, state.drill.answers);
        renderActiveDrill();
      });
    });
    $$(".jump-para-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = $(`#drill-para-${btn.dataset.jumpPara}`);
        if (target) {
          $$(".para-match-block.highlight-jump").forEach((x) => x.classList.remove("highlight-jump"));
          target.classList.add("highlight-jump");
          target.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    });
  } else {
    $("#drillQuestionsList").innerHTML =
      drillSummaryHtml +
      qs
      .map((q, qi) => {
        const picked = state.drill.answers[qi];
        const hideStem = isListening && state.drill.blindStemMode && !state.drill.submitted && !state.drill.revealedStems.has(qi);
        const canRehide = isListening && state.drill.blindStemMode && !state.drill.submitted && state.drill.revealedStems.has(qi);
        const optsHtml = (q.options || [])
          .map((opt, oi) => {
            let cls = "";
            if (state.drill.submitted) {
              if (oi === q.answer) cls = "correct";
              else if (picked === oi && oi !== q.answer) cls = "wrong";
            } else if (picked === oi) {
              cls = "selected";
            }
            if (state.drill.submitted) {
              return `<div class="drill-opt-btn drill-opt-submitted ${cls}"><span class="drill-opt-text">${esc(opt)}</span></div>`;
            }
            return `<button type="button" class="drill-opt-btn ${cls}" data-qi="${qi}" data-oi="${oi}">${esc(opt)}</button>`;
          })
          .join("");
        const aiItem = drillAiEntry.byIndex?.[qi];
        const aiLoading = drillAiEntry.loadingAll || drillAiEntry.loadingSet?.has(qi);
        const expHtml = state.drill.submitted
          ? `<div class="drill-explain-box">
               <div class="drill-explain-head">
                 <strong>${picked === q.answer ? "✓ 回答正确" : "✗ 正确答案：" + esc((q.options || [])[q.answer] || "")}</strong>
                 <button type="button" class="ai-q-explain-btn" data-drill-ai-q="${qi}" ${aiLoading ? "disabled" : ""}>${
                   aiLoading ? "⏳ 精析中…" : aiItem ? "↻ 重析本题" : "✦ 精析本题"
                 }</button>
               </div>
               ${q.explanation ? `<div>${esc(q.explanation)}</div>` : ""}
               ${renderAiQuestionAnalysisHtml(aiItem, picked !== q.answer)}
             </div>`
          : "";
        const listenStemBtn = isListening
          ? `<button type="button" class="btn btn-xs btn-subtle drill-q-speak-btn" data-dqs="${qi}" title="单独听本题题干朗读">🔊 听本题题干</button>`
          : "";
        const stemBlock = hideStem
          ? `<div class="blind-stem-mask" data-drill-stem-toggle="${qi}">
               <span>🎧 第 ${qi + 1} 题 · 点击显隐题干</span>
             </div>`
          : `<div class="${canRehide ? "revealed-stem-box" : ""}" ${canRehide ? `data-drill-stem-toggle="${qi}" title="点击收起题干"` : ""}>
               <div class="drill-q-stem" data-mark-scope="q_${qi}">${esc(q.q)}</div>
               ${canRehide ? `<div class="rehide-hint">↺ 点击收起题干</div>` : ""}
             </div>`;
        return `
          <div class="drill-q-card">
            ${isListening ? `<div class="listen-q-card-top"><span class="badge badge-accent">Question ${qi + 1}</span>${listenStemBtn}</div>` : ""}
            ${stemBlock}
            <div class="drill-opt-stack">${optsHtml}</div>
            ${expHtml}
          </div>`;
      })
      .join("");

    $$("[data-drill-stem-toggle]").forEach((el) => {
      el.addEventListener("click", () => {
        const qi = Number(el.dataset.drillStemToggle);
        if (state.drill.revealedStems.has(qi)) state.drill.revealedStems.delete(qi);
        else state.drill.revealedStems.add(qi);
        renderActiveDrill();
      });
    });
    $$(".drill-q-speak-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        playDrillAudio(Number(btn.dataset.dqs));
      });
    });
    $$("button.drill-opt-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.drill.submitted) return;
        state.drill.answers[Number(btn.dataset.qi)] = Number(btn.dataset.oi);
        if (typeof saveDrillDraft === "function") saveDrillDraft(item.id, state.drill.answers);
        renderActiveDrill();
      });
    });
  }
  if (typeof applyDrillAnnotationsToDom === "function") {
    applyDrillAnnotationsToDom(item.id);
  }
  if (typeof renderDrillCircledTray === "function") {
    renderDrillCircledTray(item);
  }
  if (state.drill.submitted) {
    $$("[data-drill-ai-q]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        triggerActiveDrillAiExplain([Number(btn.dataset.drillAiQ)]);
      });
    });
    renderHighlightTray("drill", `drill:${item.id}`);
  } else {
    const drillTray = $("#drillHighlightTray");
    if (drillTray) {
      drillTray.classList.add("hidden");
      drillTray.replaceChildren();
    }
  }
}

async function triggerExamAgentPrompt(forcedTopic = null, triggerBtn = null) {
  const btn = $("#examAgentGenBtn");
  const sourceMode = state.examSourceMode || "web_real";
  const isWeb = sourceMode === "web_real";
  const origBtnText = isWeb ? "🌐 搜真题入库" : "✨ 生成模拟题";
  const topic = forcedTopic !== null ? forcedTopic : $("#examAgentTopicInput").value.trim();
  if (forcedTopic !== null) {
    $("#examAgentTopicInput").value = forcedTopic;
  }
  btn.disabled = true;
  btn.textContent = isWeb ? "🌐 联网搜题中…" : "✨ 生成中…";
  if (triggerBtn && triggerBtn !== btn) triggerBtn.disabled = true;
  try {
    const res = await api("/api/exam-studio/agent-prompt", {
      method: "POST",
      body: JSON.stringify({
        mode: state.examMode,
        topic_hint: topic,
        length_style: $("#examAgentLengthSelect").value || "standard",
        source_mode: sourceMode,
      }),
    });
    const created = res.prompt;
    state.examPrompts = [created, ...state.examPrompts];
    $("#examAgentTopicInput").value = "";
    populateExamPrompts(created.id);
    $("#examAnswerInput").value = "";
    $("#examWordCounter").textContent = "0 词";
    $("#examGradingResult").classList.add("hidden");
    completeStarterTask("exam");
    const createdType = getExamSourceType(created);
    showToast(
      createdType === "web_real"
        ? `🌐 已联网收录真题入库：${created.title}`
        : `✨ 已生成 AI 定制模拟题：${created.title}`
    );
  } catch (err) {
    showToast(err.message, 6000);
  } finally {
    btn.disabled = false;
    btn.textContent = origBtnText;
    if (triggerBtn && triggerBtn !== btn) triggerBtn.disabled = false;
  }
}

function updateSpeakingBrowserSupport() {
  const el = $("#speakingBrowserSupport");
  if (!el) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const hasMic = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== "undefined");
  if (SR || hasMic) {
    el.textContent = "";
    el.classList.add("hidden");
  } else {
    el.textContent = "⚠ 当前环境仅支持打字对话";
    el.style.color = "var(--warm)";
    el.classList.remove("hidden");
  }
}

function populateExamPrompts(selectId = null) {
  const mode = state.examMode;
  if (mode === "ielts_speaking" || mode === "exam_drill") return;
  const list = state.examPrompts.filter((p) => p.mode === mode);
  const sel = $("#examPromptSelect");
  sel.innerHTML =
    list.map((p) => `<option value="${esc(p.id)}">${esc(p.badge)} — ${esc(p.title)}</option>`).join("") +
    `<option value="__custom__">＋ 自定义粘贴真题 / 自拟题目</option>`;
  if (selectId && list.some((p) => p.id === selectId)) {
    sel.value = selectId;
  }

  const lenSel = $("#examAgentLengthSelect");
  if (mode === "cet6_translation") {
    $("#examPromptInputLabel").textContent = "六级翻译中文原文";
    $("#examAnswerLabel").textContent = "你的英文译文";
    lenSel.innerHTML = `
      <option value="standard">标准 (~180字)</option>
      <option value="extended">加长 (~240字)</option>
    `;
  } else if (mode === "cet6_writing") {
    $("#examPromptInputLabel").textContent = "六级写作题目";
    $("#examAnswerLabel").textContent = "你的六级作文（建议 150+ 词）";
    lenSel.innerHTML = `<option value="standard">标准 (150+词)</option>`;
  } else {
    $("#examPromptInputLabel").textContent = "雅思写作题目";
    $("#examAnswerLabel").textContent = "你的雅思作文（Task 2 建议 250+ 词）";
    lenSel.innerHTML = `
      <option value="standard">Task 2 议论文</option>
      <option value="task1">Task 1 图表</option>
    `;
  }
  syncExamSourceModeUI();
  renderExamQuickChips();
  applySelectedExamPrompt();
  if (typeof refreshWritingTimerPresets === "function") {
    refreshWritingTimerPresets(true);
  }
}

function renderExamQuickChips() {
  const chipsEl = $("#examAgentQuickChips");
  if (!chipsEl) return;
  const isWeb = (state.examSourceMode || "web_real") === "web_real";
  const allPool = EXAM_CHIP_POOLS[state.examMode] || EXAM_CHIP_POOLS.ielts_writing;
  const isYearChip = (q) => /20\d{2}年|剑桥雅思/.test(q);
  const modePool = allPool.filter((q) => (isWeb ? isYearChip(q) : !isYearChip(q)));
  const rawPool = modePool.length ? modePool : allPool;
  const existingHay = state.examPrompts
    .filter((p) => p.mode === state.examMode)
    .map((p) => `${p.badge || ""} ${p.title || ""} ${p.prompt || ""} ${p.source_zh || ""}`.toLowerCase())
    .join(" || ");

  // Filter out prompts whose year/signature is already in the existing bank
  const filteredPool = rawPool.filter((q) => {
    const low = q.toLowerCase();
    const ym = q.match(/20\d{2}年\d{1,2}月/);
    if (ym && existingHay.includes(ym[0])) return false;
    const cam = low.match(/剑桥雅思\d+\s*test\s*\d+/);
    if (cam && existingHay.includes(cam[0])) return false;
    const shortKey = low.replace(/六级翻译|六级写作|task\s*[12]/g, "").trim();
    if (shortKey.length >= 4 && existingHay.includes(shortKey)) return false;
    return true;
  });

  const pool = filteredPool.length ? filteredPool : rawPool;
  const count = Math.min(4, pool.length);
  const start = (state.examChipBatch * count) % pool.length;
  const batch = [];
  for (let i = 0; i < count; i++) {
    batch.push(pool[(start + i) % pool.length]);
  }
  chipsEl.innerHTML = batch
    .map(
      (q) =>
        `<button type="button" class="quick-action-btn exam-quick-chip" data-q="${esc(q)}">✦ ${esc(q)}</button>`
    )
    .join("");
  $$(".exam-quick-chip").forEach((c) => {
    c.addEventListener("click", () => {
      triggerExamAgentPrompt(c.dataset.q, c);
    });
  });
}

function applySelectedExamPrompt() {
  const val = $("#examPromptSelect").value;
  if (val === "__custom__") {
    if ($("#examPromptWebRealBadge")) $("#examPromptWebRealBadge").classList.add("hidden");
    if ($("#examPromptMockBadge")) $("#examPromptMockBadge").classList.add("hidden");
    if (typeof renderExamPromptChart === "function") renderExamPromptChart(null);
    $("#examPromptInput").value = "";
    const tipEl = $("#examPromptTip");
    if (tipEl) {
      tipEl.textContent = "";
      tipEl.classList.add("hidden");
    }
    $("#examPromptInput").focus();
    return;
  }
  const item = state.examPrompts.find((p) => p.id === val);
  if (!item) return;
  const stype = getExamSourceType(item);
  if ($("#examPromptWebRealBadge")) {
    $("#examPromptWebRealBadge").classList.toggle("hidden", stype !== "web_real");
  }
  if ($("#examPromptMockBadge")) {
    $("#examPromptMockBadge").classList.toggle("hidden", stype !== "ai_mock");
  }
  if (typeof renderExamPromptChart === "function") {
    renderExamPromptChart(item.chart_spec || null);
  }
  $("#examPromptInput").value = item.mode === "cet6_translation" ? item.source_zh : item.prompt;
  const tipEl = $("#examPromptTip");
  if (tipEl) {
    const baseTip = item.tip ? `${item.tip}` : "";
    const linkHtml = stype === "web_real" ? buildSafeOriginLinkHtml(item.source_url) : "";
    tipEl.innerHTML = `${esc(baseTip)}${linkHtml}`;
    tipEl.classList.toggle("hidden", !baseTip && !linkHtml);
  }
  if (typeof refreshWritingTimerPresets === "function") {
    refreshWritingTimerPresets(true);
  }
}

function renderExamGradingResult(feedback) {
  state.examLastFeedback = feedback;
  const el = $("#examGradingResult");
  el.classList.remove("hidden");

  const subscoresHtml = (feedback.subscores || [])
    .map(
      (s) => `
      <div class="subscore-card">
        <div class="subscore-top">
          <span>${esc(s.name)}</span>
          <span class="subscore-val">${esc(s.score)}</span>
        </div>
        <div class="hint-note">${esc(s.comment)}</div>
      </div>`
    )
    .join("");

  const fixesHtml = (feedback.sentence_fixes || [])
    .map(
      (f) => `
      <div class="fix-item">
        <div><span class="fix-orig">${esc(f.original)}</span> → <span class="fix-new">${esc(f.improved)}</span></div>
        <div class="hint-note" style="margin-top:3px;">${esc(f.reason)}</div>
      </div>`
    )
    .join("");

  const models = feedback.model_versions || {};
  const activeModelText = models[state.examActiveModelTab] || models.polished || models.band_high || "";
  const tab1Label = state.examMode === "ielts_writing" ? "考场高分升格 (7.5)" : "考场高分版 (13分+)";
  const tab2Label = state.examMode === "ielts_writing" ? "母语考官范文 (8.0+)" : "母语地道精译/范文";

  const recCardsHtml = (feedback.recommended_cards || [])
    .map(
      (c, i) => `
      <div class="lib-card-row" style="margin-top:8px;">
        <div>
          <strong style="font-family:var(--serif);">${esc(c.front)}</strong>
          <div class="hint-note">${esc(c.back)}</div>
        </div>
        <button class="btn btn-xs btn-warm exam-rec-save-btn" data-eridx="${i}">＋ 入卡</button>
      </div>`
    )
    .join("");

  el.innerHTML = `
    <div class="card-surface">
      <div class="band-banner">
        <div class="band-score">${esc(feedback.score_badge || "已评分")}</div>
        <div>
          <div style="font-weight:600;margin-bottom:4px;">考官直白总评</div>
          <div style="font-size:14px;color:var(--ink-secondary);">${esc(feedback.overall_comment || "")}</div>
        </div>
      </div>

      ${subscoresHtml ? `<div class="subscore-grid">${subscoresHtml}</div>` : ""}

      ${fixesHtml ? `<div style="margin-top:16px;"><strong>逐句纠偏与去中式升级</strong>${fixesHtml}</div>` : ""}

      <div style="margin-top:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>高分范文 / 译文对照</strong>
            <span class="hl-inline-badge">✦ 范文与纠偏均支持划词查词入卡</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <div class="segmented" id="examModelTabSwitch">
              <button class="seg-btn ${state.examActiveModelTab === "polished" ? "active" : ""}" data-mt="polished">${tab1Label}</button>
              <button class="seg-btn ${state.examActiveModelTab === "band_high" ? "active" : ""}" data-mt="band_high">${tab2Label}</button>
            </div>
            <button class="btn btn-xs btn-subtle" id="playExamModelBtn">🔊 朗读</button>
          </div>
        </div>
        <div class="rewrite-box selectable-model-box">${renderSelectableParagraphs(activeModelText, "model-para")}</div>
        <div class="session-highlight-tray hidden" data-hl-tray="exam_write"></div>
      </div>

      ${recCardsHtml ? `<div style="margin-top:16px;"><strong>推荐收入 SM-2 记忆卡的高分表达</strong>${recCardsHtml}</div>` : ""}
      <div class="completion-inline-bar">
        <span class="label-muted">已消化范文与纠偏？点击将本次写译成果归档至学习足迹，支持日后复盘或重做。</span>
        <button type="button" class="btn btn-xs btn-warm" id="saveExamWritingDoneBtn">✓ 已完成并保存</button>
      </div>
    </div>`;

  $$("#examModelTabSwitch .seg-btn").forEach((b) =>
    b.addEventListener("click", () => {
      state.examActiveModelTab = b.dataset.mt;
      renderExamGradingResult(feedback);
    })
  );
  $("#playExamModelBtn").addEventListener("click", () => {
    if (activeModelText) speakText(activeModelText);
  });
  $$(".exam-rec-save-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const c = feedback.recommended_cards[Number(b.dataset.eridx)];
      await quickAddCard({
        front: c.front,
        back: c.back,
        context_sentence: c.context_sentence || "",
        tag: state.examMode === "ielts_writing" ? "IELTS Writing" : state.examMode === "cet6_translation" ? "CET-6 Trans" : "CET-6 Writing",
      });
    })
  );
  if ($("#saveExamWritingDoneBtn")) {
    $("#saveExamWritingDoneBtn").addEventListener("click", () => {
      const sel = $("#examPromptSelect");
      const chosen = state.examPrompts.find((p) => p.id === sel?.value);
      const modeLabel =
        state.examMode === "ielts_writing"
          ? "雅思写作"
          : state.examMode === "cet6_translation"
            ? "六级翻译"
            : "六级写作";
      saveCompletionRecord({
        module: "exam_writing",
        item_id: chosen?.id || `${state.examMode}_custom`,
        title: chosen?.title || `${modeLabel} · 自定义题`,
        subtitle: chosen?.badge || modeLabel,
        score_badge: feedback.score_badge || "已完成",
        mastery: "done",
        note: (feedback.overall_comment || "").slice(0, 90),
        snapshot: {
          exam_mode: state.examMode,
          prompt_id: chosen?.id || "__custom__",
          prompt_text: $("#examPromptInput")?.value || "",
          user_text: $("#examAnswerInput")?.value || "",
          ...(state.lastExamWriteDurationSec > 0 ? { duration_sec: state.lastExamWriteDurationSec } : {}),
        },
      }, $("#saveExamWritingDoneBtn"));
    });
  }
  renderHighlightTray("exam_write", getExamWriteContextKey());
}

async function loadDrillRecentHistory() {
  const box = $("#drillRecentHistoryBox");
  try {
    const res = await api("/api/completions?module=exam_drill&limit=80");
    const allRecs = res.records || [];
    const byId = {};
    for (const r of allRecs) {
      const did = r.snapshot?.drill_id || r.item_id;
      if (!did || byId[did]) continue; // allRecs is DESC, so first seen is latest
      const badge = String(r.score_badge || "").trim();
      const pctMatch = badge.match(/(\d{1,3})\s*%/);
      const pct = pctMatch ? Number(pctMatch[1]) : -1;
      const pctText = pctMatch ? `${pct}%` : badge || "已刷";
      byId[did] = {
        pct,
        pctText,
        scoreBadge: badge,
        durationSec: Math.max(0, Math.round(Number(r.snapshot?.duration_sec || 0))),
        dateShort: String(r.completed_at || "").slice(5, 10),
      };
    }
    state.drill.historyById = byId;
    state.drill.lastCompletions = allRecs;
    renderDrillCatalog();
    if (typeof renderDrillMistakeBook === "function") {
      renderDrillMistakeBook(allRecs);
    }

    if (!box) return;
    const recs = allRecs.slice(0, 16);
    if (!recs.length) {
      box.classList.add("hidden");
      box.replaceChildren();
      return;
    }
    box.classList.remove("hidden");
    box.innerHTML = `
      <div class="part-archive-head">
        <div>
          <strong>📚 听读刷题历史记录（已同步至「📜 足迹」）</strong>
          <span class="label-muted" style="margin-left:6px;">最近 ${recs.length} 次</span>
        </div>
        <button type="button" class="btn btn-xs btn-subtle" id="drillOpenAllFootprintBtn">📜 查看全部足迹 →</button>
      </div>
      <div class="part-archive-list">
        ${recs
          .map((r, idx) => {
            const timeStr = (r.completed_at || "").replace("T", " ").slice(0, 16);
            const durBadge = renderDurationBadgeHtml(r.snapshot?.duration_sec);
            return `
              <div class="part-archive-row">
                <div class="part-archive-info">
                  <div class="part-archive-meta">
                    <span class="badge badge-warm">${esc(r.score_badge || "已完成")}</span>
                    ${durBadge}
                    <strong class="part-archive-title">${esc(r.title)}</strong>
                  </div>
                  <div class="part-archive-sub">${esc(r.subtitle || "")}${r.subtitle ? " · " : ""}${esc(timeStr)}</div>
                </div>
                <div class="part-archive-actions">
                  <button type="button" class="btn btn-xs btn-primary drill-hist-redo-btn" data-dhidx="${idx}">↺ 再刷一遍</button>
                </div>
              </div>`;
          })
          .join("")}
      </div>`;
    $("#drillOpenAllFootprintBtn")?.addEventListener("click", () => openCompletionHistoryModal("exam_drill"));
    $$(".drill-hist-redo-btn").forEach((b) =>
      b.addEventListener("click", () => {
        const rec = recs[Number(b.dataset.dhidx)];
        if (rec) revisitCompletionRecord(rec, true);
      })
    );
  } catch (_) {}
}

function renderExamHistoryArchive(recs) {
  const el = $("#examHistoryList");
  if (!el) return;
  const modeLabelMap = {
    ielts_writing: "雅思写作",
    cet6_writing: "六级写作",
    cet6_translation: "六级翻译",
    ielts_speaking: "雅思口语",
  };
  const modeLabel = modeLabelMap[state.examMode] || "本板块";
  if (!recs.length) {
    el.innerHTML = `
      <div class="part-archive-card card-surface">
        <div class="part-archive-head">
          <strong>📚 ${esc(modeLabel)} · 本板块历史作答档案（0 篇）</strong>
          <button type="button" class="btn btn-xs btn-subtle" id="examOpenFootprintBtn">📜 全部足迹</button>
        </div>
        <div class="hint-note">提交批改后，你的每篇作答与考官评分都会自动存放在这里并同步至「📜 足迹」，随时可找回、载入修改再提交。</div>
      </div>`;
    $("#examOpenFootprintBtn")?.addEventListener("click", () => openCompletionHistoryModal("exam_output"));
    return;
  }

  const q = (state.examHistoryQuery || "").trim().toLowerCase();
  const filtered = q
    ? recs.filter((r) =>
        `${r.prompt_title || ""} ${r.user_text || ""} ${r.feedback?.overall_comment || ""}`
          .toLowerCase()
          .includes(q)
      )
    : recs;

  el.innerHTML = `
    <div class="part-archive-card card-surface">
      <div class="part-archive-head">
        <div>
          <strong>📚 ${esc(modeLabel)} · 本板块历史作答档案（${recs.length} 篇）</strong>
          <span class="label-muted" style="margin-left:6px;">已自动同步至「📜 足迹」，支持随时载入修改再提交</span>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${recs.length >= 2 ? `<input id="examHistorySearchInput" class="input-field" style="width:170px;padding:4px 9px;font-size:12.5px;" placeholder="搜索题目或内容…" value="${esc(state.examHistoryQuery || "")}" />` : ""}
          <button type="button" class="btn btn-xs btn-subtle" id="examOpenFootprintBtn">📜 全部足迹</button>
        </div>
      </div>
      <div class="part-archive-list">
        ${
          filtered.length
            ? filtered
                .map((r) => {
                  const origIdx = recs.indexOf(r);
                  const words = (r.user_text || "").trim() ? (r.user_text || "").trim().split(/\s+/).length : 0;
                  const snippet = (r.user_text || "").replace(/\s+/g, " ").trim().slice(0, 110);
                  const timeStr = (r.created_at || "").replace("T", " ").slice(0, 16);
                  const isSpk = r.mode === "ielts_speaking";
                  const durBadge = renderDurationBadgeHtml(r.duration_sec);
                  return `
                    <div class="part-archive-row">
                      <div class="part-archive-info">
                        <div class="part-archive-meta">
                          <span class="badge badge-accent">${esc(r.feedback?.score_badge || "-")}</span>
                          ${durBadge}
                          <strong class="part-archive-title">${esc(r.prompt_title)}</strong>
                          ${!isSpk && words ? `<span class="label-muted">${words} 词</span>` : ""}
                          <span class="label-muted">${esc(timeStr)}</span>
                        </div>
                        ${snippet ? `<div class="part-archive-snippet">${esc(snippet)}${(r.user_text || "").length > 110 ? "…" : ""}</div>` : ""}
                        ${r.feedback?.overall_comment ? `<div class="part-archive-sub">${esc(r.feedback.overall_comment.slice(0, 95))}</div>` : ""}
                      </div>
                      <div class="part-archive-actions">
                        ${
                          isSpk
                            ? `<button type="button" class="btn btn-xs btn-primary exam-view-hist-btn" data-hidx="${origIdx}">👁 看成绩单</button>
                               <button type="button" class="btn btn-xs btn-subtle exam-redo-hist-btn" data-hidx="${origIdx}">↺ 重练话题</button>`
                            : `<button type="button" class="btn btn-xs btn-primary exam-revise-hist-btn" data-hidx="${origIdx}">✏ 载入修改再交</button>
                               <button type="button" class="btn btn-xs btn-subtle exam-view-hist-btn" data-hidx="${origIdx}">👁 看原批改</button>
                               <button type="button" class="btn btn-xs btn-subtle exam-redo-hist-btn" data-hidx="${origIdx}">↺ 清空重写</button>`
                        }
                        <button type="button" class="icon-btn exam-del-hist-btn" data-rid="${r.id}" title="删除此条记录">✕</button>
                      </div>
                    </div>`;
                })
                .join("")
            : `<div class="hint-note" style="padding:10px 0;">未搜到匹配「${esc(state.examHistoryQuery)}」的历史作答。</div>`
        }
      </div>
    </div>`;

  $("#examOpenFootprintBtn")?.addEventListener("click", () => openCompletionHistoryModal("exam_output"));
  $("#examHistorySearchInput")?.addEventListener("input", (e) => {
    state.examHistoryQuery = e.target.value;
    renderExamHistoryArchive(state.examHistoryCache);
    const inp = $("#examHistorySearchInput");
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  });

  const loadRecordIntoEditor = (r, { clearAnswer = false, focusEditor = false, scrollToGrading = false } = {}) => {
    if (r.mode === "ielts_speaking") {
      if (clearAnswer) {
        if ($("#speakingTopicInput")) $("#speakingTopicInput").value = (r.prompt_title || "").replace(/^\[[^\]]+\]\s*/, "");
        $("#speakingStudioPanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
        showToast("已填入该历史口语话题，点「开启模拟考场」即可重新演练！");
      } else {
        renderSpeakingReport(r.feedback, r.prompt_title);
        $("#speakingReportBox").scrollIntoView({ behavior: "smooth", block: "start" });
      }
      return;
    }
    $("#examPromptInput").value = r.mode === "cet6_translation" ? r.source_zh || r.prompt_text : r.prompt_text;
    $("#examAnswerInput").value = clearAnswer ? "" : r.user_text || "";
    $("#examAnswerInput").dispatchEvent(new Event("input"));
    const banner = $("#examReviseBanner");
    if (banner) {
      if (!clearAnswer && focusEditor) {
        banner.classList.remove("hidden");
        const timeStr = (r.created_at || "").replace("T", " ").slice(0, 16);
        $("#examReviseBannerText").textContent = `✏ 修改历史稿（${r.feedback?.score_badge || "已批"} · ${timeStr}）`;
      } else {
        banner.classList.add("hidden");
      }
    }
    if (clearAnswer) {
      $("#examGradingResult")?.classList.add("hidden");
      if (typeof refreshWritingTimerPresets === "function") {
        refreshWritingTimerPresets(true);
      }
      $("#examAnswerInput").scrollIntoView({ behavior: "smooth", block: "center" });
      $("#examAnswerInput").focus();
      showToast("已载入原题并清空作答框，开始新一轮重写/重译！");
      return;
    }
    renderExamGradingResult(r.feedback);
    if (focusEditor) {
      $("#examAnswerInput").scrollIntoView({ behavior: "smooth", block: "center" });
      $("#examAnswerInput").focus();
      showToast("已载入原题、原稿与历史批改对照，可直接修改后再次提交！");
    } else if (scrollToGrading) {
      $("#examGradingResult").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  $$(".exam-revise-hist-btn").forEach((b) =>
    b.addEventListener("click", () => loadRecordIntoEditor(recs[Number(b.dataset.hidx)], { focusEditor: true }))
  );
  $$(".exam-view-hist-btn").forEach((b) =>
    b.addEventListener("click", () => loadRecordIntoEditor(recs[Number(b.dataset.hidx)], { scrollToGrading: true }))
  );
  $$(".exam-redo-hist-btn").forEach((b) =>
    b.addEventListener("click", () => loadRecordIntoEditor(recs[Number(b.dataset.hidx)], { clearAnswer: true }))
  );
  $$(".exam-del-hist-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      await api(`/api/exam-studio/history/${b.dataset.rid}`, { method: "DELETE" });
      showToast("已删除该条历史记录");
      await loadExamHistory();
    })
  );
}

async function loadExamHistory() {
  if (state.examMode === "exam_drill") {
    $("#examHistoryList").replaceChildren();
    await loadDrillRecentHistory();
    return;
  }
  const res = await api(`/api/exam-studio/history?mode=${state.examMode}`);
  const recs = res.records || [];
  state.examHistoryCache = recs;
  renderExamHistoryArchive(recs);
}

/* ==================== IELTS Speaking Mock Examiner ==================== */

function formatSecClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function updateSpeakingStageBadge() {
  const map = {
    part1: "Part 1 · 日常问答",
    part2: "Part 2 · Cue Card 独白",
    part3: "Part 3 · 深度追问",
    finished: "面试已结束 · 可生成成绩单",
  };
  $("#speakingStageBadge").textContent = map[state.speaking.stage] || state.speaking.badge || "IELTS Speaking";
}

function renderSpeakingCueCard() {
  const box = $("#speakingCueCardBox");
  const cc = state.speaking.cueCard;
  if (!cc || !cc.prompt) {
    box.classList.add("hidden");
    return;
  }
  box.classList.remove("hidden");
  $("#cueCardPrompt").textContent = cc.prompt;
  $("#cueCardBullets").innerHTML = (cc.bullets || []).map((b) => `<li>${esc(b)}</li>`).join("");
}

function renderSpeakingVocab() {
  const drawer = $("#speakingVocabDrawer");
  const list = state.speaking.vocabBoost || [];
  if (!list.length) {
    drawer.innerHTML = `<div class="hint-note">本场暂无额外考前词条。</div>`;
    return;
  }
  drawer.innerHTML = `
    <div style="font-size:12.5px;font-weight:600;color:var(--accent);margin-bottom:6px;">考前可选瞄一眼的地道口语表达（自然带出 1~2 个即可）</div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;">
      ${list.map((v) => `<span class="badge"><strong>${esc(v.phrase)}</strong> · ${esc(v.zh)}</span>`).join("")}
    </div>`;
}

function renderSpeakingFeed() {
  const feed = $("#speakingChatFeed");
  const blind = $("#speakingBlindMode").checked;
  feed.innerHTML = state.speaking.history
    .map((item, idx) => {
      if (item.role === "nudge") {
        return `<div class="sp-nudge">💡 ${esc(item.text)}</div>`;
      }
      if (item.role === "examiner") {
        const maskedClass = blind && !item.revealed ? "blind-masked" : "";
        return `
          <div class="sp-bubble examiner">
            <div class="sp-bubble-head">
              <strong>🎙 Examiner 考官</strong>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-xs btn-subtle sp-play-btn" data-spidx="${idx}">🔊 重听</button>
                <button class="btn btn-xs btn-subtle sp-zh-btn" data-spidx="${idx}">${item.showZh ? "收起译文" : "中文意译"}</button>
              </div>
            </div>
            <div class="sp-bubble-text ${maskedClass}" data-spreveal="${idx}" title="${blind ? "单击切换显示/隐藏原文" : ""}">${esc(item.text)}</div>
            ${item.showZh && item.zh ? `<div class="sp-bubble-zh">${esc(item.zh)}</div>` : ""}
          </div>`;
      }
      const words = item.text.trim() ? item.text.trim().split(/\s+/).length : 0;
      const metaStr = item.duration_sec > 0 ? `${words} 词 · ${Math.round(item.duration_sec)} 秒` : `${words} 词`;
      return `
        <div class="sp-bubble candidate">
          <div class="sp-bubble-head">
            <strong>🧑 你（Candidate）</strong>
            <span>${metaStr}</span>
          </div>
          <div class="sp-bubble-text">${esc(item.text)}</div>
          ${
            item.audioUrl
              ? `<div class="sp-audio-replay-box">
                  <span class="sp-audio-tag">🎙 我的录音回放</span>
                  <audio controls preload="metadata" src="${item.audioUrl}" class="sp-inline-audio"></audio>
                 </div>`
              : ""
          }
        </div>`;
    })
    .join("");

  $$(".sp-play-btn").forEach((b) =>
    b.addEventListener("click", () => {
      const it = state.speaking.history[Number(b.dataset.spidx)];
      if (it && it.text) speakText(it.text);
    })
  );
  $$(".sp-zh-btn").forEach((b) =>
    b.addEventListener("click", () => {
      const it = state.speaking.history[Number(b.dataset.spidx)];
      if (it) {
        it.showZh = !it.showZh;
        renderSpeakingFeed();
      }
    })
  );
  $$("[data-spreveal]").forEach((el) =>
    el.addEventListener("click", () => {
      if (window.getSelection && window.getSelection().toString().trim().length > 0) return;
      if (!$("#speakingBlindMode").checked) return;
      const it = state.speaking.history[Number(el.dataset.spreveal)];
      if (it) {
        it.revealed = !it.revealed;
        renderSpeakingFeed();
      }
    })
  );
  renderHighlightTray("speaking", getSpeakingContextKey());
}

function updateSpeakingWordCount() {
  const val = $("#speakingAnswerInput").value.trim();
  const words = val ? val.split(/\s+/).length : 0;
  $("#speakingTurnWords").textContent = `${words} 词`;
}

function stopSpeakingRecording() {
  const sp = state.speaking;
  if (!sp.isRecording) return;
  sp.isRecording = false;
  clearInterval(sp.recTimerId);
  sp.recTimerId = null;
  if (sp.asrWatchdogId) {
    clearTimeout(sp.asrWatchdogId);
    sp.asrWatchdogId = null;
  }

  if (sp.recognition) {
    try {
      sp.recognition.onend = null;
      sp.recognition.stop();
    } catch (_) {}
    sp.recognition = null;
  }
  if (sp.mediaRecorder && sp.mediaRecorder.state !== "inactive") {
    const deferred = Promise.withResolvers();
    sp._stopPromise = deferred.promise;
    sp._resolveStop = deferred.resolve;
    try {
      sp.mediaRecorder.stop();
    } catch (_) {
      sp._resolveStop?.();
    }
  }

  $("#speakingMicBtn").classList.remove("btn-recording");
  $("#speakingMicBtn").textContent = "🎙 继续 / 重新开口作答";
  $("#speakingRecTimer").classList.remove("recording");
  $("#speakingInterimLine").classList.add("hidden");
  $("#speakingInterimLine").textContent = "";
  if (!sp.asrFallbackMode) {
    setSpeakingAsrStatus("");
  }
}

async function stopSpeakingRecordingAsync() {
  const sp = state.speaking;
  stopSpeakingRecording();
  if (sp._stopPromise) {
    await Promise.race([
      sp._stopPromise,
      new Promise((resolve) => setTimeout(resolve, 650)),
    ]);
    sp._stopPromise = null;
    sp._resolveStop = null;
  }
}

async function startSpeakingRecording() {
  const sp = state.speaking;
  if (sp.isRecording) {
    stopSpeakingRecording();
    return;
  }
  stopAudio();

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const hasMediaRec = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== "undefined");
  if (!SR && !hasMediaRec) {
    showToast("当前浏览器不支持语音识别与录音（请在 HTTPS 站点使用，或直接打字作答）", 4500);
    return;
  }

  sp.isRecording = true;
  sp.recStartTs = Date.now();
  sp.audioChunks = [];
  sp.asrFallbackMode = false;
  sp.turnNativeGotText = false;
  sp.audioMimeType = "audio/webm";
  sp.audioExt = "webm";

  $("#speakingMicBtn").classList.add("btn-recording");
  $("#speakingMicBtn").textContent = "⏹ 停止录音";
  $("#speakingRecTimer").classList.add("recording");
  setSpeakingAsrStatus(SR ? "🎙 正在聆听…" : "🎙 录音中，停止后自动转写…");
  $("#speakingInterimLine").classList.remove("hidden");
  $("#speakingInterimLine").textContent = SR ? "Listening…" : "Recording…";

  clearInterval(sp.recTimerId);
  const baseElapsed = sp.recElapsedSec || 0;
  sp.recTimerId = setInterval(() => {
    sp.recElapsedSec = baseElapsed + (Date.now() - sp.recStartTs) / 1000;
    $("#speakingRecTimer").textContent = formatSecClock(sp.recElapsedSec);
  }, 250);

  let mediaReady = false;
  if (hasMediaRec) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const { recorder: mr, mimeType, ext } = createAdaptiveMediaRecorder(stream);
      sp.mediaRecorder = mr;
      sp.audioMimeType = mimeType;
      sp.audioExt = ext;
      mediaReady = true;
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) sp.audioChunks.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (!sp.audioChunks.length) {
          if (sp._resolveStop) sp._resolveStop();
          return;
        }
        const blob = new Blob(sp.audioChunks, { type: sp.audioMimeType || "audio/webm" });
        sp.lastAudioUrl = URL.createObjectURL(blob);
        $("#speakingSelfAudio").src = sp.lastAudioUrl;
        $("#speakingSelfAudioWrap").classList.remove("hidden");
        if (sp._resolveStop) sp._resolveStop();

        // Automatically transcribe via /api/asr when in fallback mode or if Web Speech yielded nothing
        if ((sp.asrFallbackMode || !sp.turnNativeGotText) && blob.size > 256) {
          if (!hasBackendAsrCapability()) {
            setSpeakingAsrStatus("⚠ 未配置语音转写通道（可按 Win+H 输入或在 ⚙ 配置免费转写 Key）");
            showToast("DeepSeek 暂不支持听录音转写，可点输入框按 Win+H 语音输入或在 ⚙ 配免费转写 Key", 4200);
            return;
          }
          setSpeakingAsrStatus("⏳ 录音转写中…");
          try {
            const lang = $("#speakingAsrLang").value || "en-GB";
            const text = await uploadAudioForAsr(blob, sp.audioMimeType, sp.audioExt, lang);
            if (text) {
              const box = $("#speakingAnswerInput");
              box.value = (box.value.trim() ? box.value.trim() + " " : "") + text;
              updateSpeakingWordCount();
              setSpeakingAsrStatus("");
              showToast("语音转写已填入回答框");
            } else {
              setSpeakingAsrStatus("未识别到清晰英文，请重试或直接输入");
            }
          } catch (err) {
            setSpeakingAsrStatus("⚠ 转写失败：" + err.message);
            showToast(err.message, 5000);
          }
        }
      };
      mr.start();
    } catch (err) {
      if (!SR) {
        showToast("无法开启麦克风：" + err.message, 4500);
        stopSpeakingRecording();
        return;
      }
    }
  }

  const switchSpeakingToFallback = (reasonLabel = "") => {
    if (sp.asrFallbackMode) return;
    if (sp.asrWatchdogId) {
      clearTimeout(sp.asrWatchdogId);
      sp.asrWatchdogId = null;
    }
    if (sp.recognition) {
      try {
        sp.recognition.onend = null;
        sp.recognition.stop();
      } catch (_) {}
      sp.recognition = null;
    }
    if (!mediaReady) {
      setSpeakingAsrStatus(`⚠ 语音不可用（${reasonLabel || "麦克风未就绪"}）`);
      showToast("当前浏览器未能启用语音识别，请允许麦克风权限或直接打字", 4500);
      stopSpeakingRecording();
      return;
    }
    sp.asrFallbackMode = true;
    setSpeakingAsrStatus("🎙 录音转写中，停止后自动识别…");
    $("#speakingInterimLine").textContent = "Recording (录音转写模式)…";
    showToast("当前环境已切换为录音转写模式", 2800);
  };

  if (!SR) {
    sp.asrFallbackMode = true;
    showToast("当前环境已切换为录音转写模式", 2800);
    return;
  }

  const startRecInstance = () => {
    const rec = new SR();
    rec.lang = $("#speakingAsrLang").value || "en-GB";
    rec.continuous = true;
    rec.interimResults = true;
    sp.recognition = rec;
    let started = false;

    rec.onstart = () => {
      started = true;
      if (sp.asrWatchdogId) {
        clearTimeout(sp.asrWatchdogId);
        sp.asrWatchdogId = null;
      }
    };

    rec.onresult = (ev) => {
      started = true;
      let interim = "";
      let finalAdded = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const transcript = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) {
          finalAdded += transcript + " ";
        } else {
          interim += transcript;
        }
      }
      if (finalAdded.trim()) {
        sp.turnNativeGotText = true;
        const box = $("#speakingAnswerInput");
        box.value = (box.value.trim() ? box.value.trim() + " " : "") + finalAdded.trim();
        updateSpeakingWordCount();
      }
      $("#speakingInterimLine").textContent = interim ? `正在识别：${interim}` : "Listening…";
    };

    rec.onerror = (ev) => {
      if (ev.error === "no-speech") return;
      if (ev.error === "not-allowed") {
        setSpeakingAsrStatus("⚠ 麦克风权限被拒绝");
        showToast("麦克风权限被拒绝，请允许麦克风后重试", 4500);
        stopSpeakingRecording();
        return;
      }
      if (ev.error === "network" || ev.error === "service-not-allowed" || ev.error === "service-not-available") {
        switchSpeakingToFallback(ev.error);
        return;
      }
      switchSpeakingToFallback(ev.error);
    };

    rec.onend = () => {
      if (state.speaking.isRecording && !state.speaking.asrFallbackMode) {
        try {
          startRecInstance();
        } catch (_) {
          switchSpeakingToFallback("restart-failed");
        }
      }
    };

    try {
      rec.start();
      clearTimeout(sp.asrWatchdogId);
      sp.asrWatchdogId = setTimeout(() => {
        if (!started && state.speaking.isRecording && !state.speaking.asrFallbackMode) {
          switchSpeakingToFallback("timeout");
        }
      }, 3500);
    } catch (err) {
      switchSpeakingToFallback(err.message);
    }
  };

  startRecInstance();
}

function renderSpeakingReport(report, titleOverride = "") {
  const box = $("#speakingReportBox");
  box.classList.remove("hidden");

  const subscoresHtml = (report.subscores || [])
    .map(
      (s) => `
      <div class="subscore-card">
        <div class="subscore-top">
          <span>${esc(s.name)}</span>
          <span class="subscore-val">${esc(s.score)}</span>
        </div>
        <div class="hint-note">${esc(s.comment)}</div>
      </div>`
    )
    .join("");

  const candAudioUrls = (state.speaking.history || [])
    .filter((h) => h.role === "candidate")
    .map((h) => h.audioUrl || "");
  const upgradesHtml = (report.turn_upgrades || [])
    .map(
      (u, idx) => {
        const turnAudio = candAudioUrls[idx] || "";
        return `
      <div class="fix-item">
        <div style="margin-bottom:4px;"><span class="label-muted">原话：</span><span class="fix-orig">${esc(u.original)}</span></div>
        ${
          turnAudio
            ? `<div class="sp-audio-replay-box" style="margin:6px 0 8px;">
                <span class="sp-audio-tag">🎙 回听我的原声</span>
                <audio controls preload="metadata" src="${turnAudio}" class="sp-inline-audio"></audio>
               </div>`
            : ""
        }
        <div class="hint-note" style="margin-bottom:5px;">考官诊断：${esc(u.issue)}</div>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <div><span class="label-muted">Band 7.5+ 地道口语：</span><span class="fix-new" style="font-family:var(--serif);">${esc(u.improved)}</span></div>
          <button class="btn btn-xs btn-subtle sp-upgrade-speak-btn" data-uidx="${idx}">🔊 跟读示范</button>
        </div>
      </div>`;
      }
    )
    .join("");

  const recCardsHtml = (report.recommended_cards || [])
    .map(
      (c, i) => `
      <div class="lib-card-row" style="margin-top:8px;">
        <div>
          <strong style="font-family:var(--serif);">${esc(c.front)}</strong>
          <div class="hint-note">${esc(c.back)}</div>
        </div>
        <button class="btn btn-xs btn-warm sp-rec-save-btn" data-sridx="${i}">＋ 入卡</button>
      </div>`
    )
    .join("");

  box.innerHTML = `
    <div class="card-surface">
      <div class="band-banner">
        <div class="band-score">${esc(report.score_badge || "已评分")}</div>
        <div>
          <div style="font-weight:600;margin-bottom:4px;">雅思口语考官总评 ${titleOverride ? `· ${esc(titleOverride)}` : ""}</div>
          <div style="font-size:14px;color:var(--ink-secondary);">${esc(report.overall_comment || "")}</div>
        </div>
      </div>
      ${subscoresHtml ? `<div class="subscore-grid">${subscoresHtml}</div>` : ""}
      ${upgradesHtml ? `<div style="margin-top:16px;"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><strong>逐轮地道口语升级对照（Band 7.5+ 自然口语示范）</strong><span class="hl-inline-badge">✦ 支持划词查词入卡</span></div>${upgradesHtml}</div>` : ""}
      <div class="session-highlight-tray hidden" data-hl-tray="speaking_report"></div>
      ${recCardsHtml ? `<div style="margin-top:16px;"><strong>推荐收入 SM-2 记忆卡的口语高分表达</strong>${recCardsHtml}</div>` : ""}
      <div class="completion-inline-bar">
        <span class="label-muted">本场口语模考复盘完毕？可保存至学习足迹，随时重练同话题。</span>
        <button type="button" class="btn btn-xs btn-warm" id="saveSpeakingDoneBtn">✓ 已完成并保存</button>
      </div>
    </div>`;

  $$(".sp-upgrade-speak-btn").forEach((b) =>
    b.addEventListener("click", () => {
      const u = (report.turn_upgrades || [])[Number(b.dataset.uidx)];
      if (u && u.improved) speakText(u.improved);
    })
  );
  $$(".sp-rec-save-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const c = (report.recommended_cards || [])[Number(b.dataset.sridx)];
      await quickAddCard({
        front: c.front,
        back: c.back,
        context_sentence: c.context_sentence || "",
        tag: "IELTS Speaking",
      });
    })
  );
  if ($("#saveSpeakingDoneBtn")) {
    $("#saveSpeakingDoneBtn").addEventListener("click", () => {
      const topic = titleOverride || state.speaking.topicTitle || "IELTS Speaking Mock";
      saveCompletionRecord({
        module: "exam_speaking",
        item_id: `speaking_${state.speaking.mode || "part1"}_${topic.slice(0, 24)}`,
        title: topic,
        subtitle: `雅思口语 · ${(state.speaking.mode || "part1").toUpperCase()}`,
        score_badge: report.score_badge || "已完成",
        mastery: "done",
        note: (report.overall_comment || "").slice(0, 90),
        snapshot: {
          exam_mode: "ielts_speaking",
          speaking_mode: state.speaking.mode || "part1",
          topic_title: topic,
        },
      }, $("#saveSpeakingDoneBtn"));
    });
  }
  renderHighlightTray("speaking_report", getSpeakingContextKey());
}

