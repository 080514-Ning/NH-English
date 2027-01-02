// NH English — Module: core.js
/* NH English — Frontend Application (Desktop + Mobile Full Studio) */

function sanitizeClientSpace(raw) {
  return String(raw || "")
    .trim()
    .replace(/[^A-Za-z0-9_\-\u4e00-\u9fff]/g, "")
    .slice(0, 40);
}

let _enteredSpaceFromUrl = "";

const _SPACE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

function generateUniqueSpaceId(prefix = "nh") {
  let out = "";
  try {
    const arr = new Uint8Array(6);
    window.crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i += 1) {
      out += _SPACE_ALPHABET[arr[i] % _SPACE_ALPHABET.length];
    }
  } catch (_) {
    for (let i = 0; i < 6; i += 1) {
      out += _SPACE_ALPHABET[Math.floor(Math.random() * _SPACE_ALPHABET.length)];
    }
  }
  return `${prefix}_${out}`;
}

function migrateLocalHighlights(oldSpace, newSpace) {
  if (!oldSpace || !newSpace || oldSpace === newSpace) return;
  try {
    const oldKey = `nh_hl_records_${oldSpace}`;
    const newKey = `nh_hl_records_${newSpace}`;
    const oldRaw = localStorage.getItem(oldKey);
    if (oldRaw && !localStorage.getItem(newKey)) {
      localStorage.setItem(newKey, oldRaw);
    }
    const oldMarkKey = `nh_drill_marks_${oldSpace}`;
    const newMarkKey = `nh_drill_marks_${newSpace}`;
    const oldMarkRaw = localStorage.getItem(oldMarkKey);
    if (oldMarkRaw && !localStorage.getItem(newMarkKey)) {
      localStorage.setItem(newMarkKey, oldMarkRaw);
    }
    for (const pref of ["nh_ai_explain_cache_", "nh_drill_drafts_", "nh_mastered_mistakes_"]) {
      const oRaw = localStorage.getItem(`${pref}${oldSpace}`);
      if (oRaw && !localStorage.getItem(`${pref}${newSpace}`)) {
        localStorage.setItem(`${pref}${newSpace}`, oRaw);
      }
    }
  } catch (_) {}
}

function resolveInitialSpace() {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlSpace = sanitizeClientSpace(params.get("space"));
    if (urlSpace && urlSpace.length >= 2 && urlSpace !== "default") {
      _enteredSpaceFromUrl = urlSpace;
      localStorage.setItem("nh_user_space", urlSpace);
      localStorage.setItem("nh_mobile_sync_code", urlSpace);
      return urlSpace;
    }
  } catch (_) {}
  const saved = sanitizeClientSpace(localStorage.getItem("nh_user_space") || "");
  if (saved && saved.length >= 2 && saved !== "default") {
    localStorage.setItem("nh_mobile_sync_code", saved);
    return saved;
  }
  const isLocal = ["127.0.0.1", "localhost"].includes(window.location.hostname);
  if (isLocal) {
    // Let /api/bootstrap resolve or claim the persistent unique local_device_space
    return "default";
  }
  const legacySync = sanitizeClientSpace(localStorage.getItem("nh_mobile_sync_code") || "");
  const initial = legacySync && legacySync.length >= 2 && legacySync !== "default" ? legacySync : generateUniqueSpaceId("nh");
  localStorage.setItem("nh_user_space", initial);
  localStorage.setItem("nh_mobile_sync_code", initial);
  return initial;
}

function loadLocalLlmConfig() {
  try {
    return JSON.parse(localStorage.getItem("nh_llm_config") || "{}");
  } catch (_) {
    return {};
  }
}

function saveLocalLlmConfig(cfg) {
  localStorage.setItem("nh_llm_config", JSON.stringify(cfg));
}

function loadLocalAsrConfig() {
  try {
    return JSON.parse(localStorage.getItem("nh_asr_config") || "{}");
  } catch (_) {
    return {};
  }
}

function saveLocalAsrConfig(cfg) {
  localStorage.setItem("nh_asr_config", JSON.stringify(cfg));
}

const state = {
  userSpace: resolveInitialSpace(),
  localLlm: loadLocalLlmConfig(),
  localAsr: loadLocalAsrConfig(),
  bootstrap: null,
  passages: [],
  currentPassage: null,
  activeStep: "listen",
  categoryFilter: "all",
  materialFilter: "all",
  disciplineFilter: "all",
  levelFilter: "all",
  readerFontSize: Math.max(14, Math.min(24, Number(localStorage.getItem("nh_reader_font_size") || 17))),
  sidebarCollapsed: localStorage.getItem("nh_sidebar_collapsed") === "1",
  listenMode: "blind",
  revealedListenSet: new Set(),
  rate: 1.0,
  voice: "en-GB-LibbyNeural",
  passageAudioCache: {},
  activePassageBundleKey: "",
  activeSegmentStart: null,
  activeSegmentStopAt: null,
  listenLoopEnabled: false,
  lastListenSentenceIdx: 0,
  listenLoopTimerId: null,
  listenRevealedQStems: new Set(),
  listenQAnswers: {},
  listenQSubmitted: false,
  listenBlindStemMode: true,
  cet6QuestionPauseSec: Number(localStorage.getItem("nh_cet6_q_pause_sec")) === 8 ? 8 : 13,
  importedDrillPassageMap: {},
  showAllZh: false,
  expandedSentenceIdx: 0,
  selectedHighlight: {
    text: "",
    context: "",
    defaultTag: "Highlight",
    contextKey: "",
    trayKey: "",
    discipline: "General Academic",
    passageId: "",
    draft: null,
    reqId: 0,
  },
  highlightRecords: {},
  aiExplainCache: {},
  drillAnnotateEnabled: localStorage.getItem("nh_drill_annotate_enabled") !== "0",
  drillMarks: {},
  pendingDrillMark: null,
  activePopoverMarkId: "",
  markUnderlineColor: localStorage.getItem("nh_mark_underline_color") || "#d4923a",
  markCircleColor: localStorage.getItem("nh_mark_circle_color") || "#c96a5b",
  lastPointerPos: { x: 0, y: 0 },
  pendingHighlightEditMeta: null,
  cards: [],
  allCardsCache: [],
  cardDueOnly: true,
  cardTagFilter: "all",
  cardSearchQuery: "",
  activeCardIdx: 0,
  cardFlipped: false,
  cardsStudioOpen: false,
  booksStudioOpen: false,
  books: {
    list: [],
    searchResults: [],
    activeBook: null,
    activeChapterIndex: 0,
    activeChapter: null,
    readingOpen: false,
    hudVisible: false,
    readingMode: localStorage.getItem("nh_book_mode") || "scroll",
    fontSize: Math.max(14, Math.min(24, Number(localStorage.getItem("nh_book_font_size") || 18))),
    lineHeight: Number(localStorage.getItem("nh_book_line_height") || 1.9),
    currentProgress: 0,
    pageIndex: 0,
    totalPages: 1,
    pageStride: 360,
    chapterCache: new Map(),
    prefetchLock: new Set(),
    progressSaveTimer: null,
    ttsPlaying: false,
    ttsParagraphIdx: -1,
    ttsRunId: 0,
    ttsAbort: null,
    ttsAudio: null,
  },
  mobileSyncCode: localStorage.getItem("nh_mobile_sync_code") || "",
  mediaRecorder: null,
  recordingIdx: null,
  recordings: {},
  shadowAiScoreEnabled: localStorage.getItem("nh_shadow_ai_score") !== "0",
  shadowScores: {},
  shadowRecMeta: null,
  dictateRec: null,
  ttsReqId: 0,
  ttsAbortController: null,
  ttsBlobUrl: "",
  ttsFallbackToastAt: 0,
  activeRewriteTab: "ielts",
  lastGrading: null,
  savedUpgradeKeys: new Set(),
  examStudioOpen: false,
  examMode: "exam_drill",
  examPrompts: [],
  examActiveModelTab: "polished",
  examLastFeedback: null,
  lastExamWriteDurationSec: 0,
  examHistoryCache: [],
  examHistoryQuery: "",
  examChipBatch: 0,
  examSourceMode: "web_real",
  drill: {
    sets: [],
    examFilter: "cet6",
    skillFilter: "all",
    levelFilter: "all",
    sourceMode: "web_real",
    activeId: null,
    answers: {},
    submitted: false,
    showScript: false,
    chipBatch: 0,
    rate: 0.92,
    includeQuestions: true,
    blindStemMode: true,
    revealedStems: new Set(),
    audioCache: {},
    historyById: {},
  },
  speaking: {
    active: false,
    mode: "part1",
    stage: "part1",
    topicTitle: "",
    badge: "",
    cueCard: null,
    vocabBoost: [],
    history: [],
    isRecording: false,
    recognition: null,
    mediaRecorder: null,
    audioChunks: [],
    lastAudioUrl: "",
    recStartTs: 0,
    recTimerId: null,
    recElapsedSec: 0,
    prepTimerId: null,
    prepLeftSec: 60,
  },
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function esc(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function splitBilingualTitle(raw) {
  const s = String(raw || "").trim();
  if (!s) return { main: "", sub: "" };
  const m = s.match(/^(.+?)\s*[（(]([^（）()]*[\u4e00-\u9fff][^（）()]*)[）)]\s*$/);
  if (m) {
    return { main: m[1].trim(), sub: m[2].trim() };
  }
  return { main: s, sub: "" };
}

function cleanSubtitleAsTitleZh(sub = "", mainTitle = "") {
  let s = String(sub || "").trim();
  if (!s) return "";
  // Strip legacy category/track prefixes if present
  s = s.replace(
    /^(?:🎧\s*听力[^·]*·|📖\s*[^·]*·|雅思与学术通用\s*·|雅思高频\s*·|六级核心\s*·|\d{4}\s*六级高频\s*·|学术示例\s*·)\s*/u,
    ""
  ).trim();
  // Drop pure meta subtitles like "通用学术与社科 · 自定义精读" or duplicate of main title
  if (!s || s === mainTitle || /自定义精读$/.test(s)) return "";
  if (!/[\u4e00-\u9fff]/.test(s)) return "";
  return s;
}

function renderBilingualTitleHtml(raw, fallbackSubtitle = "") {
  const { main, sub } = splitBilingualTitle(raw);
  const finalSub = sub || cleanSubtitleAsTitleZh(fallbackSubtitle, main);
  if (!finalSub) return `<span class="bi-title-main">${esc(main)}</span>`;
  return `<span class="bi-title-main">${esc(main)}</span><span class="bi-title-sub">${esc(finalSub)}</span>`;
}

function setAudioStatus(msg = "") {
  const el = $("#audioStatus");
  if (!el) return;
  const text = String(msg || "").trim();
  el.textContent = text;
  el.classList.toggle("hidden", !text);
}

function setDrillAudioStatus(msg = "") {
  const el = $("#drillAudioStatus");
  if (!el) return;
  const text = String(msg || "").trim();
  el.textContent = text;
  el.classList.toggle("hidden", !text);
}

function setSpeakingAsrStatus(msg = "") {
  const el = $("#speakingAsrStatus");
  if (!el) return;
  const text = String(msg || "").trim();
  el.textContent = text;
  el.classList.toggle("hidden", !text);
}

function showToast(msg, duration = 2600) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add("hidden"), duration);
}

async function api(url, options = {}) {
  const llmHeaders = {};
  if (state.localLlm && state.localLlm.api_key) {
    llmHeaders["X-LLM-API-Key"] = state.localLlm.api_key;
  }
  if (state.localLlm && state.localLlm.base_url) {
    llmHeaders["X-LLM-Base-URL"] = state.localLlm.base_url;
  }
  if (state.localLlm && state.localLlm.model) {
    llmHeaders["X-LLM-Model"] = state.localLlm.model;
  }
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      "X-User-Space": state.userSpace || "default",
      ...llmHeaders,
      ...(options.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    let detail = `请求失败 (${res.status})`;
    try {
      const err = await res.json();
      if (err.detail) detail = err.detail;
    } catch (_) {}
    throw new Error(detail);
  }
  return res.json();
}

function isTextOnlyAsrBase(baseUrl) {
  const low = String(baseUrl || "").trim().toLowerCase();
  return low.includes("deepseek.com") || low.includes("openrouter.ai") || low.includes(":11434") || low.includes("ollama");
}

function hasBackendAsrCapability() {
  const s = (state.bootstrap && state.bootstrap.settings) || {};
  const pf = (state.bootstrap && state.bootstrap.public_free) || {};
  if (state.localAsr && state.localAsr.api_key && state.localAsr.base_url) return true;
  if (s.server_has_asr_key && s.asr_base_url) return true;
  if (pf.enabled) return true;

  const activeBase =
    (state.localLlm && state.localLlm.base_url) ||
    s.llm_base_url ||
    "https://api.deepseek.com";
  const hasMainKey = Boolean((state.localLlm && state.localLlm.api_key) || s.server_has_api_key);
  if (hasMainKey && activeBase !== "__PUBLIC_FREE__" && !isTextOnlyAsrBase(activeBase)) {
    return true;
  }
  return false;
}

function effectiveHasApiKey() {
  const pf = state.bootstrap && state.bootstrap.public_free;
  const isOllama = state.localLlm && (state.localLlm.provider === "ollama" || (state.localLlm.base_url || "").includes("11434"));
  return Boolean(
    (state.localLlm && state.localLlm.api_key) ||
      isOllama ||
      (pf && pf.enabled) ||
      (state.bootstrap && state.bootstrap.settings && state.bootstrap.settings.server_has_api_key)
  );
}

function effectiveModelName() {
  const pf = state.bootstrap && state.bootstrap.public_free;
  if (state.localLlm && state.localLlm.provider === "public_free" && pf && pf.enabled) {
    return pf.label || pf.model;
  }
  if (!(state.localLlm && state.localLlm.api_key) && pf && pf.enabled) {
    return pf.label || pf.model;
  }
  return (
    (state.localLlm && state.localLlm.model) ||
    (state.bootstrap && state.bootstrap.settings && state.bootstrap.settings.llm_model) ||
    "deepseek-chat"
  );
}

function setActiveUserSpace(code) {
  const clean = sanitizeClientSpace(code);
  if (!clean || clean.length < 2 || clean === "default") return state.userSpace;
  state.userSpace = clean;
  state.mobileSyncCode = clean;
  localStorage.setItem("nh_user_space", clean);
  localStorage.setItem("nh_mobile_sync_code", clean);
  updateSpaceUi();
  if ($("#mobileSyncCodeInput")) $("#mobileSyncCodeInput").value = clean;
  refreshMobileSyncQr();
  return clean;
}

function updateSpaceUi() {
  const cur = state.userSpace && state.userSpace !== "default" ? state.userSpace : "初始化中…";
  const label = cur.length > 14 ? `${cur.slice(0, 12)}…` : cur;
  if ($("#spaceBtnLabel")) $("#spaceBtnLabel").textContent = label;
  if ($("#spaceCodeInput")) $("#spaceCodeInput").value = state.userSpace === "default" ? "" : state.userSpace;
  if ($("#exportAnkiLink")) {
    $("#exportAnkiLink").href = `/api/cards/export/anki?space=${encodeURIComponent(state.userSpace)}`;
  }
}

function renderLevelBars(rank = 2) {
  const r = Math.max(1, Math.min(5, Number(rank) || 2));
  return `<span class="lv-bars r${r}" title="难度等级 Lv.${r}/5"><i></i><i></i><i></i><i></i><i></i></span>`;
}

function applyReaderFontSize(px, save = false) {
  const size = Math.max(14, Math.min(24, Math.round(Number(px) || 17)));
  state.readerFontSize = size;
  document.documentElement.style.setProperty("--reader-font-size", `${size}px`);
  $$("[data-font-slider]").forEach((inp) => {
    if (String(inp.value) !== String(size)) inp.value = String(size);
  });
  $$("[data-font-size-val]").forEach((el) => {
    el.textContent = `${size}px`;
  });
  if (save) {
    try {
      localStorage.setItem("nh_reader_font_size", String(size));
    } catch (_) {}
  }
}

/* ==================== Bootstrap & Layout ==================== */

async function init() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
  window.addEventListener("storage", (e) => {
    if (e.key === "nh_theme" && (e.newValue === "ink" || e.newValue === "paper")) {
      applyTheme(e.newValue, false);
    }
  });
  try {
    updateSpaceUi();
    applyReaderFontSize(state.readerFontSize, false);
    state.bootstrap = await api("/api/bootstrap");
    const isLocalHost = ["127.0.0.1", "localhost"].includes(window.location.hostname);

    // Unified unique space ID: claim local persistent space (and preserve any pre-existing mobile sync code)
    if (isLocalHost && state.userSpace === "default" && state.bootstrap.local_device_space) {
      const deviceSpace = sanitizeClientSpace(state.bootstrap.local_device_space);
      const legacySync = sanitizeClientSpace(localStorage.getItem("nh_mobile_sync_code") || "");
      let finalSpace = deviceSpace;
      if (legacySync && legacySync.length >= 2 && legacySync !== "default" && legacySync !== deviceSpace) {
        try {
          state.userSpace = deviceSpace;
          const renamed = await api("/api/space/rename", {
            method: "POST",
            body: JSON.stringify({ new_space: legacySync }),
          });
          finalSpace = renamed.new_space || legacySync;
          if (renamed.stats) state.bootstrap.stats = renamed.stats;
        } catch (_) {
          finalSpace = deviceSpace;
        }
      }
      migrateLocalHighlights("default", finalSpace);
      setActiveUserSpace(finalSpace);
    } else if (state.userSpace && state.userSpace !== "default") {
      setActiveUserSpace(state.userSpace);
    }

    loadHighlightRecords();
    loadDrillMarks();
    if (typeof loadAiExplainCache === "function") loadAiExplainCache();
    if (typeof loadDrillDrafts === "function") loadDrillDrafts();
    if (typeof loadMasteredMistakes === "function") loadMasteredMistakes();
    const s = state.bootstrap.settings;
    state.voice = localStorage.getItem("nh_tts_voice") || s.tts_voice || "en-GB-LibbyNeural";
    const systemTheme =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "ink" : "paper";
    applyTheme(localStorage.getItem("nh_theme") || systemTheme, false);
    applyPalette(localStorage.getItem("nh_palette") || "forest", false);
    applyDrillMarkColors(state.markUnderlineColor, state.markCircleColor, false);
    applySidebarState();
    populateDropdowns();
    updateTopStats(state.bootstrap.stats);
    updateGistPersistenceStatusUI();
    $("#rhythmNoteInput").value = state.bootstrap.stats.today_note || "";
    updateApiInlineHint();

    bindEvents();
    bindStudyTimers();
    bindDrillAnnotationControls();
    await loadPassages();

    if (state.passages.length > 0) {
      await selectPassage(state.passages[0].id);
    }
    syncContextualTips();
    renderStarterChecklist();
    maybeShowWelcomeGuide();

    if (_enteredSpaceFromUrl) {
      showToast(`📚 已通过书房号直达：${_enteredSpaceFromUrl}`, 3200);
    }

    // Desktop local startup silent cloud sync (protects against Render sleep/redeploy & pulls phone updates)
    if (isLocalHost) {
      setTimeout(() => runSilentFullCloudSync({ refreshOnPull: true }), 1800);
    }
  } catch (err) {
    showToast("初始化失败：" + err.message, 4000);
  }
}

function applySidebarState() {
  const ws = $("#workspace");
  const btn = $("#toggleSidebarBtn");
  ws.classList.toggle("sidebar-collapsed", state.sidebarCollapsed);
  btn.classList.toggle("active-state", !state.sidebarCollapsed);
  btn.title = state.sidebarCollapsed ? "展开左侧书架目录" : "收起左侧书架目录";
}

function setMobileDrawer(open) {
  $("#sidebar").classList.toggle("open", open);
  $("#sidebarBackdrop").classList.toggle("hidden", !open);
}

function applyTheme(theme, persist = true) {
  const t = theme === "ink" ? "ink" : "paper";
  document.documentElement.setAttribute("data-theme", t);
  const metaCs = document.querySelector('meta[name="color-scheme"]');
  if (metaCs) metaCs.content = t === "ink" ? "dark" : "light";
  try {
    localStorage.setItem("nh_theme", t);
  } catch (_) {}
  if (typeof applyDrillMarkColors === "function") {
    applyDrillMarkColors(state.markUnderlineColor, state.markCircleColor, false);
  }
  if (persist) {
    api("/api/settings", { method: "POST", body: JSON.stringify({ theme: t }) }).catch(() => {});
  }
}

function applyPalette(palette, notify = false) {
  const allowed = ["forest", "plum", "indigo", "terracotta"];
  const p = allowed.includes(palette) ? palette : "forest";
  const names = { forest: "松烟墨绿", plum: "暮影暗紫", indigo: "靛青书卷", terracotta: "赤陶暖棕" };
  document.documentElement.setAttribute("data-palette", p);
  localStorage.setItem("nh_palette", p);
  $$("[data-palette-pick]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.palettePick === p);
  });
  if ($("#umCurPaletteLabel")) $("#umCurPaletteLabel").textContent = names[p];
  if (notify) {
    showToast(`已切换书房配色：${names[p]}`);
  }
}

function closeUnifiedMenu() {
  if ($("#unifiedMenuPopover")) $("#unifiedMenuPopover").classList.add("hidden");
  if ($("#unifiedMenuBtn")) $("#unifiedMenuBtn").classList.remove("menu-open");
}

function closeHelpMenu() {
  if ($("#helpMenuPopover")) $("#helpMenuPopover").classList.add("hidden");
  if ($("#helpMenuBtn")) {
    $("#helpMenuBtn").classList.remove("menu-open");
    $("#helpMenuBtn").setAttribute("aria-expanded", "false");
  }
}

function maybeShowWelcomeGuide(force = false) {
  const modal = $("#welcomeModal");
  if (!modal) return;
  const pf = state.bootstrap && state.bootstrap.public_free;
  const tag = $("#welcomeFreeTag");
  if (tag) {
    tag.textContent =
      pf && pf.enabled
        ? `🆓 已开启免费 AI（每日 ${pf.daily_limit} 次）· 免填任何密钥`
        : "NH English · 六级 / 雅思 / 学术英语工作台";
  }
  if (force) {
    modal.classList.remove("hidden");
    return;
  }
  // First visit opens only the 3-choice welcome guide; the visual tour lives in Help.
  if (!localStorage.getItem("nh_onboarding_v4_seen")) {
    modal.classList.remove("hidden");
  }
}

function dismissWelcomeGuide() {
  if ($("#welcomeDontShowCheck") && $("#welcomeDontShowCheck").checked) {
    localStorage.setItem("nh_onboarding_v4_seen", "1");
  }
  if ($("#welcomeModal")) $("#welcomeModal").classList.add("hidden");
}

const TOUR_SLIDES = [
  {
    badge: "功能全景 · 1 / 5",
    title: "🎧 日常精听精读 · 分级书架与整篇缓存",
    img: "/static/tour_v3_1_daily.svg?v=20261230v44",
    points: [
      "<strong>5 档分级 + 听读双轨</strong>：支持 Lv.1~5 筛选、官方 13s/8s 听力停顿与「✦ AI 寻源」检索真实论文生成精读。",
      "<strong>整篇秒跳 + 考题精析</strong>：并行缓存整篇语音与单句时间戳，盲听配题先选后核验，交卷支持 <strong>AI 逐题精析</strong>。",
      "<strong>跟读简评 + 微输出入卡</strong>：可选逐词发音热力图，03 微输出升级搭配支持一键收入个人词卡。",
    ],
  },
  {
    badge: "功能全景 · 2 / 5",
    title: "📝 真题刷题考场 · 计时标注与 AI 逐题精析",
    img: "/static/tour_v3_2_exam.svg?v=20261230v44",
    points: [
      "<strong>护眼分屏 + 纯线条标注</strong>：桌面左右独立分屏，做题中零剧透「🖍 划线 / ⭕ 圈词」且不改原文字色，交卷后点圈词直查。",
      "<strong>考场计时 + AI 逐题精析</strong>：支持正/倒计时与切屏自动暂停，目录卡展示上轮得分率与用时；交卷可一键或单题 AI 定位排雷。",
      "<strong>写译计时改稿 + 雅思口语</strong>：写译内置 30m/40m/20m 倒计时与历史改稿重批；口语覆盖 Part 1–3 全真考官联考。",
    ],
  },
  {
    badge: "功能全景 · 3 / 5",
    title: "🗂 卡片复习 · 生词沉淀与跨端随时背词",
    img: "/static/tour_v3_4_cards.svg?v=20261230v44",
    points: [
      "<strong>随学随存 + 原型与同根词</strong>：衔接精听读与刷题圈词，查词自动还原原型并保留原句语境；AI 分析附词根与同根词举一反三。",
      "<strong>翻面自测 + 词库管理</strong>：看正面回想、<code>Space</code> 翻面核对、<code>R</code> 听发音，按掌握程度（困难/模糊/轻松）自动排期，支持按标签筛选与导出 Anki。",
      "<strong>唯一书房号 + 私有 Gist 永存</strong>：手机扫码直达完整书房或 <code>/m</code> 离线刷卡，云端私有 Gist 自动备份，电脑关机照常续学。",
    ],
  },
  {
    badge: "功能全景 · 4 / 5",
    title: "📖 英文原著书馆 · 独立沉浸阅读空间",
    img: "/static/tour_v3_3_books.svg?v=20261230v44",
    points: [
      "<strong>极简搜书与本地上传</strong>：免 Key 直连 Standard Ebooks 等公版书库，也支持上传本地 <code>.epub / .txt</code> 建立个人书架。",
      "<strong>按章懒加载 + 末尾预拉</strong>：导入仅载目录与第 1 章秒开，读至 90% 后台静默预取下一章。",
      "<strong>双模式沉浸阅读</strong>：支持上下滑动 / 左右翻页切换、纸墨配色与整章朗读，正文生词可直接存卡复习。",
    ],
  },
  {
    badge: "功能全景 · 5 / 5",
    title: "🧭 5 栏极简顶栏 · 足迹计时与本地 v3.1",
    img: "/static/tour_v3_5_controls.svg?v=20261230v44",
    points: [
      "<strong>多模型 + 自定义标注配色</strong>：云端开箱可用免费通道，<code>⚙</code> 内可配独立语音转写通道、4 套纸墨主题与划线/圈词颜色。",
      "<strong>耗时足迹与单板块重做</strong>：右上角「📜 足迹」统一记录得分率、做题耗时与读透文章，支持独立重做与墓碑彻底删除。",
      "<strong>Windows 免安装版 v3.1</strong>：无需 Python 双击即开，自动绕过代理直连高校校园网 API，数据安全留在本机。",
    ],
  },
];

let tourIndex = 0;

function renderTourSlide() {
  const slide = TOUR_SLIDES[tourIndex] || TOUR_SLIDES[0];
  $("#tourStepBadge").textContent = slide.badge;
  $("#tourTitle").textContent = slide.title;
  $("#tourImg").src = slide.img;
  const pts = $("#tourPoints");
  if (pts) {
    pts.innerHTML = (slide.points || []).map((p) => `<li>${p}</li>`).join("");
  }
  $$("#tourDots .tour-dot").forEach((d, i) => d.classList.toggle("active", i === tourIndex));
  $("#tourPrevBtn").classList.toggle("hidden", tourIndex === 0);
  const isLast = tourIndex === TOUR_SLIDES.length - 1;
  $("#tourNextBtn").textContent = isLast ? "完成导览 ✓" : `下一张 (${tourIndex + 2}/${TOUR_SLIDES.length}) →`;
}

function setHelpTab(tab) {
  const allowed = ["guide", "tour", "starter"];
  const target = allowed.includes(tab) ? tab : "guide";
  $$("[data-help-tab]").forEach((btn) => {
    const active = btn.dataset.helpTab === target;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  allowed.forEach((name) => {
    const panel = $(`#helpPanel${name[0].toUpperCase()}${name.slice(1)}`);
    if (panel) panel.classList.toggle("hidden", name !== target);
  });
  if (target === "tour") {
    tourIndex = 0;
    renderTourSlide();
  } else if (target === "starter") {
    renderStarterChecklist();
  }
}

function openHelp(tab = "guide") {
  closeUnifiedMenu();
  closeHelpMenu();
  $("#helpModal").classList.remove("hidden");
  setHelpTab(tab);
}

function closeHelp() {
  $("#helpModal").classList.add("hidden");
}

/* ==================== Just-In-Time Micro-Tips & 3-Step Starter Checklist ==================== */

function isTipDismissed(key) {
  const newKey = `nh_tip_dismissed_${key}`;
  if (localStorage.getItem(newKey) === "1") return true;
  // Respect the old manual-dismiss flag so existing users do not see tips again.
  if (localStorage.getItem(`nh_ctx_tip_off_${key}`) === "1") {
    localStorage.setItem(newKey, "1");
    return true;
  }
  return false;
}

function dismissContextTip(key) {
  localStorage.setItem(`nh_tip_dismissed_${key}`, "1");
  syncContextualTips();
}

function syncContextualTips() {
  const rEl = $("#tipBannerReading");
  const eEl = $("#tipBannerExam");
  const cEl = $("#tipBannerCards");
  const bEl = $("#tipBannerBooks");
  const inReading = !state.examStudioOpen && !state.cardsStudioOpen && !state.booksStudioOpen;
  if (rEl) rEl.classList.toggle("hidden", !inReading || isTipDismissed("reading"));
  if (eEl) eEl.classList.toggle("hidden", !state.examStudioOpen || isTipDismissed("exam"));
  if (cEl) cEl.classList.toggle("hidden", !state.cardsStudioOpen || isTipDismissed("cards"));
  if (bEl) bEl.classList.toggle("hidden", !state.booksStudioOpen || isTipDismissed("books"));
}

const STARTER_TASKS = [
  { key: "card", label: "在正文划选任意 1 个单词查牛津双解并入卡", action: "去划词", go: "read" },
  { key: "exam", label: "进「真题刷题考场」开刷 1 套真题或 AI 模拟卷", action: "去考场", go: "exam" },
  { key: "review", label: "进「卡片复习」刷 1 张卡或打开手机扫码同步", action: "去刷卡", go: "cards" },
];

function getStarterState() {
  try {
    return JSON.parse(localStorage.getItem("nh_starter_v1") || "{}");
  } catch (_) {
    return {};
  }
}

function completeStarterTask(key) {
  const st = getStarterState();
  if (st[key]) return;
  st[key] = true;
  localStorage.setItem("nh_starter_v1", JSON.stringify(st));
  renderStarterChecklist();
}

function renderStarterChecklist() {
  const st = getStarterState();
  const doneCount = STARTER_TASKS.filter((t) => st[t.key]).length;
  $$("[data-starter-count]").forEach((el) => {
    el.textContent = `${doneCount} / ${STARTER_TASKS.length}`;
  });
  const list = $("#starterTaskList");
  if (!list) return;
  list.innerHTML = STARTER_TASKS.map((t) => {
    const done = Boolean(st[t.key]);
    return `
      <div class="starter-item ${done ? "done" : ""}">
        <span class="starter-text">${done ? "✅" : "○"} ${esc(t.label)}</span>
        ${done ? "" : `<button type="button" class="starter-go-btn" data-sgo="${t.go}">${t.action}</button>`}
      </div>`;
  }).join("");
  $$(".starter-go-btn").forEach((b) => {
    b.addEventListener("click", () => {
      closeHelp();
      const target = b.dataset.sgo;
      if (target === "read") {
        setMainView("reading");
        switchStep("read");
      } else if (target === "exam") {
        setMainView("exam");
      } else if (target === "cards") {
        setMainView("cards");
      }
    });
  });
}

function populateDropdowns() {
  const { voices, disciplines, providers, settings } = state.bootstrap;

  const voiceOpts = voices.map((v) => `<option value="${v.id}">${esc(v.label)}</option>`).join("");
  $("#voiceSelect").innerHTML = voiceOpts;
  $("#setVoice").innerHTML = voiceOpts;
  $("#voiceSelect").value = state.voice;
  $("#setVoice").value = state.voice;

  $("#disciplineFilter").innerHTML = disciplines
    .map((d) => `<option value="${d.id}">${esc(d.label)}</option>`)
    .join("");
  const nonAll = disciplines.filter((d) => d.id !== "all");
  const discOpts = nonAll.map((d) => `<option value="${d.id}">${esc(d.label)}</option>`).join("");
  $("#discoverDisciplineSelect").innerHTML = discOpts;
  $("#importDisciplineSelect").innerHTML = discOpts;
  $("#setDiscipline").innerHTML = discOpts;
  const defDisc = settings.user_discipline || "general";
  $("#setDiscipline").value = defDisc;
  $("#discoverDisciplineSelect").value = defDisc;
  $("#importDisciplineSelect").value = defDisc;

  const pf = state.bootstrap.public_free || {};
  $("#setProvider").innerHTML = Object.entries(providers)
    .map(([k, v]) => {
      const suffix = k === "public_free" && !pf.enabled ? "（待站长开启）" : "";
      return `<option value="${k}">${esc(v.name)}${suffix}</option>`;
    })
    .join("");
  const defaultProvider =
    state.localLlm.provider || (pf.enabled && !settings.server_has_api_key ? "public_free" : settings.llm_provider || "deepseek");
  $("#setProvider").value = defaultProvider;
  $("#setBaseUrl").value =
    state.localLlm.base_url || (defaultProvider === "public_free" ? "__PUBLIC_FREE__" : settings.llm_base_url || "https://api.deepseek.com");
  $("#setModel").value =
    state.localLlm.model || (defaultProvider === "public_free" ? pf.model || "Qwen/Qwen2.5-7B-Instruct" : settings.llm_model || "deepseek-chat");
  renderPublicFreeBanner();
  refreshProviderHint();
  updateKeyStatusText();

  const asrProviders = state.bootstrap.asr_providers || {};
  if ($("#setAsrProvider")) {
    $("#setAsrProvider").innerHTML = Object.entries(asrProviders)
      .map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`)
      .join("");
    const defAsrProv = state.localAsr.provider || settings.asr_provider || "auto";
    $("#setAsrProvider").value = asrProviders[defAsrProv] ? defAsrProv : "auto";
    $("#setAsrBaseUrl").value = state.localAsr.base_url || settings.asr_base_url || "";
    refreshAsrProviderHint();
    updateAsrKeyStatusText();
  }
}

function refreshAsrProviderHint() {
  const sel = $("#setAsrProvider");
  if (!sel || !state.bootstrap) return;
  const prov = sel.value || "auto";
  const preset = (state.bootstrap.asr_providers || {})[prov];
  if ($("#asrProviderHint")) $("#asrProviderHint").textContent = preset ? preset.hint : "";
  if ($("#asrCustomFields")) $("#asrCustomFields").classList.toggle("hidden", prov === "auto");
}

function updateAsrKeyStatusText() {
  const s = (state.bootstrap && state.bootstrap.settings) || {};
  const prov = (state.localAsr && state.localAsr.provider) || s.asr_provider || "auto";
  const localAsrKey = (state.localAsr && state.localAsr.api_key) || "";
  const badge = $("#asrStatusBadge");
  const statusEl = $("#currentAsrKeyStatus");
  if (prov !== "auto" && (localAsrKey || s.server_has_asr_key)) {
    if (badge) badge.textContent = "已配置独立转写";
    if (statusEl) {
      const masked = localAsrKey
        ? (localAsrKey.length > 8 ? `${localAsrKey.slice(0, 4)}****${localAsrKey.slice(-4)}` : "****")
        : (s.asr_api_key_masked || "已保存");
      statusEl.textContent = `✓ 已启用独立语音转写通道（Key: ${masked}），跟读/口语将自动语音转写并交由主模型评分。`;
    }
  } else {
    if (badge) badge.textContent = hasBackendAsrCapability() ? "自动复用" : "未配转写(支持录音/Win+H)";
    if (statusEl) {
      statusEl.textContent = hasBackendAsrCapability()
        ? "当前主通道已支持语音转写，无需额外填写。"
        : "未填独立语音转写 Key：主模型为 DeepSeek 时，跟读可免费录音对比自评，或按 Win+H 语音输入后由 DeepSeek 评分。";
    }
  }
}

function renderPublicFreeBanner() {
  const el = $("#publicFreeStatusBanner");
  if (!el || !state.bootstrap) return;
  const pf = state.bootstrap.public_free || {};
  el.classList.remove("hidden");
  if (pf.enabled) {
    el.classList.remove("inactive");
    el.innerHTML = `
      <div>
        <strong>🆓 站内免费开源模型通道已开启：</strong>${esc(pf.label || pf.model)}（今日剩余 ${pf.remaining_today}/${pf.daily_limit} 次，免填任何 API Key）
      </div>
      <button type="button" class="btn btn-xs btn-primary" id="usePublicFreeQuickBtn">一键切换免费通道</button>`;
    $("#usePublicFreeQuickBtn").addEventListener("click", () => {
      $("#setProvider").value = "public_free";
      $("#setBaseUrl").value = "__PUBLIC_FREE__";
      $("#setModel").value = pf.model || "Qwen/Qwen2.5-7B-Instruct";
      $("#setApiKey").value = "";
      state.localLlm = { provider: "public_free", base_url: "__PUBLIC_FREE__", model: pf.model || "", api_key: "" };
      saveLocalLlmConfig(state.localLlm);
      refreshProviderHint();
      checkCloudCampusWarning();
      updateKeyStatusText();
      updateApiInlineHint();
      showToast("已切换至站内免费开源模型通道，免 Key 直接使用！");
    });
  } else {
    el.classList.add("inactive");
    el.innerHTML = `
      <div>
        <strong>关于免费开源模型后端：</strong>当前服务器尚未由站长配置 <code>PUBLIC_FREE_API_KEY</code>。站长在 Render 后台环境变量填入免费的 <strong>硅基流动 (Qwen2.5-7B 永久免费)</strong> 或 <strong>Groq (Llama-3.3-70B 免费)</strong> Key 后，所有访客即可免 Key 开箱即用；本地部署玩家也可直接下拉选择 <strong>Ollama 本地纯开源模型</strong>。
      </div>`;
  }
}

function refreshProviderHint() {
  const preset = state.bootstrap.providers[$("#setProvider").value];
  $("#providerHint").textContent = preset ? preset.hint : "";
}

function updateKeyStatusText() {
  const s = state.bootstrap.settings;
  const pf = state.bootstrap.public_free || {};
  const localKey = state.localLlm.api_key || "";
  if (state.localLlm.provider === "public_free" && pf.enabled) {
    $("#currentKeyStatus").textContent = `当前使用：🆓 站内免费开源模型通道（${pf.label || pf.model}，免填 Key）`;
  } else if (state.localLlm.provider === "ollama" || (state.localLlm.base_url || "").includes("11434")) {
    $("#currentKeyStatus").textContent = `当前使用：Ollama 本地纯开源模型（${effectiveModelName()}，离线免 Key）`;
  } else if (localKey) {
    const masked = localKey.length > 8 ? `${localKey.slice(0, 4)}****${localKey.slice(-4)}` : "****";
    $("#currentKeyStatus").textContent = `当前使用你的浏览器私密密钥：${masked}（模型：${effectiveModelName()}，不会与他人共享）`;
  } else if (pf.enabled) {
    $("#currentKeyStatus").textContent = `未填个人密钥，将自动使用 🆓 站内免费开源通道（${pf.label || pf.model}，今日剩余 ${pf.remaining_today} 次）。`;
  } else if (s.server_has_api_key) {
    $("#currentKeyStatus").textContent = `当前已连通站点默认密钥（模型：${effectiveModelName()}）；也可在此填入你自己的 API Key 覆盖。`;
  } else {
    $("#currentKeyStatus").textContent =
      "当前未配置 API Key：内置 43 篇素材的精听、精读、划词手动入卡与刷卡均可免费使用；填入个人 API Key（仅存本机浏览器）可解锁 AI 划词即译、寻源与精批。";
  }
  $("#discoverKeyWarn").classList.toggle("hidden", effectiveHasApiKey());
  const umBadge = $("#umAiStatusBadge");
  if (umBadge) {
    if (pf.enabled && (!localKey || state.localLlm.provider === "public_free")) {
      umBadge.textContent = `免费通道 ${pf.daily_limit}次`;
    } else if (localKey || s.server_has_api_key) {
      umBadge.textContent = "已配置 Key";
    } else {
      umBadge.textContent = "去配置 →";
    }
  }
}

function updateApiInlineHint() {
  const isCloud = !["127.0.0.1", "localhost"].includes(window.location.hostname);
  const curBase = (state.localLlm.base_url || state.bootstrap?.settings?.llm_base_url || "").toLowerCase();
  const isCampusOnCloud = isCloud && curBase.includes(".edu.cn") && state.localLlm.provider !== "public_free";
  const pf = state.bootstrap?.public_free || {};

  if (isCampusOnCloud) {
    const html = pf.enabled
      ? `<span style="color:var(--danger);">⚠ 云端网页无法直连高校内网 API</span> <button type="button" class="btn btn-xs btn-warm quick-switch-free-btn">⚡ 一键切回站内免费通道</button>`
      : `<span style="color:var(--danger);">⚠ 云端网页无法连高校内网 API，请换公网 Key 或用本机版 (127.0.0.1:8765)</span>`;
    $("#apiHintInline").innerHTML = html;
    if ($("#examApiHint")) $("#examApiHint").innerHTML = html;
    $$(".quick-switch-free-btn").forEach((b) => {
      b.onclick = () => {
        state.localLlm = { provider: "public_free", base_url: "__PUBLIC_FREE__", model: pf.model || "", api_key: "" };
        saveLocalLlmConfig(state.localLlm);
        if ($("#setProvider")) $("#setProvider").value = "public_free";
        if ($("#setBaseUrl")) $("#setBaseUrl").value = "__PUBLIC_FREE__";
        if ($("#setModel")) $("#setModel").value = pf.model || "";
        updateKeyStatusText();
        updateApiInlineHint();
        showToast("⚡ 已切回站内免费通道（Gemini Flash Lite），现在可直接批改！");
      };
    });
    return;
  }

  const hint = effectiveHasApiKey()
    ? `当前批改引擎：${effectiveModelName()}`
    : "提示：尚未配置 API Key，点击右上角 ⚙ → AI 模型与密钥 填入即可解锁 AI 精批";
  $("#apiHintInline").textContent = hint;
  if ($("#examApiHint")) $("#examApiHint").textContent = hint;
}

function updateTopStats(stats) {
  if (!stats) return;
  const due = Number(stats.due_cards || 0);
  const totalCards = Number(stats.total_cards ?? due);
  const compCnt = Number(stats.completion_count || 0);
  const masteredCnt = Number(stats.mastered_passages || 0);
  $("#statDue").textContent = `待复习 ${due} 卡`;
  $("#statDone").textContent = `已闭环 ${stats.completed_passages} / ${stats.total_passages} 篇`;
  if ($("#openHistoryBtn")) {
    $("#openHistoryBtn").textContent = masteredCnt > 0 ? `📜 足迹 ${compCnt} · 读透${masteredCnt}` : `📜 足迹 ${compCnt}`;
  }
  if ($("#umCompletionMeta")) {
    $("#umCompletionMeta").textContent = `${compCnt} 条 →`;
  }
  const badge = $("#navCardsBadge");
  if (badge) {
    badge.textContent = String(due);
    badge.title = `今日待复习 ${due} 张（词库共 ${totalCards} 张）`;
    badge.classList.toggle("hidden", due <= 0);
  }
  const dueTabBtn = $('#cardFilterSwitch [data-due="true"]');
  const allTabBtn = $('#cardFilterSwitch [data-due="false"]');
  if (dueTabBtn) dueTabBtn.textContent = `今日到期 ${due}`;
  if (allTabBtn) allTabBtn.textContent = `全部卡片 ${totalCards}`;
  if ($("#umStatsSummary")) {
    $("#umStatsSummary").textContent = `已读透 ${masteredCnt} 篇 · 完成记录 ${compCnt} 条 · 待复习 ${due} / ${totalCards} 卡`;
  }
}

