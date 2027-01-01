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
  activeSegmentStopAt: null,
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
  localStorage.setItem("nh_theme", t);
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
    badge.classList.toggle("hidden", due <= 0);
  }
  if ($("#umStatsSummary")) {
    $("#umStatsSummary").textContent = `已读透 ${masteredCnt} 篇 · 完成记录 ${compCnt} 条 · 待复习 ${due} 卡`;
  }
}

/* ==================== Bookshelf & Passage Loading ==================== */

async function loadPassages() {
  const qs = new URLSearchParams({
    category: state.categoryFilter,
    discipline: state.disciplineFilter,
    level: state.levelFilter,
    material: state.materialFilter || "all",
  });
  const data = await api(`/api/passages?${qs.toString()}`);
  state.passages = data.passages || [];
  renderPassageList();
}

function renderPassageList() {
  const el = $("#passageList");
  if (!state.passages.length) {
    el.innerHTML = `<div class="hint-note" style="padding:18px;text-align:center;">该筛选下暂无文章，可点击右上「✦ AI 话题寻源」让 AI 自动检索文献生成。</div>`;
    return;
  }
  const catMap = { ielts: "雅思", cet6: "六级", academic: "学术", custom: "自建" };
  const academicBanner =
    state.categoryFilter === "academic"
      ? `<div class="academic-tip-box">
           <span>内置仅保留 3 篇跨学科示例，点下方按钮输入任意专业话题，由 AI 自动检索真实论文生成精读篇：</span>
           <button class="btn btn-xs btn-primary" id="inlineDiscoverBtn">✦ 按我的专业自动寻源</button>
         </div>`
      : "";
  el.innerHTML =
    academicBanner +
    state.passages
      .map((p) => {
        const active = state.currentPassage && state.currentPassage.id === p.id ? "active" : "";
        const prog = p.progress || {};
        const dp = p.difficulty_profile || { rank: 3, cefr: "B2+", adv_word_ratio: 20, vocab_preview: [], material_type: "reading", material_short: "阅读文章" };
        const mtype = dp.material_type || "reading";
        const matBadgeHtml =
          mtype === "listening"
            ? `<span class="badge badge-listening">🎧 听力</span>`
            : mtype === "academic"
              ? `<span class="badge badge-reading-src">🎓 学术文章</span>`
              : `<span class="badge badge-reading-src">📖 阅读转精听</span>`;
        const previewHtml = (dp.vocab_preview || [])
          .map((w) => `<span class="vocab-mini-tag">${esc(w)}</span>`)
          .join("");
        return `
          <div class="passage-item ${active}" data-id="${esc(p.id)}">
            <div class="passage-item-top">
              <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
                <span class="badge lv-badge lv-${dp.rank}">${renderLevelBars(dp.rank)} Lv.${dp.rank} ${esc(dp.cefr)}</span>
                ${matBadgeHtml}
                ${prog.mastered ? `<span class="badge badge-mastered">✓ 已读透</span>` : `<span class="badge badge-accent">${catMap[p.category] || p.category}</span>`}
              </div>
              <span class="mini-dots" title="精听 / 精读 / 输出 / 复习">
                <span class="mini-dot ${prog.listen ? "done" : ""}"></span>
                <span class="mini-dot ${prog.read ? "done" : ""}"></span>
                <span class="mini-dot ${prog.write ? "done" : ""}"></span>
                <span class="mini-dot ${prog.review ? "done" : ""}"></span>
              </span>
            </div>
            <div class="passage-item-title">${renderBilingualTitleHtml(p.title, p.subtitle)}</div>
            <div class="passage-item-sub">${p.word_count}词 · 高阶词${dp.adv_word_ratio}%</div>
            ${previewHtml ? `<div class="vocab-preview-row">${previewHtml}</div>` : ""}
          </div>`;
      })
      .join("");

  if ($("#inlineDiscoverBtn")) {
    $("#inlineDiscoverBtn").addEventListener("click", () => {
      setMobileDrawer(false);
      updateKeyStatusText();
      $("#importModal").classList.remove("hidden");
    });
  }

  $$(".passage-item").forEach((node) => {
    node.addEventListener("click", () => {
      selectPassage(node.dataset.id);
      setMobileDrawer(false);
    });
  });
}

async function selectPassage(passageId) {
  if (state.examStudioOpen || state.cardsStudioOpen) setMainView("reading");
  stopAudio();
  hideSelectionPopover();
  const data = await api(`/api/passages/${passageId}`);
  state.currentPassage = data.passage;
  state.expandedSentenceIdx = 0;
  state.revealedListenSet = new Set();
  state.listenRevealedQStems = new Set();
  state.listenQAnswers = {};
  state.listenQSubmitted = false;
  state.listenBlindStemMode = (state.currentPassage.category || "") === "cet6";
  state.lastGrading = null;
  state.recordings = {};
  state.shadowScores = {};
  renderPassageList();
  renderCurrentPassage();
}

function renderCurrentPassage() {
  const p = state.currentPassage;
  if (!p) return;

  const mastered = Boolean(p.progress?.mastered);
  $("#heroTitle").innerHTML = renderBilingualTitleHtml(p.title, p.subtitle);
  const actionsEl = $("#heroActions");
  if (actionsEl) {
    actionsEl.innerHTML = `
      <button type="button" class="btn btn-xs ${mastered ? "btn-saved" : "btn-subtle"}" id="heroMasteredBtn" title="记录至学习足迹">
        ${mastered ? "🏆 已读透" : "🏆 标记已读透"}
      </button>
      ${p.is_custom ? `<button class="btn btn-xs btn-subtle" id="deletePassageBtn">删除此篇</button>` : ""}
    `;
  }
  syncDailyCompletionButtons();
  syncPassageAudioBar();
  setAudioStatus("");

  if ($("#heroMasteredBtn")) {
    $("#heroMasteredBtn").addEventListener("click", () => {
      if (p.progress?.mastered) {
        openCompletionHistoryModal("daily");
      } else {
        saveDailyPassageCompletion("daily_mastered", $("#heroMasteredBtn"));
      }
    });
  }
  if ($("#deletePassageBtn")) {
    $("#deletePassageBtn").addEventListener("click", async () => {
      if (!confirm("确定删除这篇自定义 / AI 生成的素材吗？")) return;
      await api(`/api/passages/${p.id}`, { method: "DELETE" });
      showToast("已删除素材");
      await loadPassages();
      if (state.passages.length) await selectPassage(state.passages[0].id);
    });
  }

  updateStepperDots(p.progress);
  renderListenPanel();
  renderReadPanel();
  renderWritePanel();
}

function updateStepperDots(progress = {}) {
  ["listen", "read", "write", "review"].forEach((k) => {
    const dot = $(`#dot-${k}`);
    if (dot) dot.classList.toggle("done", Boolean(progress[k]));
  });
}

function switchStep(step) {
  hideSelectionPopover();
  if (step === "review") {
    setMainView("cards");
    return;
  }
  if (state.examStudioOpen || state.cardsStudioOpen) setMainView("reading");
  state.activeStep = step;
  $$(".step-btn").forEach((b) => b.classList.toggle("active", b.dataset.step === step));
  ["listen", "read", "write", "review"].forEach((s) => {
    $(`#panel-${s}`).classList.toggle("hidden", s !== step);
  });
}

/* ==================== Cross-Platform Audio / ASR Helpers ==================== */

function pickBestAudioRecordingFormat() {
  if (typeof MediaRecorder === "undefined") {
    return { mimeType: "", ext: "webm" };
  }
  const candidates = [
    { mimeType: "audio/webm;codecs=opus", ext: "webm" },
    { mimeType: "audio/webm", ext: "webm" },
    { mimeType: "audio/mp4", ext: "mp4" },
    { mimeType: "audio/aac", ext: "m4a" },
  ];
  if (typeof MediaRecorder.isTypeSupported === "function") {
    for (const c of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
      } catch (_) {}
    }
  }
  return { mimeType: "", ext: "webm" };
}

function inferAudioExtFromMime(mimeType = "") {
  const low = String(mimeType || "").toLowerCase();
  if (low.includes("mp4")) return "mp4";
  if (low.includes("aac") || low.includes("m4a")) return "m4a";
  if (low.includes("ogg")) return "ogg";
  if (low.includes("wav")) return "wav";
  return "webm";
}

function createAdaptiveMediaRecorder(stream) {
  const picked = pickBestAudioRecordingFormat();
  let recorder;
  if (picked.mimeType) {
    try {
      recorder = new MediaRecorder(stream, { mimeType: picked.mimeType });
    } catch (_) {
      recorder = new MediaRecorder(stream);
    }
  } else {
    recorder = new MediaRecorder(stream);
  }
  const actualMime = recorder.mimeType || picked.mimeType || "audio/webm";
  const ext = picked.mimeType ? picked.ext : inferAudioExtFromMime(actualMime);
  return { recorder, mimeType: actualMime, ext };
}

async function uploadAudioForAsr(blob, mimeType, ext, lang = "en") {
  const form = new FormData();
  const safeExt = ext || inferAudioExtFromMime(mimeType);
  form.append("file", blob, `recording.${safeExt}`);
  form.append("lang", lang || "en");

  const headers = {
    "X-User-Space": state.userSpace || "default",
  };
  if (state.localLlm && state.localLlm.api_key) {
    headers["X-LLM-API-Key"] = state.localLlm.api_key;
  }
  if (state.localLlm && state.localLlm.base_url) {
    headers["X-LLM-Base-URL"] = state.localLlm.base_url;
  }
  if (state.localLlm && state.localLlm.model) {
    headers["X-LLM-Model"] = state.localLlm.model;
  }
  if (state.localAsr && state.localAsr.api_key && state.localAsr.base_url) {
    headers["X-ASR-API-Key"] = state.localAsr.api_key;
    headers["X-ASR-Base-URL"] = state.localAsr.base_url;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch("/api/asr", {
      method: "POST",
      headers,
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = `录音转写失败 (${res.status})`;
      try {
        const err = await res.json();
        if (err.detail) detail = err.detail;
      } catch (_) {}
      throw new Error(detail);
    }
    const data = await res.json();
    return String(data?.text || "").trim();
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new Error("录音转写请求超时，请检查网络或缩短单段录音后重试");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

let _mobileAudioUnlocked = false;
function unlockMobileAudioOnce() {
  if (_mobileAudioUnlocked) return;
  _mobileAudioUnlocked = true;
  const audio = $("#globalAudio");
  if (!audio) return;
  try {
    // Tiny valid 1-sample silent WAV unlocks reusable <audio> on iOS Safari within user gesture
    audio.src = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
    const p = audio.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        audio.pause();
        audio.currentTime = 0;
      }).catch(() => {});
    }
  } catch (_) {}
}
document.addEventListener("pointerdown", unlockMobileAudioOnce, { once: true, passive: true });
document.addEventListener("touchstart", unlockMobileAudioOnce, { once: true, passive: true });

/* ==================== TTS Audio Engine (Whole-Passage Cache + Adaptive Timeout + Silent Fallback) ==================== */

function formatAudioClock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function shouldPassageAppendSpokenQuestions(p) {
  if (!p || !Array.isArray(p.questions) || !p.questions.length) return false;
  // Authentic IELTS listening prints stems on paper and does not read questions aloud at the end
  return (p.category || "").toLowerCase() !== "ielts";
}

function getCurrentPassageAudioKey() {
  const p = state.currentPassage;
  if (!p) return "";
  const qpTag = shouldPassageAppendSpokenQuestions(p) ? `|qp${state.cet6QuestionPauseSec}` : "|qp0";
  return `${p.id}|${state.voice}|${Number(state.rate || 1.0).toFixed(2)}${qpTag}`;
}

function syncPassageAudioBar() {
  const bar = $("#passageAudioBar");
  const audio = $("#passageAudio");
  const badge = $("#passageAudioBadge");
  const hint = $("#passageAudioHint");
  const cacheBtn = $("#cacheFullAudioBtn");
  if (!bar || !audio) return;

  const key = getCurrentPassageAudioKey();
  const bundle = key ? state.passageAudioCache[key] : null;
  if (!bundle) {
    bar.classList.add("hidden");
    if (cacheBtn) {
      cacheBtn.textContent = "⚡ 缓存整篇音频";
      cacheBtn.disabled = false;
    }
    return;
  }
  bar.classList.remove("hidden");
  if (state.activePassageBundleKey !== key || !audio.src || !audio.src.includes(bundle.audio_url)) {
    state.activePassageBundleKey = key;
    audio.src = bundle.audio_url;
  }
  const durStr = formatAudioClock(bundle.duration_sec);
  const qCnt = (bundle.question_segments || []).length;
  if (badge) badge.textContent = qCnt ? `✓ 已缓存整篇 + ${qCnt} 题 · ${durStr}` : `✓ 已缓存整篇 · ${durStr}`;
  if (hint) {
    hint.textContent = `点单句秒跳`;
  }
  if (cacheBtn) {
    cacheBtn.textContent = `✓ 已缓存整篇 (${durStr})`;
    cacheBtn.disabled = false;
  }
}

function stopAudio() {
  state.ttsReqId += 1;
  state.activeSegmentStopAt = null;
  if (state.ttsAbortController) {
    try {
      state.ttsAbortController.abort();
    } catch (_) {}
    state.ttsAbortController = null;
  }
  const audio = $("#globalAudio");
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch (_) {}
  }
  const pAudio = $("#passageAudio");
  if (pAudio) {
    try {
      pAudio.pause();
    } catch (_) {}
  }
  const dAudio = $("#drillAudioPlayer");
  if (dAudio) {
    try {
      dAudio.pause();
    } catch (_) {}
  }
  if (window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  }
  $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
  setAudioStatus("");
  setDrillAudioStatus("");
}

function speakWithBrowserFallback(text, highlightIdx = null, showNotice = true, overrideRate = null, overrideVoice = null) {
  if (!window.speechSynthesis) {
    setAudioStatus("当前浏览器不支持本机语音朗读");
    $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
    if (showNotice) showToast("语音服务暂时不可用且当前环境不支持本机朗读");
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const vId = overrideVoice || state.voice;
    const targetLang = vId.startsWith("en-GB")
      ? "en-GB"
      : vId.startsWith("en-AU")
        ? "en-AU"
        : "en-US";
    utter.lang = targetLang;
    utter.rate = overrideRate || state.rate || 1.0;

    const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    const matched =
      voices.find((v) => (v.lang || "").toLowerCase() === targetLang.toLowerCase()) ||
      voices.find((v) => (v.lang || "").toLowerCase().startsWith("en"));
    if (matched) utter.voice = matched;

    utter.onend = () => {
      setAudioStatus("");
      $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
    };
    utter.onerror = () => {
      setAudioStatus("本机朗读出错");
      $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
    };

    if (highlightIdx !== null) {
      const card = $(`#listen-card-${highlightIdx}`);
      if (card) card.classList.add("playing");
    }
    const accentLabel = targetLang === "en-GB" ? "英音" : targetLang === "en-AU" ? "澳音" : "美音";
    setAudioStatus(`本机兜底朗读中（${accentLabel} · ${utter.rate}x）`);
    window.speechSynthesis.speak(utter);

    if (showNotice && Date.now() - (state.ttsFallbackToastAt || 0) > 15000) {
      state.ttsFallbackToastAt = Date.now();
      showToast("云端神经网络语音暂不可达，已自动切换为本机语音兜底", 2600);
    }
    return true;
  } catch (_) {
    $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
    return false;
  }
}

async function ensurePassageAudioBundle({ autoplayFull = false, targetSentenceIdx = null, targetQuestionIdx = null } = {}) {
  const p = state.currentPassage;
  if (!p || !p.sentences || !p.sentences.length) return null;

  const key = getCurrentPassageAudioKey();
  const existing = state.passageAudioCache[key];
  const pAudio = $("#passageAudio");
  const cacheBtn = $("#cacheFullAudioBtn");

  if (existing) {
    syncPassageAudioBar();
    if (targetQuestionIdx !== null) {
      playPassageQuestionSegment(existing, targetQuestionIdx);
    } else if (targetSentenceIdx !== null) {
      playPassageSegment(existing, targetSentenceIdx);
    } else if (autoplayFull && pAudio) {
      stopAudio();
      state.activeSegmentStopAt = null;
      pAudio.currentTime = 0;
      pAudio.play().catch(() => {});
      setAudioStatus(`播放中（${state.rate}x · ${formatAudioClock(existing.duration_sec)}）`);
    }
    return existing;
  }

  stopAudio();
  const reqId = state.ttsReqId;
  const appendQs = shouldPassageAppendSpokenQuestions(p);
  const pQuestions = appendQs ? p.questions.map((q) => q.q).filter(Boolean) : [];
  if (cacheBtn) {
    cacheBtn.disabled = true;
    cacheBtn.textContent = "⏳ 合成中…";
  }
  setAudioStatus(pQuestions.length ? `合成整篇音频 + ${pQuestions.length} 题中…` : "合成整篇音频中…");

  const controller = new AbortController();
  state.ttsAbortController = controller;
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 42000);

  try {
    const resp = await fetch("/api/tts/passage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sentences: p.sentences.map((s) => s.text),
        questions: pQuestions,
        exam: p.category === "ielts" ? "ielts" : "cet6",
        voice: state.voice,
        rate: state.rate,
        pause_ms: 340,
        question_pause_ms: appendQs ? state.cet6QuestionPauseSec * 1000 : null,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (reqId !== state.ttsReqId) return null;
    if (!resp.ok) {
      let msg = `HTTP ${resp.status}`;
      try {
        const j = await resp.json();
        if (j.detail) msg = j.detail;
      } catch (_) {}
      throw new Error(msg);
    }
    const bundle = await resp.json();
    if (reqId !== state.ttsReqId) return null;
    state.passageAudioCache[key] = bundle;
    syncPassageAudioBar();

    if (targetQuestionIdx !== null) {
      playPassageQuestionSegment(bundle, targetQuestionIdx);
    } else if (targetSentenceIdx !== null) {
      playPassageSegment(bundle, targetSentenceIdx);
    } else if (autoplayFull && pAudio) {
      state.activeSegmentStopAt = null;
      pAudio.currentTime = 0;
      await pAudio.play();
      setAudioStatus(`播放中（${state.rate}x · ${formatAudioClock(bundle.duration_sec)}）`);
    } else {
      setAudioStatus("");
      showToast(`整篇音频已缓存（${formatAudioClock(bundle.duration_sec)}），单句可秒跳`);
    }
    return bundle;
  } catch (err) {
    clearTimeout(timeoutId);
    if (reqId !== state.ttsReqId) return null;
    if (cacheBtn) {
      cacheBtn.disabled = false;
      cacheBtn.textContent = "⚡ 缓存整篇音频";
    }
    if (err && err.name === "AbortError" && !timedOut) {
      setAudioStatus("");
      return null;
    }
    const fallbackText =
      targetQuestionIdx !== null && p.questions?.[targetQuestionIdx]
        ? p.questions[targetQuestionIdx].q
        : targetSentenceIdx !== null && p.sentences[targetSentenceIdx]
          ? p.sentences[targetSentenceIdx].text
          : p.sentences.map((s) => s.text).join(" ");
    speakWithBrowserFallback(fallbackText, targetSentenceIdx, true);
    return null;
  } finally {
    if (state.ttsAbortController === controller) {
      state.ttsAbortController = null;
    }
  }
}

function playPassageQuestionSegment(bundle, qi) {
  const pAudio = $("#passageAudio");
  const seg = (bundle?.question_segments || []).find((x) => x.qi === qi);
  if (!pAudio || !seg) {
    const q = state.currentPassage?.questions?.[qi];
    if (q?.q) speakText(q.q);
    return;
  }
  state.ttsReqId += 1;
  const gAudio = $("#globalAudio");
  if (gAudio) {
    try { gAudio.pause(); } catch (_) {}
  }
  if (window.speechSynthesis) {
    try { window.speechSynthesis.cancel(); } catch (_) {}
  }
  $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
  state.activeSegmentStopAt = seg.end;
  const startSeek = () => {
    try {
      pAudio.currentTime = Math.max(0, seg.start - 0.02);
    } catch (_) {}
    pAudio.play().catch(() => {});
  };
  if (pAudio.readyState >= 1) startSeek();
  else {
    pAudio.addEventListener("loadedmetadata", startSeek, { once: true });
    pAudio.load();
  }
  setAudioStatus(`播放第 ${qi + 1} 题题干（${state.rate}x）`);
}

function playPassageSegment(bundle, idx) {
  const pAudio = $("#passageAudio");
  const seg = (bundle?.segments || [])[idx];
  if (!pAudio || !seg) return;

  // Pause other players without resetting passageAudio src
  state.ttsReqId += 1;
  const gAudio = $("#globalAudio");
  if (gAudio) {
    try {
      gAudio.pause();
    } catch (_) {}
  }
  if (window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  }

  $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
  const card = $(`#listen-card-${idx}`);
  if (card) card.classList.add("playing");

  state.activeSegmentStopAt = seg.end;
  const startSeek = () => {
    try {
      pAudio.currentTime = Math.max(0, seg.start - 0.02);
    } catch (_) {}
    pAudio.play().catch(() => {});
  };
  if (pAudio.readyState >= 1) {
    startSeek();
  } else {
    pAudio.addEventListener("loadedmetadata", startSeek, { once: true });
    pAudio.load();
  }
  setAudioStatus(`播放第 ${idx + 1} 句（${state.rate}x）`);
}

async function speakText(text, highlightIdx = null, options = {}) {
  const cleanText = String(text || "").trim();
  if (!cleanText) return;
  stopAudio();
  const reqId = state.ttsReqId;
  const voiceToUse = options.voice || state.voice;
  const rateToUse = options.rate || state.rate;
  setAudioStatus("合成语音中…");
  if (highlightIdx !== null) {
    const card = $(`#listen-card-${highlightIdx}`);
    if (card) card.classList.add("playing");
  }

  const audio = $("#globalAudio");
  const controller = new AbortController();
  state.ttsAbortController = controller;
  let timedOut = false;
  // Adaptive timeout: short words/sentences 14s, long paragraphs/model essays 34s (never premature 5s cut!)
  const timeoutMs = cleanText.length > 260 ? 34000 : 14000;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    let playUrl = "";
    if (cleanText.length > 320) {
      const resp = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: cleanText, voice: voiceToUse, rate: rateToUse }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (reqId !== state.ttsReqId) return;
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      playUrl = data.audio_url;
    } else {
      const qs = new URLSearchParams({ text: cleanText, voice: voiceToUse, rate: String(rateToUse) });
      const resp = await fetch(`/api/tts?${qs.toString()}`, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (reqId !== state.ttsReqId) return;
      if (!resp.ok || resp.status !== 200) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      if (reqId !== state.ttsReqId) return;
      if (!blob || blob.size < 128) {
        throw new Error("Empty TTS audio");
      }
      if (state.ttsBlobUrl) {
        try {
          URL.revokeObjectURL(state.ttsBlobUrl);
        } catch (_) {}
      }
      playUrl = URL.createObjectURL(blob);
      state.ttsBlobUrl = playUrl;
    }

    audio.src = playUrl;
    await audio.play();
    if (reqId !== state.ttsReqId) return;
    const accentLabel = voiceToUse.includes("GB") ? "英音" : voiceToUse.includes("AU") ? "澳音" : "美音";
    setAudioStatus(`播放中（${accentLabel} · ${rateToUse}x）`);
    audio.onended = () => {
      if (reqId !== state.ttsReqId) return;
      setAudioStatus("");
      $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
    };
    audio.onerror = () => {
      if (reqId !== state.ttsReqId) return;
      speakWithBrowserFallback(cleanText, highlightIdx, true, rateToUse, voiceToUse);
    };
  } catch (err) {
    clearTimeout(timeoutId);
    if (reqId !== state.ttsReqId) return;
    if (err && err.name === "AbortError" && !timedOut) {
      setAudioStatus("");
      return;
    }
    if (err && err.name === "NotAllowedError") {
      const ok = speakWithBrowserFallback(cleanText, highlightIdx, false, rateToUse, voiceToUse);
      if (!ok) {
        setAudioStatus("请手动点击播放收听语音");
      }
      return;
    }
    speakWithBrowserFallback(cleanText, highlightIdx, true, rateToUse, voiceToUse);
  } finally {
    if (state.ttsAbortController === controller) {
      state.ttsAbortController = null;
    }
  }
}

/* ==================== STEP 1: Listen & Shadow (Reversible Blind Mode!) ==================== */

function buildClozeHtml(sentenceObj, idx) {
  let html = esc(sentenceObj.text);
  (sentenceObj.cloze_words || []).forEach((w) => {
    if (!w) return;
    const escapedWord = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`\\b(${escapedWord})\\b`, "i");
    html = html.replace(
      regex,
      `<input class="cloze-input" data-sidx="${idx}" data-answer="$1" placeholder="${w[0]}___" autocomplete="off" />`
    );
  });
  return html;
}

function renderListenPanel() {
  const p = state.currentPassage;
  if (!p) return;
  $("#checkClozeBtn").classList.toggle("hidden", state.listenMode !== "cloze");
  $("#resetBlindBtn").classList.toggle(
    "hidden",
    !(state.listenMode === "blind" && state.revealedListenSet.size > 0)
  );
  if ($("#listenFontSliderWrap")) {
    const showListenText = state.listenMode !== "blind" || state.revealedListenSet.size > 0;
    $("#listenFontSliderWrap").classList.toggle("hidden", !showListenText);
  }

  $("#listenSentenceList").innerHTML = p.sentences
    .map((s, idx) => {
      let bodyHtml = "";
      if (state.listenMode === "blind") {
        if (state.revealedListenSet.has(idx)) {
          bodyHtml = `
            <div class="revealed-blind-box" data-toggle-blind="${idx}" title="点击恢复盲听">
              <div class="en-sentence">${esc(s.text)}</div>
              ${s.zh ? `<div class="listen-zh-line"><strong>整句释义：</strong>${esc(s.zh)}</div>` : ""}
              <div class="linking-cue"><strong>连读 / 断句：</strong>${esc(s.linking || "")}</div>
              <div class="rehide-hint">↺ 点击恢复盲听</div>
            </div>`;
        } else {
          bodyHtml = `<div class="blind-mask" data-toggle-blind="${idx}">🎧 盲听中 · 点击显隐原文</div>`;
        }
      } else if (state.listenMode === "cloze") {
        bodyHtml = `<div class="en-sentence">${buildClozeHtml(s, idx)}</div>`;
      } else {
        bodyHtml = `
          <div class="en-sentence">${esc(s.text)}</div>
          ${s.zh ? `<div class="listen-zh-line"><strong>整句释义：</strong>${esc(s.zh)}</div>` : ""}
          <div class="linking-cue"><strong>连读 / 断句提示：</strong>${esc(s.linking || "注意介词短语断句与虚词弱读")}</div>
        `;
      }

      const recUrl = state.recordings[idx];
      const isRec = state.recordingIdx === idx;
      const shData = state.shadowScores[idx];
      const isShadowDone = Boolean(shData && (shData.result || shData.selfDone));
      const recHtml = recUrl
        ? `<div class="shadow-playback">
             <span>你的跟读录音：</span>
             <audio controls src="${recUrl}"></audio>
             <button type="button" class="btn btn-xs btn-subtle play-sent-btn" data-idx="${idx}">▶ 对比原声</button>
             ${shData && shData.transcript && !shData.loading ? `<button type="button" class="btn btn-xs btn-subtle shadow-rescore-btn" data-idx="${idx}">✦ AI 重评发音</button>` : ""}
           </div>`
        : "";
      const diagHtml = renderShadowDiagHtml(idx);

      return `
        <div class="listen-card" id="listen-card-${idx}">
          <div class="listen-card-head">
            <span class="listen-idx">Sentence 0${idx + 1}${isShadowDone ? ` <span class="badge badge-accent" style="margin-left:6px;">✓ 已跟读</span>` : ""}</span>
            <div class="listen-controls">
              <button class="btn btn-xs btn-subtle play-sent-btn" data-idx="${idx}">▶ 精听本句</button>
              <button class="btn btn-xs ${isRec ? "btn-recording" : "btn-subtle"} shadow-rec-btn" data-idx="${idx}">
                ${isRec ? "⏹ 停止录音" : "🎙 跟读录音"}
              </button>
            </div>
          </div>
          ${bodyHtml}
          ${recHtml}
          ${diagHtml}
        </div>`;
    })
    .join("");

  $$(".play-sent-btn").forEach((btn) =>
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      const key = getCurrentPassageAudioKey();
      if (state.passageAudioCache[key]) {
        playPassageSegment(state.passageAudioCache[key], idx);
      } else {
        ensurePassageAudioBundle({ targetSentenceIdx: idx });
      }
    })
  );

  // Reversible toggle: click to reveal, click again to hide back into blind listening!
  $$("[data-toggle-blind]").forEach((box) => {
    box.addEventListener("click", () => {
      if (window.getSelection && window.getSelection().toString().trim().length > 0) return;
      const idx = Number(box.dataset.toggleBlind);
      if (state.revealedListenSet.has(idx)) {
        state.revealedListenSet.delete(idx);
      } else {
        state.revealedListenSet.add(idx);
      }
      renderListenPanel();
    });
  });

  $$(".shadow-rec-btn").forEach((btn) =>
    btn.addEventListener("click", () => toggleShadowRecord(Number(btn.dataset.idx)))
  );
  $$(".shadow-rescore-btn").forEach((btn) =>
    btn.addEventListener("click", () => runShadowAiScoring(Number(btn.dataset.idx)))
  );
  $$(".shadow-self-done-btn").forEach((btn) =>
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      const prev = state.shadowScores[idx] || {};
      state.shadowScores[idx] = { ...prev, selfDone: true, needsManualOrSelf: false, error: "" };
      renderListenPanel();
      showToast(`Sentence 0${idx + 1} 跟读已完成！`);
    })
  );
  $$(".shadow-reopen-manual-btn").forEach((btn) =>
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      const prev = state.shadowScores[idx] || {};
      state.shadowScores[idx] = { ...prev, selfDone: false, needsManualOrSelf: true };
      renderListenPanel();
    })
  );
  $$(".shadow-manual-score-btn").forEach((btn) =>
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.idx);
      const inp = $(`.shadow-manual-input[data-idx="${idx}"]`);
      const text = (inp ? inp.value : "").trim();
      if (!text) {
        showToast("请先输入或按 Win+H 语音录入你读出的英文内容");
        inp?.focus();
        return;
      }
      const prev = state.shadowScores[idx] || {};
      state.shadowScores[idx] = {
        ...prev,
        transcript: text,
        duration_sec: prev.duration_sec || 0,
        confidence: 0,
        needsManualOrSelf: false,
        selfDone: false,
        error: "",
      };
      runShadowAiScoring(idx);
    })
  );
  $$(".shadow-open-asr-cfg-btn").forEach((btn) =>
    btn.addEventListener("click", () => {
      $("#settingsFeedback").textContent = "";
      $("#setApiKey").value = "";
      if ($("#setAsrApiKey")) $("#setAsrApiKey").value = "";
      checkCloudCampusWarning();
      $("#settingsModal").classList.remove("hidden");
      const det = $("#asrConfigDetails");
      if (det) {
        det.open = true;
        setTimeout(() => det.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
      }
    })
  );
  renderListenQuestions();
  renderHighlightTray("daily_listen", `passage:${p.id}:listen`);
}

function renderListenQuestions() {
  const box = $("#listenQuestionsBox");
  const p = state.currentPassage;
  if (!box || !p) return;
  const qs = Array.isArray(p.questions) ? p.questions : [];
  if (!qs.length) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  box.classList.remove("hidden");
  const blind = state.listenBlindStemMode;
  const submitted = Boolean(state.listenQSubmitted);
  let correctCnt = 0;
  if (submitted) {
    qs.forEach((q, qi) => {
      if (state.listenQAnswers[qi] === q.answer) correctCnt += 1;
    });
  }
  const scoreHtml = submitted
    ? `<span class="badge badge-accent" style="margin-left:8px;">✓ ${correctCnt} / ${qs.length}（${Math.round((correctCnt / qs.length) * 100)}%）</span>`
    : "";
  const appendQs = shouldPassageAppendSpokenQuestions(p);
  const listenAiCtx = `listen:${p.id}`;
  const listenAiEntry = getAiExplainEntry(listenAiCtx);
  const listenAiDoneCount = Object.keys(listenAiEntry.byIndex || {}).length;
  const listenAiAllDone = qs.length > 0 && listenAiDoneCount >= qs.length;
  const qPauseHtml = appendQs
    ? `<div class="speed-group" style="align-items:center;">
         <span class="label-muted" style="font-size:12px;">题间：</span>
         <button type="button" class="chip ${state.cet6QuestionPauseSec === 13 ? "active" : ""}" data-lq-pause="13" title="六级真题官方每题 13 秒作答停顿">13s 官标</button>
         <button type="button" class="chip ${state.cet6QuestionPauseSec === 8 ? "active" : ""}" data-lq-pause="8" title="网页点选紧凑 8 秒停顿">8s 紧凑</button>
       </div>`
    : "";

  box.innerHTML = `
    <div class="listen-q-head">
      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;">
        <strong>🎧 配套考题（${qs.length} 题）</strong>
        ${scoreHtml}
      </div>
      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:10px;">
        ${qPauseHtml}
        <label class="checkbox-row" style="margin:0;font-size:12.5px;">
          <input type="checkbox" id="listenBlindStemToggle" ${blind ? "checked" : ""} />
          <span>隐藏题干</span>
        </label>
      </div>
    </div>
    <div class="listen-q-list">
      ${submitted ? renderAiSummaryCardHtml(listenAiEntry) : ""}
      ${qs
        .map((q, qi) => {
          const picked = state.listenQAnswers[qi];
          const revealed = !blind || state.listenRevealedQStems.has(qi) || submitted;
          const stemHtml = revealed
            ? `<div class="revealed-stem-box" data-lq-toggle="${qi}" title="${blind && !submitted ? "点击收起题干" : ""}">
                 <div class="drill-q-stem" style="margin-bottom:4px;">${esc(q.q)}</div>
                 ${q.q_zh ? `<div class="q-zh-line"><strong>题干释义：</strong>${esc(q.q_zh)}</div>` : ""}
                 ${blind && !submitted ? `<div class="rehide-hint">↺ 点击收起题干</div>` : ""}
               </div>`
            : `<div class="blind-stem-mask" data-lq-toggle="${qi}">🎧 第 ${qi + 1} 题 · 点击显隐题干</div>`;

          const optsHtml = (q.options || [])
            .map((opt, oi) => {
              let cls = "";
              if (submitted) {
                if (oi === q.answer) cls = "correct";
                else if (picked === oi && oi !== q.answer) cls = "wrong";
                return `<div class="drill-opt-btn drill-opt-submitted ${cls}"><span class="drill-opt-text">${esc(opt)}</span></div>`;
              }
              if (picked === oi) cls = "selected";
              return `<button type="button" class="drill-opt-btn ${cls}" data-lqi="${qi}" data-loi="${oi}">${esc(opt)}</button>`;
            })
            .join("");

          const aiItem = listenAiEntry.byIndex?.[qi];
          const aiLoading = listenAiEntry.loadingAll || listenAiEntry.loadingSet?.has(qi);
          const aiBtnHtml = submitted
            ? `<button type="button" class="ai-q-explain-btn" data-listen-ai-q="${qi}" ${aiLoading ? "disabled" : ""}>${
                aiLoading ? "⏳ 精析中…" : aiItem ? "↻ 重析本题" : "✦ 精析本题"
              }</button>`
            : "";
          const expHtml = submitted
            ? `<div class="drill-explain-box">
                 <div class="drill-explain-head">
                   <strong>${picked === q.answer ? "✓ 回答正确" : "✗ 正确答案：" + esc((q.options || [])[q.answer] || "")}</strong>
                   ${aiBtnHtml}
                 </div>
                 ${q.explanation ? `<div>${esc(q.explanation)}</div>` : ""}
                 ${renderAiQuestionAnalysisHtml(aiItem, picked !== q.answer)}
               </div>`
            : "";

          return `
            <div class="drill-q-card">
              <div class="listen-q-card-top">
                <span class="badge badge-accent">Question ${qi + 1}</span>
                <button type="button" class="btn btn-xs btn-subtle listen-q-play-btn" data-lqp="${qi}">🔊 听本题题干</button>
              </div>
              ${stemHtml}
              <div class="drill-opt-stack">${optsHtml}</div>
              ${expHtml}
            </div>`;
        })
        .join("")}
    </div>
    <div class="editor-actions" style="margin-top:14px;">
      <button type="button" class="btn btn-subtle" id="listenQResetBtn">↺ 清空重做</button>
      <div class="drill-action-primary-group">
        ${
          submitted
            ? `<button type="button" class="btn btn-warm" id="listenQAiExplainAllBtn" ${listenAiEntry.loadingAll ? "disabled" : ""}>${
                listenAiEntry.loadingAll
                  ? "⏳ AI 正在逐题精析…"
                  : listenAiAllDone
                    ? "↻ 重新 AI 逐题解析"
                    : "✦ AI 一键逐题解析"
              }</button>`
            : ""
        }
        <button type="button" class="btn btn-primary" id="listenQVerifyBtn" ${submitted ? "disabled" : ""}>${submitted ? "✓ 已核验答案" : "✅ 核验答案"}</button>
      </div>
    </div>`;

  const tgl = $("#listenBlindStemToggle");
  if (tgl) {
    tgl.addEventListener("change", (e) => {
      state.listenBlindStemMode = Boolean(e.target.checked);
      renderListenQuestions();
    });
  }
  $$("[data-lq-toggle]").forEach((el) => {
    el.addEventListener("click", () => {
      if (window.getSelection && window.getSelection().toString().trim().length > 0) return;
      if (!state.listenBlindStemMode || state.listenQSubmitted) return;
      const qi = Number(el.dataset.lqToggle);
      if (state.listenRevealedQStems.has(qi)) state.listenRevealedQStems.delete(qi);
      else state.listenRevealedQStems.add(qi);
      renderListenQuestions();
    });
  });
  $$("[data-lqi]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (state.listenQSubmitted) return;
      const qi = Number(btn.dataset.lqi);
      const oi = Number(btn.dataset.loi);
      state.listenQAnswers[qi] = oi;
      renderListenQuestions();
    });
  });
  if ($("#listenQResetBtn")) {
    $("#listenQResetBtn").addEventListener("click", () => {
      state.listenQAnswers = {};
      state.listenQSubmitted = false;
      state.listenRevealedQStems = new Set();
      clearAiExplainEntry(listenAiCtx);
      renderListenQuestions();
      showToast("已清空作答，可重新选择");
    });
  }
  const triggerListenAiExplain = (targetIndices = null) => {
    const passageText = (p.sentences || []).map((s) => s.text || "").filter(Boolean).join("\n");
    const isIelts = String(p.category || "").toLowerCase().includes("ielts");
    requestAiDrillExplain({
      ctxKey: listenAiCtx,
      title: p.title || "精听配套考题",
      exam: isIelts ? "ielts" : "cet6",
      skill: "listening",
      drillType: "mcq",
      passageText,
      wordBank: [],
      questions: qs,
      userAnswers: state.listenQAnswers || {},
      targetIndices,
      rerender: renderListenQuestions,
    });
  };
  $("#listenQAiExplainAllBtn")?.addEventListener("click", () => triggerListenAiExplain(null));
  $$("[data-listen-ai-q]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      triggerListenAiExplain([Number(btn.dataset.listenAiQ)]);
    });
  });
  if ($("#listenQVerifyBtn")) {
    $("#listenQVerifyBtn").addEventListener("click", () => {
      const answeredCount = Object.keys(state.listenQAnswers).length;
      if (answeredCount < qs.length) {
        showToast(`还有 ${qs.length - answeredCount} 题未选择，请全部作答后再核验`);
        return;
      }
      state.listenQSubmitted = true;
      renderListenQuestions();
    });
  }
  $$("[data-lq-pause]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sec = Number(btn.dataset.lqPause) === 8 ? 8 : 13;
      state.cet6QuestionPauseSec = sec;
      localStorage.setItem("nh_cet6_q_pause_sec", String(sec));
      syncPassageAudioBar();
      renderListenQuestions();
      showToast(sec === 13 ? "已切换为六级官方 13 秒题间停顿" : "已切换为 8 秒紧凑题间停顿");
    });
  });
  $$(".listen-q-play-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const qi = Number(btn.dataset.lqp);
      if (!shouldPassageAppendSpokenQuestions(p)) {
        const q = (p.questions || [])[qi];
        if (q?.q) speakText(q.q);
        return;
      }
      const key = getCurrentPassageAudioKey();
      if (state.passageAudioCache[key]) {
        playPassageQuestionSegment(state.passageAudioCache[key], qi);
      } else {
        ensurePassageAudioBundle({ targetQuestionIdx: qi });
      }
    });
  });
}

function renderShadowDiagHtml(idx) {
  const sh = state.shadowScores[idx];
  if (!sh) return "";
  if (sh.loading) {
    return `<div class="shadow-diag-card"><div class="hint-note">🎙 正在分析发音与朗读流畅度…</div></div>`;
  }
  if (sh.selfDone && !sh.result) {
    return `
      <div class="shadow-diag-card">
        <div class="shadow-diag-head" style="margin-bottom:0;">
          <span class="badge badge-accent">✓ 本句跟读已完成（录音对比自评）</span>
          <button type="button" class="btn btn-xs btn-subtle shadow-reopen-manual-btn" data-idx="${idx}">✦ 仍想输入文本让 AI 评分</button>
        </div>
      </div>`;
  }
  if (sh.needsManualOrSelf || sh.error) {
    const tipText = sh.error
      ? sh.error
      : "DeepSeek 为纯文本模型，不支持直接听录音转写；录音已保存在上方，你可以直接对比原声完成跟读，或点下方输入框按 Win+H（Windows 系统语音输入）后交由 DeepSeek 发音评分：";
    return `
      <div class="shadow-diag-card">
        <div class="hint-note" style="margin:0;color:var(--ink-secondary);">${esc(tipText)}</div>
        <div class="shadow-fallback-box">
          <div class="shadow-manual-row">
            <input type="text" class="input-field shadow-manual-input" data-idx="${idx}" value="${esc(sh.transcript || "")}" placeholder="点此按 Win+H 系统语音输入，或手动键入你读出的英文…" />
            <button type="button" class="btn btn-xs btn-primary shadow-manual-score-btn" data-idx="${idx}">✦ 用当前 AI 评分</button>
          </div>
          <div class="shadow-fallback-actions">
            <button type="button" class="btn btn-xs btn-saved shadow-self-done-btn" data-idx="${idx}">✓ 听录音对比 · 标记已跟读</button>
            <button type="button" class="btn btn-xs btn-subtle shadow-open-asr-cfg-btn">⚙ 配免费语音转写 Key（硅基流动/Groq）</button>
          </div>
        </div>
      </div>`;
  }
  if (!sh.result) return "";

  const m = sh.result.metrics || {};
  const fb = sh.result.feedback || {};
  const tokensHtml = (m.tokens || [])
    .map((t) => {
      const tip = t.status === "ok" ? "发音清晰" : t.status === "fuzzy" ? `疑似偏音（识别为：${t.heard}）` : "疑似漏读/吞音";
      return `<span class="sh-word ${esc(t.status)}" title="${esc(tip)}">${esc(t.word)}</span>`;
    })
    .join("");

  const issues = (fb.word_issues || []).slice(0, 3);
  const issuesHtml = issues
    .map(
      (w) => `
      <div class="shadow-issue-row">
        <strong>${esc(w.word)}</strong>${w.ipa ? ` <span class="label-muted">${esc(w.ipa)}</span>` : ""}：<span>${esc(w.fix || "")}</span>
      </div>`
    )
    .join("");
  const fluencyText = fb.fluency_tip || fb.rhythm_tip || "";

  return `
    <div class="shadow-diag-card">
      <div class="shadow-diag-head">
        <span class="badge badge-accent">跟读 ${esc(fb.score_100 ?? m.accuracy_pct ?? "-")} / 100</span>
        <span class="label-muted">准确度 ${m.accuracy_pct ?? 0}% · ${m.wpm ? `${m.wpm} WPM` : "流畅度待测"}</span>
      </div>
      ${tokensHtml ? `<div class="shadow-heatmap">${tokensHtml}</div>` : ""}
      ${issuesHtml ? `<div class="shadow-issue-list"><div class="shadow-mini-label">发音要点</div>${issuesHtml}</div>` : ""}
      ${fluencyText ? `<div class="hint-note" style="margin-top:6px;"><strong>流畅度：</strong>${esc(fluencyText)}</div>` : ""}
    </div>`;
}

async function runShadowAiScoring(idx) {
  const p = state.currentPassage;
  const sh = state.shadowScores[idx];
  if (!p || !sh || !sh.transcript) return;
  const sent = p.sentences[idx];
  sh.loading = true;
  sh.error = "";
  renderListenPanel();
  try {
    const res = await api("/api/listen/shadow-score", {
      method: "POST",
      body: JSON.stringify({
        target_sentence: sent.text,
        spoken_transcript: sh.transcript,
        duration_sec: sh.duration_sec || 0,
        asr_confidence: sh.confidence || 0,
        linking_hint: sent.linking || "",
      }),
    });
    sh.loading = false;
    sh.result = res;
    renderListenPanel();
  } catch (err) {
    sh.loading = false;
    sh.error = `发音评分失败：${err.message}`;
    renderListenPanel();
  }
}

async function toggleShadowRecord(idx) {
  if (state.mediaRecorder && state.mediaRecorder.state === "recording") {
    const meta = state.shadowRecMeta;
    if (meta && meta.recognition) {
      try {
        meta.recognition.stop();
      } catch (_) {}
    }
    state.mediaRecorder.stop();
    state.recordingIdx = null;
    renderListenPanel();
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast("当前浏览器/非 HTTPS 链接不支持录音，请在本地或 HTTPS 站点（如 Render）使用。");
    return;
  }
  try {
    stopAudio();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [];
    const { recorder: mr, mimeType: recMime, ext: recExt } = createAdaptiveMediaRecorder(stream);
    const useAiScore = Boolean(state.shadowAiScoreEnabled);
    const asrLang = state.voice.startsWith("en-US") ? "en-US" : "en-GB";
    const meta = {
      startTs: Date.now(),
      transcript: "",
      interim: "",
      confSum: 0,
      confCnt: 0,
      asrError: "",
      fallbackMode: false,
      recognition: null,
      startWatchdog: null,
    };
    state.shadowRecMeta = meta;

    const switchShadowToFallback = (reason) => {
      if (meta.fallbackMode) return;
      meta.fallbackMode = true;
      meta.asrError = reason || "fallback";
      if (meta.startWatchdog) {
        clearTimeout(meta.startWatchdog);
        meta.startWatchdog = null;
      }
      if (meta.recognition) {
        try {
          meta.recognition.onend = null;
          meta.recognition.stop();
        } catch (_) {}
        meta.recognition = null;
      }
      showToast("当前环境已切换为录音转写模式", 2600);
    };

    if (useAiScore) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SR) {
        const rec = new SR();
        rec.lang = asrLang;
        rec.continuous = true;
        rec.interimResults = true;
        let started = false;
        rec.onstart = () => {
          started = true;
          if (meta.startWatchdog) {
            clearTimeout(meta.startWatchdog);
            meta.startWatchdog = null;
          }
        };
        rec.onresult = (ev) => {
          started = true;
          let fin = "";
          let intr = "";
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const alt = ev.results[i][0];
            if (ev.results[i].isFinal) {
              fin += alt.transcript + " ";
              if (alt.confidence > 0) {
                meta.confSum += alt.confidence;
                meta.confCnt += 1;
              }
            } else {
              intr += alt.transcript;
            }
          }
          if (fin.trim()) meta.transcript = (meta.transcript ? meta.transcript + " " : "") + fin.trim();
          meta.interim = intr.trim();
        };
        rec.onerror = (ev) => {
          if (ev.error === "no-speech") return;
          if (ev.error === "network" || ev.error === "service-not-allowed" || ev.error === "service-not-available") {
            switchShadowToFallback(ev.error);
          } else {
            meta.asrError = ev.error;
          }
        };
        try {
          rec.start();
          meta.recognition = rec;
          meta.startWatchdog = setTimeout(() => {
            if (!started && state.recordingIdx === idx) {
              switchShadowToFallback("timeout");
            }
          }, 3500);
        } catch (_) {
          switchShadowToFallback("start-failed");
        }
      } else {
        switchShadowToFallback("unsupported");
      }
    }

    mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    mr.onstop = () => {
      if (meta.startWatchdog) {
        clearTimeout(meta.startWatchdog);
        meta.startWatchdog = null;
      }
      stream.getTracks().forEach((t) => t.stop());
      const durationSec = Math.max(0.5, (Date.now() - meta.startTs) / 1000);
      const audioBlob = new Blob(chunks, { type: recMime || "audio/webm" });
      if (state.recordings[idx]) {
        try { URL.revokeObjectURL(state.recordings[idx]); } catch (_) {}
      }
      state.recordings[idx] = URL.createObjectURL(audioBlob);
      state.recordingIdx = null;

      if (!useAiScore) {
        state.shadowScores[idx] = {
          transcript: "",
          duration_sec: durationSec,
          loading: false,
          result: null,
          selfDone: true,
          error: "",
        };
        renderListenPanel();
        showToast("跟读录音完成，可与原声并排对比回放");
        return;
      }

      // Give Web Speech API a brief moment to flush its final result, then seamlessly fall back to /api/asr
      setTimeout(async () => {
        let finalText = (meta.transcript || meta.interim || "").trim();
        const avgConf = meta.confCnt > 0 ? meta.confSum / meta.confCnt : 0;

        if (!finalText && audioBlob.size > 256) {
          if (!hasBackendAsrCapability()) {
            // Avoid a doomed 404 call to text-only DeepSeek; immediately offer self-eval + Win+H AI scoring
            state.shadowScores[idx] = {
              transcript: "",
              duration_sec: durationSec,
              confidence: 0,
              loading: false,
              result: null,
              needsManualOrSelf: true,
              selfDone: false,
              error: "",
            };
            renderListenPanel();
            showToast("录音已保存！可直接对比原声标记完成，或按 Win+H 语音输入由 DeepSeek 评分", 3800);
            return;
          }
          if (!meta.fallbackMode) {
            showToast("当前环境已切换为录音转写模式", 2400);
          }
          state.shadowScores[idx] = {
            transcript: "",
            duration_sec: durationSec,
            confidence: 0,
            loading: true,
            result: null,
            error: "",
          };
          renderListenPanel();
          try {
            finalText = await uploadAudioForAsr(audioBlob, recMime, recExt, asrLang);
          } catch (err) {
            state.shadowScores[idx] = {
              transcript: "",
              duration_sec: durationSec,
              loading: false,
              result: null,
              needsManualOrSelf: true,
              selfDone: false,
              error: `录音已保存；云端转写未就绪（${err.message}）。你仍可直接对比原声完成，或按 Win+H 语音输入后交由 AI 评分：`,
            };
            renderListenPanel();
            return;
          }
        }

        if (finalText) {
          state.shadowScores[idx] = {
            transcript: finalText,
            duration_sec: durationSec,
            confidence: avgConf,
            loading: true,
            result: null,
            error: "",
          };
          renderListenPanel();
          runShadowAiScoring(idx);
        } else {
          state.shadowScores[idx] = {
            transcript: "",
            duration_sec: durationSec,
            loading: false,
            result: null,
            needsManualOrSelf: true,
            selfDone: false,
            error: "录音已保存；未检测到清晰英文转写结果，可直接对比原声完成，或按 Win+H 输入文本后评分：",
          };
          renderListenPanel();
        }
      }, meta.fallbackMode ? 80 : 420);
    };
    state.mediaRecorder = mr;
    state.recordingIdx = idx;
    mr.start();
    renderListenPanel();
  } catch (err) {
    showToast("无法开启麦克风：" + err.message);
  }
}

/* ==================== STEP 2: Read, Deconstruct & Global Highlight-to-Card ==================== */

const HIGHLIGHT_CONTAINER_SELECTOR = [
  "#readingSheet",
  "#listenSentenceList",
  "#listenQuestionsBox",
  "#vocabGrid",
  "#heroTitle",
  "#writingPromptText",
  "#writingHintText",
  "#sampleRewriteBox",
  "#gradingResult",
  "#submissionHistory",
  "#drillActiveTitle",
  "#drillPassageBox",
  "#drillQuestionsList",
  "#examPromptTip",
  "#examGradingResult",
  "#examHistoryList",
  "#speakingCueCardBox",
  "#speakingVocabDrawer",
  "#speakingChatFeed",
  "#speakingReportBox",
  "#bookReaderContent",
].join(", ");

const HIGHLIGHT_BLOCK_SELECTOR = [
  ".en-sentence",
  ".cloze-passage-body",
  ".para-match-block",
  ".drill-para",
  ".drill-passage-body",
  ".model-para",
  ".rewrite-box",
  ".sample-model-body",
  ".drill-q-stem",
  ".drill-opt-text",
  ".drill-explain-box",
  ".ai-q-quote",
  ".ai-q-text",
  ".fix-item",
  ".upgrade-pair-row",
  ".sp-bubble-text",
  ".cue-card-prompt",
  ".cue-card-bullets li",
  ".vocab-example",
  ".subscore-card",
  ".history-item",
  ".book-para",
].join(", ");

function getHighlightStorageKey() {
  return `nh_hl_records_${state.userSpace || "default"}`;
}

function loadHighlightRecords() {
  try {
    const raw = JSON.parse(localStorage.getItem(getHighlightStorageKey()) || "{}");
    state.highlightRecords = raw && typeof raw === "object" ? raw : {};
  } catch (_) {
    state.highlightRecords = {};
  }
}

function saveHighlightRecords() {
  try {
    const entries = Object.entries(state.highlightRecords || {});
    if (entries.length > 40) {
      entries.sort((a, b) => {
        const ta = (a[1]?.[0]?.savedAt) || 0;
        const tb = (b[1]?.[0]?.savedAt) || 0;
        return tb - ta;
      });
      state.highlightRecords = Object.fromEntries(entries.slice(0, 40));
    }
    localStorage.setItem(getHighlightStorageKey(), JSON.stringify(state.highlightRecords));
  } catch (_) {}
}

function getExamWriteContextKey() {
  const selVal = $("#examPromptSelect")?.value || "custom";
  if (selVal !== "__custom__") {
    return `exam:${state.examMode}:${selVal}`;
  }
  const snippet = ($("#examPromptInput")?.value || "").trim().slice(0, 32);
  return `exam:${state.examMode}:custom:${snippet || "blank"}`;
}

function getSpeakingContextKey() {
  const title = (state.speaking.topicTitle || state.speaking.mode || "session").trim().slice(0, 48);
  return `speaking:${title}`;
}

function splitWordBankEntry(entry) {
  const raw = String(entry || "").trim();
  const m = raw.match(/^([A-Za-z]\s*[).．、])\s*(.+)$/);
  if (m) return { letter: m[1].trim(), word: m[2].trim() };
  return { letter: "", word: raw };
}

function renderSelectableParagraphs(text, paraClass = "model-para", markScopePrefix = "") {
  const raw = String(text || "").trim();
  if (!raw) return "";
  const blocks = raw.split(/\n\n+/).map((b) => b.trim()).filter(Boolean);
  if (!blocks.length) {
    const attr = markScopePrefix ? ` data-mark-scope="${esc(markScopePrefix)}0"` : "";
    return `<p class="${paraClass}"${attr}>${esc(raw)}</p>`;
  }
  return blocks
    .map((b, idx) => {
      const attr = markScopePrefix ? ` data-mark-scope="${esc(markScopePrefix)}${idx}"` : "";
      return `<p class="${paraClass}"${attr}>${esc(b).replace(/\n/g, "<br/>")}</p>`;
    })
    .join("");
}

function recordHighlightInSession(contextKey, trayKey, item) {
  if (!contextKey || !item || !item.front) return;
  const frontClean = String(item.front).trim();
  if (!frontClean) return;
  if (!state.highlightRecords || typeof state.highlightRecords !== "object") {
    state.highlightRecords = {};
  }
  const list = Array.isArray(state.highlightRecords[contextKey])
    ? state.highlightRecords[contextKey].slice()
    : [];
  const lower = frontClean.toLowerCase();
  const filtered = list.filter((x) => (x.front || "").toLowerCase() !== lower);
  filtered.unshift({
    front: frontClean,
    phonetic: item.phonetic || "",
    back: item.back || "",
    context_sentence: item.context_sentence || "",
    tag: item.tag || "Highlight",
    savedAt: Date.now(),
  });
  state.highlightRecords[contextKey] = filtered.slice(0, 30);
  saveHighlightRecords();
  if (trayKey) renderHighlightTray(trayKey, contextKey);
  if (trayKey === "drill" && state.drill.submitted && typeof renderDrillCircledTray === "function") {
    const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
    if (item) renderDrillCircledTray(item);
  }
}

function renderHighlightTray(trayKey, contextKey) {
  const trays = $$(`[data-hl-tray="${trayKey}"]`);
  if (!trays.length) return;
  const items = (state.highlightRecords && contextKey && state.highlightRecords[contextKey]) || [];
  trays.forEach((tray) => {
    if (!items.length) {
      tray.classList.add("hidden");
      tray.innerHTML = "";
      return;
    }
    tray.classList.remove("hidden");
    const chipsHtml = items
      .map((it, idx) => {
        const firstLine = String(it.back || "").split(/\n|｜/)[0].trim();
        const shortZh = firstLine.length > 18 ? firstLine.slice(0, 18) + "…" : firstLine;
        const tip = `${it.front}${it.phonetic ? " " + it.phonetic : ""}\n${it.back || ""}`.trim();
        return `
          <button type="button" class="hl-chip" data-hl-idx="${idx}" title="${esc(tip)}">
            <span class="hl-chip-word">${esc(it.front)}</span>
            ${shortZh ? `<span class="hl-chip-zh">${esc(shortZh)}</span>` : ""}
          </button>`;
      })
      .join("");
    tray.innerHTML = `
      <div class="hl-tray-head">
        <span>📌 本篇已划词记录（${items.length}）<span class="hl-tray-sub">点击词条可听发音与释义</span></span>
        <button type="button" class="hl-tray-go">去卡片复习 →</button>
      </div>
      <div class="hl-tray-chips">${chipsHtml}</div>`;
    tray.querySelector(".hl-tray-go")?.addEventListener("click", () => setMainView("cards"));
    tray.querySelectorAll(".hl-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const it = items[Number(btn.dataset.hlIdx)];
        if (!it) return;
        speakText(it.front);
        const firstLine = String(it.back || "").split("\n")[0].trim();
        showToast(`${it.front}${it.phonetic ? " " + it.phonetic : ""}${firstLine ? " · " + firstLine : ""}`, 3600);
      });
    });
  });
}

function hideSelectionPopover() {
  const pop = $("#selectionPopover");
  if (!pop) return;
  pop.classList.add("hidden");
  pop.classList.add("compact-bar");
  $("#popLookupBar")?.classList.remove("hidden");
  $("#popAnnotateBar")?.classList.add("hidden");
  $("#popRemoveMarkBtn")?.classList.add("hidden");
  $("#popLemmaTag")?.classList.add("hidden");
  if ($("#popCognatesArea")) {
    $("#popCognatesArea").classList.add("hidden");
    $("#popCognatesArea").innerHTML = "";
  }
  $("#popDetailArea")?.classList.add("hidden");
  $("#popDictBtn")?.classList.remove("active");
  $("#popAiBtn")?.classList.remove("active");
  state.pendingDrillMark = null;
  state.activePopoverMarkId = "";
}

function findLocalVocabMatch(selectedText) {
  const p = state.currentPassage;
  if (!p || !p.vocab) return null;
  const target = selectedText.toLowerCase().trim();
  for (const v of p.vocab) {
    const term = (v.term || "").toLowerCase().trim();
    if (!term) continue;
    if (term === target || term.includes(target) || target.includes(term)) {
      return {
        front: v.term,
        phonetic: v.phonetic || "",
        back: `${v.pos ? v.pos + " " : ""}${v.meaning}${v.academic_note ? "｜" + v.academic_note : ""}`,
        tag: v.level || "Academic",
        context_sentence: v.example || state.selectedHighlight.context,
      };
    }
  }
  return null;
}

function cleanSelectedExpression(raw) {
  let s = String(raw || "").replace(/\s+/g, " ").trim();
  // Strip accidental blank numbers or option prefixes like "[26]", "A)", "✓", "→"
  s = s.replace(/^(?:\[\d+\]\s*|[A-Za-z][).．、]\s*|[✓✗•·→]+\s*)+/, "");
  s = s.replace(/(?:\s*\[?\d+\]?|\s*[✓✗→]+)+$/, "");
  s = s.replace(/^["'“”‘’()[\]{}.,;:!?—–-]+|["'“”‘’()[\]{}.,;:!?—–-]+$/g, "").trim();
  return s;
}

function extractSentenceAroundOffset(fullText, offset, matchLen) {
  const text = String(fullText || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const safeOffset = Math.max(0, Math.min(text.length, offset));
  let start = 0;
  for (let i = safeOffset - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === "\n") {
      start = i + 1;
      break;
    }
    if ((ch === "." || ch === "!" || ch === "?") && (i + 1 >= text.length || /\s/.test(text[i + 1]))) {
      // Avoid splitting decimal numbers like 3.5 or 7.5
      if (ch === "." && i > 0 && /\d/.test(text[i - 1]) && i + 1 < text.length && /\d/.test(text[i + 1])) {
        continue;
      }
      start = i + 1;
      break;
    }
  }
  let end = text.length;
  for (let i = safeOffset + Math.max(1, matchLen); i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") {
      end = i;
      break;
    }
    if ((ch === "." || ch === "!" || ch === "?") && (i + 1 >= text.length || /\s/.test(text[i + 1]))) {
      if (ch === "." && i > 0 && /\d/.test(text[i - 1]) && i + 1 < text.length && /\d/.test(text[i + 1])) {
        continue;
      }
      end = i + 1;
      break;
    }
  }
  let sentence = text.slice(start, end).trim();
  sentence = sentence.replace(/^\[[A-P]\]\s*/, "").replace(/\[\d+\]\s*/g, "").trim();
  if (sentence.length > 280) {
    const rel = Math.max(0, safeOffset - start);
    const winStart = Math.max(0, rel - 110);
    sentence = sentence.slice(winStart, winStart + 260).trim();
  }
  return sentence;
}

function extractContextSentenceFromRange(range, allowedContainer, cleanedText) {
  const startNode = range.startContainer;
  const startEl = startNode.nodeType === 1 ? startNode : startNode.parentElement;

  // Special case: highlighting a candidate word inside banked cloze word bank
  if (startEl && startEl.closest(".word-bank-chip")) {
    const passageBody = allowedContainer.querySelector(".cloze-passage-body");
    if (passageBody) {
      const pText = (passageBody.textContent || "").replace(/\s+/g, " ");
      const idx = pText.toLowerCase().indexOf(cleanedText.toLowerCase());
      if (idx !== -1) {
        return extractSentenceAroundOffset(pText, idx, cleanedText.length);
      }
    }
    return "";
  }

  const blockEl = (startEl && startEl.closest(HIGHLIGHT_BLOCK_SELECTOR)) || allowedContainer;
  if (!blockEl) return "";

  try {
    const preRange = document.createRange();
    preRange.selectNodeContents(blockEl);
    preRange.setEnd(range.startContainer, range.startOffset);
    const rawBefore = preRange.toString().replace(/\s+/g, " ");
    const fullText = (blockEl.textContent || "").replace(/\s+/g, " ");
    return extractSentenceAroundOffset(fullText, rawBefore.length, cleanedText.length);
  } catch (_) {
    const full = (blockEl.textContent || "").replace(/\s+/g, " ").trim();
    const idx = full.toLowerCase().indexOf(cleanedText.toLowerCase());
    if (idx !== -1) return extractSentenceAroundOffset(full, idx, cleanedText.length);
    return full.slice(0, 260);
  }
}

function getHighlightContextMeta(allowedContainer) {
  const id = allowedContainer ? allowedContainer.id : "";
  if (id === "bookReaderContent" || state.books.readingOpen) {
    const b = state.books.activeBook;
    const bTitle = (b && b.title ? b.title : "English Book").trim();
    const shortTitle = bTitle.length > 24 ? bTitle.slice(0, 24) + "…" : bTitle;
    return {
      contextKey: `book:${b ? b.id : "active"}:ch${state.books.activeChapterIndex}`,
      trayKey: "book_reader",
      defaultTag: `📖 ${shortTitle}`,
      discipline: `English Literature · ${bTitle}`,
      passageId: b ? `book:${b.id}:ch${state.books.activeChapterIndex}` : "",
      bookTitle: bTitle,
    };
  }
  if (state.examStudioOpen) {
    if (state.examMode === "exam_drill") {
      const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
      const examLabel = (item?.exam || state.drill.examFilter) === "ielts" ? "IELTS" : "CET-6";
      const secLabel = item?.section_code || (item?.skill === "listening" ? "Listening" : "Reading");
      return {
        contextKey: item ? `drill:${item.id}` : "drill:active",
        trayKey: "drill",
        defaultTag: examLabel,
        discipline: `${examLabel} ${secLabel}`,
        passageId: "",
      };
    }
    if (state.examMode === "ielts_speaking") {
      return {
        contextKey: getSpeakingContextKey(),
        trayKey: id === "speakingReportBox" ? "speaking_report" : "speaking",
        defaultTag: "IELTS Speaking",
        discipline: "IELTS Speaking",
        passageId: "",
      };
    }
    const modeMap = {
      ielts_writing: { tag: "IELTS Writing", disc: "IELTS Academic Writing" },
      cet6_translation: { tag: "CET-6 Trans", disc: "CET-6 Paragraph Translation" },
      cet6_writing: { tag: "CET-6 Writing", disc: "CET-6 Essay Writing" },
    };
    const m = modeMap[state.examMode] || { tag: "Highlight", disc: "Academic Writing" };
    return {
      contextKey: getExamWriteContextKey(),
      trayKey: "exam_write",
      defaultTag: m.tag,
      discipline: m.disc,
      passageId: "",
    };
  }

  const p = state.currentPassage;
  const pid = p ? p.id : "current";
  const catMap = { ielts: "IELTS", cet6: "CET-6", academic: "Academic" };
  const baseTag = p ? (catMap[p.category] || "Highlight") : "Highlight";
  const disc = p ? (p.discipline_label || p.discipline || "General Academic") : "General Academic";

  if (id === "listenSentenceList") {
    return { contextKey: `passage:${pid}:listen`, trayKey: "daily_listen", defaultTag: baseTag, discipline: disc, passageId: p ? p.id : "" };
  }
  if (id === "sampleRewriteBox" || id === "writingPromptText" || id === "writingHintText") {
    return { contextKey: `passage:${pid}:sample`, trayKey: "daily_sample", defaultTag: "微输出改写", discipline: disc, passageId: p ? p.id : "" };
  }
  if (id === "gradingResult" || id === "submissionHistory") {
    return { contextKey: `passage:${pid}:write`, trayKey: "daily_write", defaultTag: "微输出改写", discipline: disc, passageId: p ? p.id : "" };
  }
  return { contextKey: `passage:${pid}:read`, trayKey: "daily_read", defaultTag: baseTag, discipline: disc, passageId: p ? p.id : "" };
}

function resolveHighlightContainer(sel, range) {
  const toEl = (node) => (node ? (node.nodeType === 1 ? node : node.parentElement) : null);
  const anchorEl = toEl(sel.anchorNode);
  const focusEl = toEl(sel.focusNode);
  const commonEl = toEl(range.commonAncestorContainer);
  const candidates = [anchorEl, focusEl, commonEl].filter(Boolean);
  if (!candidates.length) return null;
  for (const c of candidates) {
    if (c.closest("#selectionPopover") || c.closest(".modal-card")) return null;
    if (c.closest("input, textarea, select")) return null;
    if (c.closest(".blind-mask, .blind-masked")) return null;
  }
  for (const c of candidates) {
    const matched = c.closest(HIGHLIGHT_CONTAINER_SELECTOR);
    if (matched) {
      // Do not trigger highlight lookup while user is still answering a drill (unlocks after submission)
      if (
        state.examStudioOpen &&
        state.examMode === "exam_drill" &&
        !state.drill.submitted &&
        ["drillPassageBox", "drillQuestionsList", "drillActiveTitle"].includes(matched.id)
      ) {
        return null;
      }
      // Pause prompt-tip highlight while user is actively drafting a writing/translation answer before grading
      if (
        state.examStudioOpen &&
        matched.id === "examPromptTip" &&
        $("#examGradingResult")?.classList.contains("hidden")
      ) {
        return null;
      }
      // Pause Step 03 writing prompt highlight before submission (model sample & grading result remain open)
      if (
        !state.examStudioOpen &&
        ["writingPromptText", "writingHintText"].includes(matched.id) &&
        $("#gradingResult")?.classList.contains("hidden")
      ) {
        return null;
      }
      return matched;
    }
  }
  return null;
}

function openSelectionPopoverAt({ text, contextSentence, meta, rect, allowLocalVocab, activeMarkId = "" }) {
  const reqId = (state.selectedHighlight.reqId || 0) + 1;
  state.pendingDrillMark = null;
  state.activePopoverMarkId = activeMarkId || "";
  state.selectedHighlight = {
    text,
    context: contextSentence,
    defaultTag: meta.defaultTag,
    contextKey: meta.contextKey,
    trayKey: meta.trayKey,
    discipline: meta.discipline,
    passageId: meta.passageId,
    allowLocalVocab: Boolean(allowLocalVocab),
    activeMode: "",
    draft: null,
    reqId,
  };

  const pop = $("#selectionPopover");
  const isMobile = window.innerWidth <= 640;
  pop.classList.add("compact-bar");
  $("#popLookupBar")?.classList.remove("hidden");
  $("#popAnnotateBar")?.classList.add("hidden");
  $("#popRemoveMarkBtn")?.classList.toggle("hidden", !state.activePopoverMarkId);
  $("#popDetailArea")?.classList.add("hidden");
  $("#popDictBtn")?.classList.remove("active");
  $("#popAiBtn")?.classList.remove("active");

  if (isMobile) {
    pop.classList.remove("below");
    pop.style.left = "";
    pop.style.top = "";
  } else {
    const halfW = Math.min(196, Math.floor(window.innerWidth * 0.46));
    const centerX = Math.max(halfW + 8, Math.min(window.innerWidth - halfW - 8, rect.left + rect.width / 2));
    const showBelow = rect.top < 150;
    pop.classList.toggle("below", showBelow);
    pop.style.left = `${centerX}px`;
    const rawTop = showBelow ? rect.bottom : rect.top;
    const clampedTop = showBelow
      ? Math.min(window.innerHeight - 120, Math.max(20, rawTop))
      : Math.max(120, Math.min(window.innerHeight - 24, rawTop));
    pop.style.top = `${clampedTop}px`;
  }

  if ($("#popQuickTerm")) $("#popQuickTerm").textContent = text;
  if ($("#popTermText")) $("#popTermText").textContent = text;
  if ($("#popLemmaTag")) {
    $("#popLemmaTag").textContent = "";
    $("#popLemmaTag").classList.add("hidden");
  }
  if ($("#popCognatesArea")) {
    $("#popCognatesArea").innerHTML = "";
    $("#popCognatesArea").classList.add("hidden");
  }
  if ($("#popPhoneticText")) $("#popPhoneticText").textContent = "";
  const quickSaveBtn = $("#popQuickSaveBtn");
  if (quickSaveBtn) {
    quickSaveBtn.textContent = "＋ 存卡";
    quickSaveBtn.disabled = false;
  }
  const saveBtn = $("#popSaveCardBtn");
  if (saveBtn) {
    saveBtn.textContent = "＋ 确认存入复习卡";
    saveBtn.disabled = false;
  }
  pop.classList.remove("hidden");
}

async function triggerSelectionLookup(mode) {
  const hl = state.selectedHighlight;
  if (!hl || !hl.text) return;
  const reqId = (hl.reqId || 0) + 1;
  hl.reqId = reqId;
  hl.activeMode = mode;

  const pop = $("#selectionPopover");
  const detailArea = $("#popDetailArea");
  const bodyEl = $("#popMeaningBody");
  const saveBtn = $("#popSaveCardBtn");
  pop.classList.remove("compact-bar");
  detailArea?.classList.remove("hidden");
  $("#popDictBtn")?.classList.toggle("active", mode === "dict");
  $("#popAiBtn")?.classList.toggle("active", mode === "ai");

  // Re-clamp vertical position on desktop so expanded card stays inside viewport
  if (window.innerWidth > 640 && pop.style.top) {
    const curTop = parseFloat(pop.style.top) || 200;
    const isBelow = pop.classList.contains("below");
    if (isBelow && curTop > window.innerHeight - 240) {
      pop.style.top = `${Math.max(40, window.innerHeight - 240)}px`;
    } else if (!isBelow && curTop < 250) {
      pop.style.top = `${Math.min(window.innerHeight - 40, 250)}px`;
    }
  }

  $("#popTermText").textContent = hl.text;
  if ($("#popLemmaTag")) {
    $("#popLemmaTag").textContent = "";
    $("#popLemmaTag").classList.add("hidden");
  }
  if ($("#popCognatesArea")) {
    $("#popCognatesArea").innerHTML = "";
    $("#popCognatesArea").classList.add("hidden");
  }
  $("#popPhoneticText").textContent = "";
  saveBtn.textContent = "＋ 确认存入复习卡";

  // Mode "dict": check 0ms local passage vocab first (zero network, zero AI quota)
  if (mode === "dict" && hl.allowLocalVocab) {
    const localMatch = findLocalVocabMatch(hl.text);
    if (localMatch) {
      hl.draft = {
        ...localMatch,
        tag: localMatch.tag || hl.defaultTag || "Highlight",
        dict_source: "本文精读词汇",
      };
      $("#popTermText").textContent = hl.draft.front;
      $("#popPhoneticText").textContent = `${hl.draft.phonetic || ""} · 📖 本文精读词汇`.replace(/^\s*·\s*/, "");
      bodyEl.classList.remove("loading");
      bodyEl.textContent = hl.draft.back;
      saveBtn.disabled = false;
      return;
    }
  }

  bodyEl.classList.add("loading");
  bodyEl.textContent =
    mode === "dict"
      ? "正在检索免费权威英汉词典（不消耗 AI 额度）…"
      : "正在调用 AI 结合所在原句深度解析…";
  saveBtn.disabled = true;

  try {
    const res = await api("/api/cards/explain", {
      method: "POST",
      body: JSON.stringify({
        expression: hl.text,
        context_sentence: hl.context,
        discipline: hl.discipline || "General Academic",
        mode,
      }),
    });
    if (state.selectedHighlight.reqId !== reqId) return;
    const d = res.draft || {};
    const genericTags = new Set(["", "Vocabulary", "Highlight"]);
    const resolvedTag =
      d.tag && !genericTags.has(d.tag)
        ? d.tag
        : hl.defaultTag || d.tag || "Highlight";
    const cognates = Array.isArray(d.cognates) ? d.cognates : [];
    const wordRoot = String(d.word_root || "").trim();
    const originalForm = String(d.original_form || "").trim();
    const frontResolved = String(d.front || hl.text).trim();
    const cognateSummary = cognates.length
      ? "【同根词】" + cognates.map((c) => `${c.word}${c.pos ? ` (${c.pos})` : ""} ${c.zh}`).join("；")
      : "";
    const backDisplay = String(d.back || "").trim();
    const backForCard = [backDisplay, wordRoot ? `【词根】${wordRoot}` : "", cognateSummary]
      .filter(Boolean)
      .join("\n");

    state.selectedHighlight.draft = {
      front: frontResolved,
      original_form: originalForm,
      phonetic: d.phonetic || "",
      back: backForCard || backDisplay,
      back_display: backDisplay,
      word_root: wordRoot,
      cognates,
      tag: resolvedTag,
      context_sentence: d.context_sentence || hl.context,
      dict_source: d.dict_source || (mode === "ai" ? "AI 语境深析" : "免费词典"),
      fallback: Boolean(res.fallback),
    };
    $("#popTermText").textContent = frontResolved;
    const isLemmatized = Boolean(originalForm && originalForm.toLowerCase() !== frontResolved.toLowerCase());
    if ($("#popQuickTerm")) {
      $("#popQuickTerm").textContent = isLemmatized ? `${frontResolved} ← ${originalForm}` : frontResolved;
    }
    if ($("#popLemmaTag")) {
      $("#popLemmaTag").textContent = isLemmatized ? `原型 ← 原文 ${originalForm}` : "";
      $("#popLemmaTag").classList.toggle("hidden", !isLemmatized);
    }
    const phText = state.selectedHighlight.draft.phonetic || "";
    const badgeIcon = res.ai_used ? "✦" : "📖";
    const srcText = state.selectedHighlight.draft.dict_source
      ? `${badgeIcon} ${state.selectedHighlight.draft.dict_source}`
      : "";
    $("#popPhoneticText").textContent = [phText, srcText].filter(Boolean).join(" · ");
    bodyEl.classList.remove("loading");
    bodyEl.textContent = backDisplay || "已识别表达，点击下方可存入复习卡";

    const cogArea = $("#popCognatesArea");
    if (cogArea) {
      if (wordRoot || cognates.length) {
        const rootHtml = wordRoot
          ? `<div class="pop-word-root"><strong>🌱 词根：</strong>${esc(wordRoot)}</div>`
          : "";
        const chipsHtml = cognates.length
          ? `<div><div class="pop-word-root" style="margin-bottom:4px;"><strong>🔗 同根词举一反三</strong>（点击听读）</div><div class="pop-cognate-list">${cognates
              .map(
                (c, ci) =>
                  `<button type="button" class="pop-cognate-chip" data-cog-idx="${ci}" title="点击朗读 ${esc(c.word)}"><span class="pop-cognate-word">${esc(c.word)}</span>${c.pos ? `<span class="pop-cognate-pos">${esc(c.pos)}</span>` : ""}<span class="pop-cognate-zh">${esc(c.zh)}</span></button>`
              )
              .join("")}</div></div>`
          : "";
        cogArea.innerHTML = rootHtml + chipsHtml;
        cogArea.classList.remove("hidden");
        cogArea.querySelectorAll("[data-cog-idx]").forEach((btn) => {
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const c = cognates[Number(btn.dataset.cogIdx)];
            if (c && c.word) {
              speakText(c.word);
              showToast(`${c.word}${c.pos ? ` (${c.pos})` : ""}：${c.zh}`, 2800);
            }
          });
        });
      } else {
        cogArea.innerHTML = "";
        cogArea.classList.add("hidden");
      }
    }
    saveBtn.disabled = Boolean(res.fallback && !state.selectedHighlight.draft.back);
  } catch (err) {
    if (state.selectedHighlight.reqId !== reqId) return;
    bodyEl.classList.remove("loading");
    bodyEl.textContent = `暂未查到释义（${err.message}），可点击「编辑后入卡」手动记录`;
    saveBtn.disabled = true;
  }
}

async function handleQuickSaveFromBar() {
  const hl = state.selectedHighlight;
  if (!hl || !hl.text) return;
  const quickBtn = $("#popQuickSaveBtn");

  // 1. Reuse existing draft or 0ms local vocab if ready
  let draft = hl.draft && hl.draft.back && !hl.draft.fallback ? hl.draft : null;
  if (!draft && hl.allowLocalVocab) {
    const localMatch = findLocalVocabMatch(hl.text);
    if (localMatch && localMatch.back) {
      draft = {
        ...localMatch,
        tag: localMatch.tag || hl.defaultTag || "Highlight",
      };
      hl.draft = draft;
    }
  }

  // 2. Otherwise fetch zero-AI-quota free dictionary definition first
  if (!draft) {
    if (quickBtn) {
      quickBtn.disabled = true;
      quickBtn.textContent = "查词中…";
    }
    try {
      const res = await api("/api/cards/explain", {
        method: "POST",
        body: JSON.stringify({
          expression: hl.text,
          context_sentence: hl.context,
          discipline: hl.discipline || "General Academic",
          mode: "dict",
        }),
      });
      const d = res.draft || {};
      if (d.back && !res.fallback) {
        const genericTags = new Set(["", "Vocabulary", "Highlight"]);
        draft = {
          front: d.front || hl.text,
          phonetic: d.phonetic || "",
          back: d.back,
          tag: d.tag && !genericTags.has(d.tag) ? d.tag : hl.defaultTag || d.tag || "Highlight",
          context_sentence: d.context_sentence || hl.context,
        };
        hl.draft = draft;
      }
    } catch (_) {
      // Fall through to manual edit modal
    } finally {
      if (quickBtn) {
        quickBtn.disabled = false;
        quickBtn.textContent = "＋ 存卡";
      }
    }
  }

  if (!draft || !draft.back) {
    $("#popEditCardBtn")?.click();
    return;
  }

  const cardPayload = {
    front: draft.front || hl.text,
    back: draft.back,
    phonetic: draft.phonetic || "",
    context_sentence: draft.context_sentence || hl.context,
    tag: draft.tag || hl.defaultTag || "Highlight",
    passage_id: hl.passageId || "",
  };
  const ok = await quickAddCard(cardPayload);
  if (!ok) return;
  recordHighlightInSession(hl.contextKey, hl.trayKey, cardPayload);
  if (quickBtn) {
    quickBtn.textContent = "✓ 已存卡";
    quickBtn.disabled = true;
  }
  if ($("#popSaveCardBtn")) {
    $("#popSaveCardBtn").textContent = "✓ 已存入复习卡";
    $("#popSaveCardBtn").disabled = true;
  }
  setTimeout(() => {
    hideSelectionPopover();
    if (window.getSelection) window.getSelection().removeAllRanges();
  }, 600);
}

async function handleReadingSelection(evt = null) {
  if (state.cardsStudioOpen) return;

  // Support mouse-selecting English words/phrases in the exam writing prompt textarea ONLY after grading is submitted
  const promptTa = $("#examPromptInput");
  if (
    state.examStudioOpen &&
    !$("#examGradingResult")?.classList.contains("hidden") &&
    promptTa &&
    document.activeElement === promptTa &&
    evt &&
    evt.type === "mouseup" &&
    !evt.ctrlKey &&
    !evt.metaKey
  ) {
    const sStart = promptTa.selectionStart ?? 0;
    const sEnd = promptTa.selectionEnd ?? 0;
    if (sEnd > sStart && sEnd - sStart <= 80) {
      const text = cleanSelectedExpression(promptTa.value.slice(sStart, sEnd));
      if (text.length >= 2 && /[A-Za-z]{2}/.test(text)) {
        const contextSentence = extractSentenceAroundOffset(promptTa.value, sStart, sEnd - sStart);
        const meta = getHighlightContextMeta(promptTa);
        const px = evt.clientX || state.lastPointerPos.x || window.innerWidth / 2;
        const py = evt.clientY || state.lastPointerPos.y || 240;
        await openSelectionPopoverAt({
          text,
          contextSentence,
          meta,
          rect: { left: px, top: py - 10, bottom: py + 12, width: 1, height: 22 },
          allowLocalVocab: false,
        });
        return;
      }
    }
  }

  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);

  // Pre-submit Drill Annotation Mode: underline evidence or circle unknown words (zero dictionary/AI leak)
  if (
    state.examStudioOpen &&
    state.examMode === "exam_drill" &&
    state.drill.activeId &&
    !state.drill.submitted
  ) {
    if (state.drillAnnotateEnabled && typeof tryOpenDrillAnnotatePopover === "function") {
      tryOpenDrillAnnotatePopover(sel, range);
    }
    return;
  }

  const allowedContainer = resolveHighlightContainer(sel, range);
  if (!allowedContainer) return;

  const text = cleanSelectedExpression(sel.toString());
  // Require at least 2 English letters so highlighting Chinese UI labels won't pop up
  if (text.length < 2 || text.length > 260 || !/[A-Za-z]{2}/.test(text)) {
    hideSelectionPopover();
    return;
  }

  const rect = range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return;

  const rawContextSentence = extractContextSentenceFromRange(range, allowedContainer, text);
  const meta = getHighlightContextMeta(allowedContainer);
  const contextSentence =
    meta.bookTitle && rawContextSentence && !rawContextSentence.includes(meta.bookTitle)
      ? `《${meta.bookTitle}》 ${rawContextSentence}`
      : rawContextSentence;
  const allowLocalVocab =
    !state.examStudioOpen &&
    !state.books.readingOpen &&
    ["readingSheet", "listenSentenceList", "vocabGrid", "heroTitle"].includes(allowedContainer.id);

  await openSelectionPopoverAt({
    text,
    contextSentence,
    meta,
    rect,
    allowLocalVocab,
  });
}

function renderReadPanel() {
  const p = state.currentPassage;
  if (!p) return;

  const reparseBtn = $("#reparsePassageBtn");
  if (reparseBtn) {
    const hasOfflinePlaceholder = (p.sentences || []).some(
      (s) =>
        !s.zh ||
        String(s.zh).includes("离线导入") ||
        String(s.zh).includes("暂未生成译文") ||
        String(s.core || "").includes("一键 AI 解析")
    );
    const showReparse = Boolean(p.is_custom || hasOfflinePlaceholder);
    reparseBtn.classList.toggle("hidden", !showReparse);
    reparseBtn.textContent = hasOfflinePlaceholder ? "✦ 一键 AI 解析全篇" : "✦ 重新 AI 拆解全篇";
  }

  $("#readingSheet").innerHTML = p.sentences
    .map((s, idx) => {
      const expanded = state.expandedSentenceIdx === idx;
      return `
        <div class="read-sentence-block ${expanded ? "expanded" : ""}" data-ridx="${idx}">
          <div class="en-sentence">${esc(s.text)}</div>
          ${state.showAllZh && !expanded ? `<div class="read-zh-inline">${esc(s.zh || "")}</div>` : ""}
          ${
            expanded
              ? `<div class="deconstruct-drawer" onclick="event.stopPropagation()">
                  <div class="deconstruct-row"><strong>译文：</strong>${esc(s.zh || "")}</div>
                  <div class="deconstruct-row"><strong>主干：</strong>${esc(s.core || "")}</div>
                  <div class="deconstruct-row"><strong>结构：</strong>${esc(s.grammar || "")}</div>
                  <div class="deconstruct-row"><strong>连读：</strong>${esc(s.linking || "")}</div>
                  <div class="deconstruct-actions">
                    <button class="btn btn-xs btn-subtle read-play-btn" data-idx="${idx}">🔊 听本句</button>
                    <button class="btn btn-xs btn-subtle save-sent-card-btn" data-idx="${idx}">＋ 存整句为卡</button>
                    <button class="btn btn-xs btn-warm ai-deconstruct-btn" data-idx="${idx}">✦ AI 深度拆解</button>
                  </div>
                </div>`
              : ""
          }
        </div>`;
    })
    .join("");

  $$(".read-sentence-block").forEach((el) => {
    el.addEventListener("click", () => {
      // Do not toggle collapse/expand if the user is highlighting text!
      const selText = window.getSelection ? window.getSelection().toString().trim() : "";
      if (selText.length > 0) return;
      const idx = Number(el.dataset.ridx);
      state.expandedSentenceIdx = state.expandedSentenceIdx === idx ? -1 : idx;
      renderReadPanel();
    });
  });

  $$(".read-play-btn").forEach((btn) =>
    btn.addEventListener("click", () => speakText(p.sentences[Number(btn.dataset.idx)].text))
  );
  $$(".save-sent-card-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const s = p.sentences[Number(btn.dataset.idx)];
      await quickAddCard({
        front: s.text,
        back: `${s.zh || ""}\n【主干】${s.core || ""}`,
        context_sentence: s.grammar || "",
        tag: "Sentence",
        passage_id: p.id,
      });
    });
  });
  $$(".ai-deconstruct-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.dataset.idx);
      btn.disabled = true;
      btn.textContent = "拆解中…";
      try {
        const res = await api(`/api/passages/${p.id}/deconstruct`, {
          method: "POST",
          body: JSON.stringify({
            sentence_idx: idx,
            sentence_text: p.sentences[idx].text,
            discipline: p.discipline_label || p.discipline,
          }),
        });
        if (res.sentence) {
          p.sentences[idx] = res.sentence;
          renderReadPanel();
          showToast("AI 深度拆解已更新并保存");
        }
      } catch (err) {
        showToast(err.message, 4000);
        btn.disabled = false;
        btn.textContent = "✦ AI 深度拆解";
      }
    });
  });

  const vocab = p.vocab || [];
  $("#vocabGrid").innerHTML = vocab.length
    ? vocab
        .map(
          (v, vIdx) => `
          <div class="vocab-card">
            <div class="vocab-head">
              <div>
                <span class="vocab-term">${esc(v.term)}</span>
                <span class="vocab-phonetic">${esc(v.phonetic || "")}</span>
                <span class="badge">${esc(v.level || "Academic")}</span>
              </div>
              <div style="display:flex;gap:5px;">
                <button class="btn btn-xs btn-subtle vocab-play-btn" data-vidx="${vIdx}" title="听发音">🔊</button>
                <button class="btn btn-xs btn-warm vocab-save-btn" data-vidx="${vIdx}">＋ 入卡</button>
              </div>
            </div>
            <div class="vocab-meaning"><strong>${esc(v.pos || "")}</strong> ${esc(v.meaning)}</div>
            ${v.example ? `<div class="vocab-example">${esc(v.example)}</div>` : ""}
            ${v.academic_note ? `<div class="vocab-note">✦ ${esc(v.academic_note)}</div>` : ""}
          </div>`
        )
        .join("")
    : `<div class="hint-note">可直接在上方正文中划选任意好词或好句呼出入卡菜单。</div>`;

  $$(".vocab-play-btn").forEach((btn) =>
    btn.addEventListener("click", () => speakText(vocab[Number(btn.dataset.vidx)].term))
  );
  $$(".vocab-save-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const v = vocab[Number(btn.dataset.vidx)];
      await quickAddCard({
        front: v.term,
        back: `${v.pos ? v.pos + " " : ""}${v.meaning}${v.academic_note ? "｜" + v.academic_note : ""}`,
        phonetic: v.phonetic || "",
        context_sentence: v.example || "",
        tag: v.level || "Academic",
        passage_id: p.id,
      });
    });
  });
  renderHighlightTray("daily_read", `passage:${p.id}:read`);
}

async function quickAddCard(payload) {
  try {
    const res = await api("/api/cards", { method: "POST", body: JSON.stringify(payload) });
    updateTopStats(res.stats);
    if (!state.examStudioOpen && !state.cardsStudioOpen) dismissContextTip("reading");
    completeStarterTask("card");
    scheduleSilentCloudSync();
    showToast(`已收入复习卡：${payload.front.slice(0, 30)}`);
    return true;
  } catch (err) {
    showToast("入卡失败：" + err.message);
    return false;
  }
}

/* ==================== STEP 3: Refine & Output ==================== */

function renderWritePanel() {
  const p = state.currentPassage;
  if (!p) return;
  state.savedUpgradeKeys = new Set();
  $("#writingPromptText").textContent = p.writing_prompt || "";
  $("#writingHintText").textContent = p.writing_hint ? `建议尝试融入：${p.writing_hint}` : "";
  const sampleText = p.sample_rewrite || "（可提交你的输出让 AI 生成三档改写示范）";
  $("#sampleRewriteBox").innerHTML = `
    <div class="hl-inline-head" style="margin-bottom:6px;">
      <span class="hl-inline-badge">✦ 范文支持直接划词查词与入卡</span>
    </div>
    <div class="sample-model-body">${renderSelectableParagraphs(sampleText, "model-para")}</div>
    <div class="session-highlight-tray hidden" data-hl-tray="daily_sample"></div>`;
  $("#sampleRewriteBox").classList.add("hidden");
  renderHighlightTray("daily_sample", `passage:${p.id}:sample`);
  $("#writingInput").value = "";
  $("#wordCounter").textContent = "0 词";
  $("#gradingResult").classList.add("hidden");
  renderSubmissionHistory(p.submissions || []);
}

function getStructuredUpgradePairs(feedback) {
  const raw = Array.isArray(feedback?.upgrade_pairs) ? feedback.upgrade_pairs : [];
  const clean = raw
    .filter((p) => p && p.original_chinglish && p.upgraded_expr)
    .map((p) => ({
      original_chinglish: String(p.original_chinglish).trim(),
      upgraded_expr: String(p.upgraded_expr).trim(),
      explanation: String(p.explanation || "").trim(),
      context_sentence: String(p.context_sentence || "").trim(),
    }));
  if (clean.length) return clean;
  // Graceful compatibility for legacy grading history saved before upgrade_pairs existed
  const fixes = Array.isArray(feedback?.chinglish_fixes) ? feedback.chinglish_fixes : [];
  return fixes
    .filter((f) => f && f.original && f.improved)
    .slice(0, 4)
    .map((f) => ({
      original_chinglish: String(f.original).trim(),
      upgraded_expr: String(f.improved).trim(),
      explanation: String(f.reason || "").trim(),
      context_sentence: String(feedback?.rewrites?.ielts || feedback?.rewrites?.natural || "").trim(),
    }));
}

function renderGradingResult(feedback) {
  if (state.lastGrading !== feedback) {
    state.savedUpgradeKeys = new Set();
  }
  state.lastGrading = feedback;
  const el = $("#gradingResult");
  el.classList.remove("hidden");

  const fixesHtml = (feedback.chinglish_fixes || [])
    .map(
      (f) => `
      <div class="fix-item">
        <div><span class="fix-orig">${esc(f.original)}</span> → <span class="fix-new">${esc(f.improved)}</span></div>
        <div class="hint-note" style="margin-top:3px;">${esc(f.reason)}</div>
      </div>`
    )
    .join("");

  const rewrites = feedback.rewrites || {};
  const activeRewrite = rewrites[state.activeRewriteTab] || rewrites.ielts || rewrites.natural || "";

  const upgradePairs = getStructuredUpgradePairs(feedback);
  const upgradePairsHtml = upgradePairs
    .map((u, i) => {
      const key = `${u.original_chinglish}::${u.upgraded_expr}`;
      const isSaved = state.savedUpgradeKeys.has(key);
      return `
      <div class="upgrade-pair-row">
        <div class="upgrade-pair-main">
          <div><span class="fix-orig">${esc(u.original_chinglish)}</span> → <span class="fix-new">${esc(u.upgraded_expr)}</span></div>
          ${u.explanation ? `<div class="hint-note" style="margin-top:3px;">${esc(u.explanation)}</div>` : ""}
          ${u.context_sentence ? `<div class="upgrade-pair-ctx">${esc(u.context_sentence)}</div>` : ""}
        </div>
        <button
          type="button"
          class="btn btn-xs ${isSaved ? "btn-saved" : "btn-warm"} upgrade-card-save-btn"
          data-upidx="${i}"
          ${isSaved ? "disabled" : ""}
        >${isSaved ? "✓ 已入卡" : "＋ 一键入卡"}</button>
      </div>`;
    })
    .join("");

  const recCardsHtml = (feedback.recommended_cards || [])
    .map(
      (c, i) => `
      <div class="lib-card-row" style="margin-top:8px;">
        <div>
          <strong style="font-family:var(--serif);">${esc(c.front)}</strong>
          <div class="hint-note">${esc(c.back)}</div>
        </div>
        <button class="btn btn-xs btn-warm rec-card-save-btn" data-rcidx="${i}">＋ 入卡</button>
      </div>`
    )
    .join("");

  el.innerHTML = `
    <div class="card-surface">
      <div class="band-banner">
        <div class="band-score">Band ${esc(feedback.estimated_band || "6.5")}</div>
        <div>
          <div style="font-weight:600;margin-bottom:4px;">精准诊断总评</div>
          <div style="font-size:14px;color:var(--ink-secondary);">${esc(feedback.overall_comment || "")}</div>
        </div>
      </div>
      ${fixesHtml ? `<div style="margin-top:16px;"><strong>中式表达（Chinglish）与搭配修正</strong>${fixesHtml}</div>` : ""}
      <div style="margin-top:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>三档示范改写</strong>
            <span class="hl-inline-badge">✦ 支持划词查词入卡</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <div class="segmented" id="rewriteTabSwitch">
              <button class="seg-btn ${state.activeRewriteTab === "natural" ? "active" : ""}" data-rt="natural">自然流畅</button>
              <button class="seg-btn ${state.activeRewriteTab === "ielts" ? "active" : ""}" data-rt="ielts">雅思 7.5+</button>
              <button class="seg-btn ${state.activeRewriteTab === "academic" ? "active" : ""}" data-rt="academic">学术论文级</button>
            </div>
            <button class="btn btn-xs btn-subtle" id="playRewriteBtn">🔊 朗读改写</button>
          </div>
        </div>
        <div class="rewrite-box selectable-model-box">${renderSelectableParagraphs(activeRewrite, "model-para")}</div>
        <div class="session-highlight-tray hidden" data-hl-tray="daily_write"></div>
      </div>
      ${upgradePairsHtml ? `<div style="margin-top:18px;"><strong>升级表达对照（一键入卡 → 标签「微输出改写」）</strong>${upgradePairsHtml}</div>` : ""}
      ${recCardsHtml ? `<div style="margin-top:16px;"><strong>更多推荐沉淀表达</strong>${recCardsHtml}</div>` : ""}
      <div class="completion-inline-bar">
        <span class="label-muted">满意本次精炼输出？可手动保存本次完成记录，日后在「📜 足迹」中查看或重做。</span>
        <button type="button" class="btn btn-xs btn-warm" id="saveDailyWriteGradingBtn">✓ 本次输出已完成并保存</button>
      </div>
    </div>`;

  $$("#rewriteTabSwitch .seg-btn").forEach((b) =>
    b.addEventListener("click", () => {
      state.activeRewriteTab = b.dataset.rt;
      renderGradingResult(feedback);
    })
  );
  $("#playRewriteBtn").addEventListener("click", () => { if (activeRewrite) speakText(activeRewrite); });
  $$(".upgrade-card-save-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      if (b.disabled) return;
      const u = upgradePairs[Number(b.dataset.upidx)];
      if (!u) return;
      const key = `${u.original_chinglish}::${u.upgraded_expr}`;
      b.disabled = true;
      b.textContent = "入卡中…";
      const ok = await quickAddCard({
        front: u.original_chinglish,
        back: u.explanation ? `${u.upgraded_expr}\n${u.explanation}` : u.upgraded_expr,
        context_sentence: u.context_sentence || "",
        tag: "微输出改写",
        passage_id: state.currentPassage ? state.currentPassage.id : "",
      });
      if (ok) {
        state.savedUpgradeKeys.add(key);
        b.classList.remove("btn-warm");
        b.classList.add("btn-saved");
        b.textContent = "✓ 已入卡";
      } else {
        b.disabled = false;
        b.textContent = "＋ 一键入卡";
      }
    })
  );
  $$(".rec-card-save-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const c = feedback.recommended_cards[Number(b.dataset.rcidx)];
      const ok = await quickAddCard({
        front: c.front,
        back: c.back,
        context_sentence: c.context_sentence || "",
        tag: "Writing Upgrade",
        passage_id: state.currentPassage ? state.currentPassage.id : "",
      });
      if (ok) {
        b.disabled = true;
        b.classList.remove("btn-warm");
        b.classList.add("btn-saved");
        b.textContent = "✓ 已入卡";
      }
    })
  );
  if ($("#saveDailyWriteGradingBtn")) {
    $("#saveDailyWriteGradingBtn").addEventListener("click", () => {
      saveDailyPassageCompletion(
        "daily_write",
        $("#saveDailyWriteGradingBtn"),
        `Band ${feedback.estimated_band || "6.5"}`,
        (feedback.overall_comment || "").slice(0, 80)
      );
    });
  }
  if (state.currentPassage) {
    renderHighlightTray("daily_write", `passage:${state.currentPassage.id}:write`);
  }
}

function renderSubmissionHistory(subs) {
  const el = $("#submissionHistory");
  if (!subs.length) { el.innerHTML = ""; return; }
  el.innerHTML = `
    <div class="section-divider"><h3>本篇历史练习记录</h3><span class="label-muted">${subs.length} 条</span></div>
    ${subs
      .map(
        (s) => `
        <div class="history-item">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
            <span class="badge badge-accent">Band ${esc(s.feedback?.estimated_band || "-")}</span>
            <span class="label-muted">${esc(s.created_at)}</span>
          </div>
          <div style="font-family:var(--serif);margin-bottom:4px;">${esc(s.user_text)}</div>
          <div class="hint-note">${esc(s.feedback?.overall_comment || "")}</div>
        </div>`
      )
      .join("")}`;
}

/* ==================== Standalone SM-2 Flashcards Studio & Mobile Cloud Sync ==================== */

async function loadCards() {
  const tagParam = state.cardTagFilter && state.cardTagFilter !== "all" ? `&tag=${encodeURIComponent(state.cardTagFilter)}` : "";
  const res = await api(`/api/cards?due_only=${state.cardDueOnly ? "true" : "false"}${tagParam}`);
  state.cards = res.cards || [];
  state.activeCardIdx = 0;
  state.cardFlipped = false;
  updateTopStats(res.stats);
  renderFlashcardStage();

  const allRes = await api("/api/cards?due_only=false");
  state.allCardsCache = allRes.cards || [];
  renderCardLibrary(state.allCardsCache);
}

function previewSm2Interval(card, quality) {
  if (quality < 3) return "10 分钟后重现";
  const ef = Number(card.ease_factor || 2.5);
  const reps = Number(card.repetitions || 0);
  const interval = Number(card.interval_days || 0);
  let days;
  if (reps === 0) {
    days = quality <= 4 ? 1 : 3;
  } else if (reps === 1) {
    days = quality === 3 ? 3 : 8;
  } else {
    const factor = ef * (quality === 3 ? 0.85 : 1.25);
    days = Math.max(1, Math.round(interval * factor));
  }
  return `${days} 天后复习`;
}

function renderFlashcardStage() {
  const stage = $("#flashcardStage");
  if (!state.cards.length) {
    stage.innerHTML = `
      <div class="card-surface" style="text-align:center;max-width:520px;width:100%;padding:34px 24px;">
        <div style="font-size:26px;margin-bottom:8px;">🌿</div>
        <div style="font-weight:600;margin-bottom:6px;">
          ${state.cardDueOnly ? "今日到期卡片已全部复习完毕" : "当前筛选下暂无卡片"}
        </div>
        <p class="hint-note">
          ${
            state.cardDueOnly
              ? "节奏很稳。全站任意精读/刷题/写译范文里均可自由划词入卡，或切到「全部卡片」随时温习。"
              : "在日常精读、真题刷题或写译精批中划选任意英文表达即可一键入卡，也可点击右上角「＋ 手动建卡」。"
          }
        </p>
      </div>`;
    return;
  }

  const card = state.cards[state.activeCardIdx] || state.cards[0];
  const hardPreview = previewSm2Interval(card, 1);
  const fuzzyPreview = previewSm2Interval(card, 3);
  const easyPreview = previewSm2Interval(card, 5);
  stage.innerHTML = `
    <div class="hint-note" style="margin-bottom:10px;">
      第 ${state.activeCardIdx + 1} / ${state.cards.length} 张 · 已巩固 ${card.repetitions || 0} 次 · 点击卡片翻转
    </div>
    <div class="flashcard-box" id="activeFlashcard">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="badge badge-accent">${esc(card.tag || "Academic")}</span>
        <button class="btn btn-xs btn-subtle" id="fcSpeakFrontBtn" onclick="event.stopPropagation()">🔊 听发音</button>
      </div>
      <div>
        <div class="fc-front">${esc(card.front)}</div>
        ${card.phonetic ? `<div class="fc-phonetic">${esc(card.phonetic)}</div>` : ""}
      </div>
      ${
        state.cardFlipped
          ? `<div class="fc-back-area">
              <div class="fc-meaning">${esc(card.back)}</div>
              ${
                card.context_sentence
                  ? `<div class="fc-context">${esc(card.context_sentence)}
                      <button class="btn btn-xs btn-subtle" id="fcSpeakCtxBtn" onclick="event.stopPropagation()" style="margin-left:6px;">🔊</button>
                     </div>`
                  : ""
              }
             </div>`
          : `<div class="hint-note" style="text-align:center;margin-top:20px;">轻触此处查看释义与语境</div>`
      }
    </div>
    ${
      state.cardFlipped
        ? `<div class="sm2-row">
            <button class="sm2-btn sm2-hard" data-q="1"><strong>1 困难</strong><small>${hardPreview}</small></button>
            <button class="sm2-btn sm2-fuzzy" data-q="3"><strong>2 模糊</strong><small>${fuzzyPreview}</small></button>
            <button class="sm2-btn sm2-easy" data-q="5"><strong>3 轻松</strong><small>${easyPreview}</small></button>
          </div>`
        : ""
    }`;

  $("#activeFlashcard").addEventListener("click", () => {
    state.cardFlipped = !state.cardFlipped;
    renderFlashcardStage();
  });
  $("#fcSpeakFrontBtn").addEventListener("click", () => speakText(card.front));
  if ($("#fcSpeakCtxBtn")) $("#fcSpeakCtxBtn").addEventListener("click", () => speakText(card.context_sentence));
  $$(".sm2-btn").forEach((b) =>
    b.addEventListener("click", () => submitCardReview(card.id, Number(b.dataset.q)))
  );
}

async function submitCardReview(cardId, quality) {
  try {
    const res = await api(`/api/cards/${cardId}/review`, {
      method: "POST",
      body: JSON.stringify({ quality }),
    });
    updateTopStats(res.stats);
    if (state.currentPassage) {
      api(`/api/passages/${state.currentPassage.id}/progress`, {
        method: "POST",
        body: JSON.stringify({ step: "review", done: true }),
      }).catch(() => {});
    }
    if (state.cardDueOnly) {
      state.cards.splice(state.activeCardIdx, 1);
      if (state.activeCardIdx >= state.cards.length) state.activeCardIdx = 0;
    } else {
      state.activeCardIdx = (state.activeCardIdx + 1) % state.cards.length;
    }
    state.cardFlipped = false;
    renderFlashcardStage();
    dismissContextTip("cards");
    completeStarterTask("review");
    scheduleSilentCloudSync();
    const allRes = await api("/api/cards?due_only=false");
    state.allCardsCache = allRes.cards || [];
    renderCardLibrary(state.allCardsCache);
  } catch (err) {
    showToast("提交复习失败：" + err.message);
  }
}

function renderCardLibrary(allCards) {
  const q = (state.cardSearchQuery || "").trim().toLowerCase();
  const filtered = allCards.filter((c) => {
    const okTag = !state.cardTagFilter || state.cardTagFilter === "all" || (c.tag || "Academic") === state.cardTagFilter;
    if (!okTag) return false;
    if (!q) return true;
    const hay = `${c.front || ""} ${c.back || ""} ${c.context_sentence || ""} ${c.tag || ""}`.toLowerCase();
    return hay.includes(q);
  });
  $("#cardCountLabel").textContent = q || state.cardTagFilter !== "all"
    ? `筛选出 ${filtered.length} / 共 ${allCards.length} 张`
    : `共 ${allCards.length} 张`;
  const list = $("#cardLibraryList");
  if (!filtered.length) {
    list.innerHTML = `<div class="hint-note">${allCards.length ? "未搜到匹配的卡片，试试换个关键词或标签。" : "暂无已保存的卡片。全站任意文章/题干划词即可一键入卡！"}</div>`;
    return;
  }
  list.innerHTML = filtered
    .map(
      (c) => `
      <div class="lib-card-row">
        <div style="flex:1;">
          <div>
            <strong style="font-family:var(--serif);font-size:15px;">${esc(c.front)}</strong>
            <span class="badge" style="margin-left:6px;">${esc(c.tag || "Academic")}</span>
            <span class="label-muted" style="margin-left:6px;">下次：${esc((c.next_review || "").slice(0, 10))}</span>
          </div>
          <div class="hint-note">${esc(c.back)}</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-xs btn-subtle lib-speak-btn" data-text="${esc(c.front)}">🔊</button>
          <button class="btn btn-xs btn-subtle lib-del-btn" data-cid="${c.id}">删除</button>
        </div>
      </div>`
    )
    .join("");

  $$(".lib-speak-btn").forEach((b) => b.addEventListener("click", () => speakText(b.dataset.text)));
  $$(".lib-del-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      await api(`/api/cards/${b.dataset.cid}`, { method: "DELETE" });
      showToast("已删除卡片");
      await loadCards();
    })
  );
}

function resolveDefaultMobileSyncCode() {
  if (state.userSpace && state.userSpace !== "default") {
    state.mobileSyncCode = state.userSpace;
    localStorage.setItem("nh_mobile_sync_code", state.userSpace);
    return state.userSpace;
  }
  if (state.mobileSyncCode && state.mobileSyncCode.trim() && state.mobileSyncCode !== "default") {
    return state.mobileSyncCode.trim();
  }
  const generated = generateUniqueSpaceId("nh");
  setActiveUserSpace(generated);
  return generated;
}

function getCloudSyncBaseUrl() {
  const isLocal = ["127.0.0.1", "localhost"].includes(window.location.hostname);
  return isLocal ? "https://nh-english.onrender.com" : window.location.origin;
}

function buildFullSpaceUrl(code) {
  return `${getCloudSyncBaseUrl()}/?space=${encodeURIComponent(code)}`;
}

function buildMobileCardsUrl(code) {
  return `${getCloudSyncBaseUrl()}/m?code=${encodeURIComponent(code)}`;
}

function refreshMobileSyncQr() {
  const code = ($("#mobileSyncCodeInput")?.value || "").trim() || resolveDefaultMobileSyncCode();
  const isLocal = ["127.0.0.1", "localhost"].includes(window.location.hostname);
  const spaceUrl = buildFullSpaceUrl(code);
  const mobileUrl = buildMobileCardsUrl(code);

  if ($("#spaceSyncQrImg")) {
    $("#spaceSyncQrImg").src = `/api/qr.svg?text=${encodeURIComponent(spaceUrl)}`;
  }
  if ($("#spaceSyncUrlText")) $("#spaceSyncUrlText").textContent = spaceUrl;
  if ($("#openSpacePreviewLink")) {
    $("#openSpacePreviewLink").href = spaceUrl;
  }

  if ($("#mobileSyncQrImg")) {
    $("#mobileSyncQrImg").src = `/api/qr.svg?text=${encodeURIComponent(mobileUrl)}`;
  }
  if ($("#mobileSyncUrlText")) $("#mobileSyncUrlText").textContent = mobileUrl;
  if ($("#openMobilePreviewLink")) {
    $("#openMobilePreviewLink").href = isLocal ? `/m?code=${encodeURIComponent(code)}` : mobileUrl;
  }
}

let _silentSyncTimer = null;
let _silentSyncRunning = false;

async function runSilentFullCloudSync({ refreshOnPull = false } = {}) {
  const code = (
    state.mobileSyncCode ||
    localStorage.getItem("nh_mobile_sync_code") ||
    (state.userSpace && state.userSpace !== "default" ? state.userSpace : "")
  ).trim();
  if (!code || code.length < 2 || _silentSyncRunning) return;
  const isLocal = ["127.0.0.1", "localhost"].includes(window.location.hostname);
  if (!isLocal && code === state.userSpace) {
    // Already operating directly on the cloud space with the same code
    return;
  }
  _silentSyncRunning = true;
  try {
    if (isLocal) {
      const res = await api("/api/space/cloud-sync", {
        method: "POST",
        body: JSON.stringify({ sync_code: code, cloud_base_url: "https://nh-english.onrender.com" }),
      });
      if (refreshOnPull && res && res.local_summary) {
        const ls = res.local_summary;
        const pulledAnything =
          (ls.passages_added || 0) +
            (ls.passages_updated || 0) +
            (ls.progress_added || 0) +
            (ls.progress_updated || 0) +
            (ls.completions_added || 0) +
            (ls.cards_added || 0) +
            (ls.cards_updated || 0) +
            (ls.books_added || 0) +
            (ls.books_updated || 0) >
          0;
        if (pulledAnything) {
          if (res.stats) updateTopStats(res.stats);
          await loadPassages();
          if (state.cardsStudioOpen) await loadCards();
          if (state.booksStudioOpen) await loadBooksShelf();
        }
      }
    } else {
      const snap = await api("/api/space/export");
      await api("/api/space/sync", {
        method: "POST",
        body: JSON.stringify({
          sync_code: code,
          passages: snap.passages || [],
          study_progress: snap.study_progress || [],
          completions: snap.completions || [],
          deleted_completions: snap.deleted_completions || [],
          cards: snap.cards || [],
          books: snap.books || [],
        }),
      });
    }
  } catch (_) {
    // Silent background sync never interrupts study flow
  } finally {
    _silentSyncRunning = false;
  }
}

function scheduleSilentCloudSync() {
  const code = (
    state.mobileSyncCode ||
    localStorage.getItem("nh_mobile_sync_code") ||
    (state.userSpace && state.userSpace !== "default" ? state.userSpace : "")
  ).trim();
  if (!code || code.length < 2) return;
  clearTimeout(_silentSyncTimer);
  _silentSyncTimer = setTimeout(() => {
    runSilentFullCloudSync({ refreshOnPull: false });
  }, 2500);
}

function updateGistPersistenceStatusUI() {
  const el = $("#gistPersistenceStatusBadge");
  if (!el) return;
  const enabled = Boolean(state.bootstrap?.gist_persistence_enabled);
  el.classList.toggle("is-enabled", enabled);
  if (enabled) {
    el.textContent = "☁ 云端永久托管已开启";
    el.title = "已配置 GitHub 私有 Gist 自动持久化，Render 重启后自动恢复全部书房快照";
  } else {
    el.textContent = "☁ 临时中转模式";
    el.title = "未配置 GITHUB_GIST_TOKEN；Render 免费版休眠重部署后需通过本地同步补推";
  }
}

function openMobileSyncModal() {
  closeUnifiedMenu();
  updateGistPersistenceStatusUI();
  const code = resolveDefaultMobileSyncCode();
  $("#mobileSyncCodeInput").value = code;
  refreshMobileSyncQr();
  $("#mobileSyncModal").classList.remove("hidden");
  completeStarterTask("review");
  // Automatically run full space sync upon opening
  runCloudCardSync(false);
}

async function runCloudCardSync(showErrorToast = true) {
  const code = sanitizeClientSpace($("#mobileSyncCodeInput").value);
  if (code.length < 2 || code === "default") {
    if (showErrorToast) showToast("请输入至少 2 位有效书房号（不能为 default）");
    return;
  }
  $("#mobileSyncCodeInput").value = code;
  refreshMobileSyncQr();

  const btn = $("#runCloudSyncBtn");
  const st = $("#mobileSyncStatus");
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = "全量同步中…";
  st.style.color = "var(--ink-muted)";
  st.textContent = "☁️ 正在双向合并自建文章、原著书架、学习进度、完成足迹与 SM-2 词卡（Render 休眠唤醒首次约需 10 秒）…";

  const isLocal = ["127.0.0.1", "localhost"].includes(window.location.hostname);
  try {
    if (isLocal) {
      const prevSpace = state.userSpace;
      const res = await api("/api/space/cloud-sync", {
        method: "POST",
        body: JSON.stringify({ sync_code: code, cloud_base_url: "https://nh-english.onrender.com" }),
      });
      // Keep local userSpace unified with the synced space ID
      if (prevSpace !== code) {
        try {
          await api("/api/space/rename", {
            method: "POST",
            body: JSON.stringify({ new_space: code }),
          });
          migrateLocalHighlights(prevSpace, code);
        } catch (_) {}
      }
      setActiveUserSpace(res.sync_code || code);
      loadHighlightRecords();
      if (res.stats) updateTopStats(res.stats);
      await loadPassages();
      await loadCards();
      if (state.booksStudioOpen) await loadBooksShelf();
      const ls = res.local_summary || {};
      const cs = res.cloud_summary || {};
      st.style.color = "var(--accent)";
      if (res.fallback_cards_only) {
        st.textContent = `✓ 云端正在升级全量接口，已先完成词卡双向同步（共 ${ls.cards_total || 0} 张）。`;
      } else {
        st.textContent =
          `✓ 全量书房双向同步完成（书房号「${res.sync_code}」）：` +
          `文章 ${ls.passages_total || 0} 篇（+${ls.passages_added || 0} / 云端+${cs.passages_added || 0}）、` +
          `原著 ${ls.books_total || 0} 本、` +
          `进度 ${ls.progress_total || 0} 项、足迹 ${ls.completions_total || 0} 条、` +
          `词卡 ${ls.cards_total || 0} 张（+${ls.cards_added || 0} / 更新 ${ls.cards_updated || 0}）。扫码即刻全端接续！`;
      }
      showToast(`☁️ 全量书房已双向同步（${ls.passages_total || 0} 篇自建 · ${ls.books_total || 0} 本原著 · ${ls.cards_total || 0} 张卡）`, 3400);
    } else {
      const prevSpace = state.userSpace;
      const snap = await api("/api/space/export");
      const res = await api("/api/space/sync", {
        method: "POST",
        body: JSON.stringify({
          sync_code: code,
          passages: snap.passages || [],
          study_progress: snap.study_progress || [],
          completions: snap.completions || [],
          deleted_completions: snap.deleted_completions || [],
          cards: snap.cards || [],
          books: snap.books || [],
        }),
      });
      // Keep active cloud browser space unified with this space ID
      if (prevSpace !== res.sync_code) {
        migrateLocalHighlights(prevSpace, res.sync_code);
        setActiveUserSpace(res.sync_code);
        loadHighlightRecords();
      } else {
        setActiveUserSpace(res.sync_code);
      }
      if (res.stats) updateTopStats(res.stats);
      await loadPassages();
      await loadCards();
      if (state.booksStudioOpen) await loadBooksShelf();
      const s = res.summary || {};
      st.style.color = "var(--accent)";
      st.textContent =
        `✓ 云端书房「${res.sync_code}」已全量就绪：` +
        `自建文章 ${s.passages_total || 0} 篇、原著 ${s.books_total || 0} 本、学习进度 ${s.progress_total || 0} 项、` +
        `足迹 ${s.completions_total || 0} 条、词卡 ${s.cards_total || 0} 张。扫码即可在另一台设备直达！`;
      showToast(`☁️ 云端书房「${res.sync_code}」全量同步就绪！`);
    }
  } catch (err) {
    st.style.color = "var(--danger)";
    st.textContent = "✗ 自动同步暂未连上云端：" + err.message + "（可稍等几秒点右侧「↻ 立即全量同步」）";
    if (showErrorToast) showToast(err.message, 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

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

function renderDrillCatalog() {
  const el = $("#drillSetCatalog");
  if (!el) return;
  const list = getFilteredDrillSets();
  if (!list.length) {
    el.innerHTML = `<div class="hint-note">当前筛选（技能 / 难度）下暂无套题，可切换筛选条件或点击右侧「🤖 AI 高仿模拟卷」按指定 Section 与难度立刻生成！</div>`;
    return;
  }

  // Group drills cleanly by year_group so multi-section papers stay clearly organized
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

  el.innerHTML = groups
    .map(
      (g) => `
      <div class="drill-group-block">
        <div class="drill-group-head">
          <span>📅 ${esc(g.name)}</span>
          <span class="label-muted">${g.items.length} 篇</span>
        </div>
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
      </div>`
    )
    .join("");

  $$(".drill-card-item").forEach((b) => {
    b.addEventListener("click", () => {
      selectDrillSet(b.dataset.drillId, true);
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

function selectDrillSet(drillId, scrollIntoView = false) {
  stopAudio();
  const item = state.drill.sets.find((d) => d.id === drillId);
  if (!item) return;
  state.drill.activeId = item.id;
  state.drill.answers = {};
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
  }
  renderActiveDrill();
  completeStarterTask("exam");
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
      hlBar.innerHTML = "";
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
      drillTray.innerHTML = "";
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
    renderDrillCatalog();

    if (!box) return;
    const recs = allRecs.slice(0, 16);
    if (!recs.length) {
      box.classList.add("hidden");
      box.innerHTML = "";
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
    $("#examHistoryList").innerHTML = "";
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
          ${item.audioUrl ? `<audio controls src="${item.audioUrl}" style="height:30px;margin-top:8px;width:100%;max-width:300px;"></audio>` : ""}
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
    try {
      sp.mediaRecorder.stop();
    } catch (_) {}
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
        if (!sp.audioChunks.length) return;
        const blob = new Blob(sp.audioChunks, { type: sp.audioMimeType || "audio/webm" });
        sp.lastAudioUrl = URL.createObjectURL(blob);
        $("#speakingSelfAudio").src = sp.lastAudioUrl;
        $("#speakingSelfAudioWrap").classList.remove("hidden");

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

  const upgradesHtml = (report.turn_upgrades || [])
    .map(
      (u, idx) => `
      <div class="fix-item">
        <div style="margin-bottom:4px;"><span class="label-muted">原话：</span><span class="fix-orig">${esc(u.original)}</span></div>
        <div class="hint-note" style="margin-bottom:5px;">考官诊断：${esc(u.issue)}</div>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <div><span class="label-muted">Band 7.5+ 地道口语：</span><span class="fix-new" style="font-family:var(--serif);">${esc(u.improved)}</span></div>
          <button class="btn btn-xs btn-subtle sp-upgrade-speak-btn" data-uidx="${idx}">🔊 跟读</button>
        </div>
      </div>`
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

/* ==================== Event Bindings ==================== */

function bindEvents() {
  // Collapsible Sidebar (Desktop collapse + Mobile drawer with backdrop)
  $("#toggleSidebarBtn").addEventListener("click", () => {
    if (window.innerWidth <= 900) {
      setMobileDrawer(!$("#sidebar").classList.contains("open"));
    } else {
      state.sidebarCollapsed = !state.sidebarCollapsed;
      localStorage.setItem("nh_sidebar_collapsed", state.sidebarCollapsed ? "1" : "0");
      applySidebarState();
    }
  });
  $("#closeMobileSidebarBtn").addEventListener("click", () => setMobileDrawer(false));
  $("#sidebarBackdrop").addEventListener("click", () => setMobileDrawer(false));

  $("#themeToggleBtn").addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "ink" ? "paper" : "ink", true);
  });

  // Plan B: Unified Menu Popover + Palette Switcher + Topbar Quick Nav (4 Core Modules)
  $("#navReadingBtn").addEventListener("click", () => setMainView("reading"));
  if ($("#navCardsBtn")) {
    $("#navCardsBtn").addEventListener("click", () => setMainView("cards"));
  }
  if ($("#navBooksBtn")) {
    $("#navBooksBtn").addEventListener("click", () => setMainView("books"));
  }
  bindBookLibraryEvents();
  $("#statDue").addEventListener("click", () => setMainView("cards"));
  $("#unifiedMenuBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    closeHelpMenu();
    const pop = $("#unifiedMenuPopover");
    const willOpen = pop.classList.contains("hidden");
    pop.classList.toggle("hidden", !willOpen);
    $("#unifiedMenuBtn").classList.toggle("menu-open", willOpen);
  });
  $("#helpMenuBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    const pop = $("#helpMenuPopover");
    const willOpen = pop.classList.contains("hidden");
    closeUnifiedMenu();
    pop.classList.toggle("hidden", !willOpen);
    $("#helpMenuBtn").classList.toggle("menu-open", willOpen);
    $("#helpMenuBtn").setAttribute("aria-expanded", String(willOpen));
  });
  document.addEventListener("click", (e) => {
    const pop = $("#unifiedMenuPopover");
    if (pop && !pop.classList.contains("hidden") && !pop.contains(e.target) && e.target !== $("#unifiedMenuBtn")) {
      closeUnifiedMenu();
    }
    const helpPop = $("#helpMenuPopover");
    if (
      helpPop &&
      !helpPop.classList.contains("hidden") &&
      !helpPop.contains(e.target) &&
      e.target !== $("#helpMenuBtn")
    ) {
      closeHelpMenu();
    }
  });
  $$("[data-palette-pick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyPalette(btn.dataset.palettePick, true);
    });
  });

  // First visit shows only the 3-choice welcome guide; all secondary help is on demand via "?".
  $("#reopenWelcomeBtn").addEventListener("click", () => {
    closeUnifiedMenu();
    maybeShowWelcomeGuide(true);
  });
  $("#openHelpGuideBtn").addEventListener("click", () => openHelp("guide"));
  $("#openHelpTourBtn").addEventListener("click", () => openHelp("tour"));
  if ($("#openTourFromMenuBtn")) {
    $("#openTourFromMenuBtn").addEventListener("click", () => openHelp("tour"));
  }
  $("#openHelpStarterBtn").addEventListener("click", () => openHelp("starter"));
  $$("[data-help-tab]").forEach((btn) =>
    btn.addEventListener("click", () => setHelpTab(btn.dataset.helpTab))
  );
  $$("[data-dismiss-tip]").forEach((btn) => {
    btn.addEventListener("click", () => dismissContextTip(btn.dataset.dismissTip));
  });
  $("#tourPrevBtn").addEventListener("click", () => {
    if (tourIndex > 0) {
      tourIndex -= 1;
      renderTourSlide();
    }
  });
  $("#tourNextBtn").addEventListener("click", () => {
    if (tourIndex < TOUR_SLIDES.length - 1) {
      tourIndex += 1;
      renderTourSlide();
    } else {
      closeHelp();
    }
  });
  $$("#tourDots .tour-dot").forEach((d) =>
    d.addEventListener("click", () => {
      tourIndex = Number(d.dataset.tidx) || 0;
      renderTourSlide();
    })
  );
  $("#skipWelcomeBtn").addEventListener("click", dismissWelcomeGuide);
  $$("[data-welcome-goal]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const goal = btn.dataset.welcomeGoal;
      dismissWelcomeGuide();
      // Auto-collapse left bookshelf sidebar for distraction-free focus
      state.sidebarCollapsed = true;
      localStorage.setItem("nh_sidebar_collapsed", "1");
      applySidebarState();
      setMobileDrawer(false);

      if (goal === "reading") {
        if (state.examStudioOpen) await toggleExamStudio(false);
        switchStep("listen");
        showToast("🎧 已收起边栏进入专注精听模式！点「▶ 朗读全文」开始，换文章点左上角 ◧", 4200);
      } else if (goal === "exam_writing") {
        state.examMode = "exam_drill";
        $$("#examModeSwitch .seg-btn").forEach((x) =>
          x.classList.toggle("active", x.dataset.emode === state.examMode)
        );
        await toggleExamStudio(true);
        showToast("📝 已进入真题刷题考场！可按年份刷六级/雅思听读选择题，或切换写译精批！");
      } else if (goal === "speaking") {
        state.examMode = "ielts_speaking";
        $$("#examModeSwitch .seg-btn").forEach((x) =>
          x.classList.toggle("active", x.dataset.emode === "ielts_speaking")
        );
        await toggleExamStudio(true);
        showToast("🎙 已进入雅思全真口语模拟考场，点击「开启模拟考场」直接对话！");
      }
    });
  });

  // Filters
  $$("#categoryTabs .tab-pill").forEach((b) => {
    b.addEventListener("click", () => {
      $$("#categoryTabs .tab-pill").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.categoryFilter = b.dataset.cat;
      loadPassages();
    });
  });
  $("#disciplineFilter").addEventListener("change", (e) => {
    state.disciplineFilter = e.target.value;
    loadPassages();
  });
  $("#levelFilter").addEventListener("change", (e) => {
    state.levelFilter = e.target.value;
    loadPassages();
  });
  $$("#materialFilter .mat-pill").forEach((b) => {
    b.addEventListener("click", () => {
      const targetMat = b.dataset.mat || "all";
      const isAlreadyActive = state.materialFilter === targetMat;
      state.materialFilter = isAlreadyActive ? "all" : targetMat;
      $$("#materialFilter .mat-pill").forEach((x) => {
        x.classList.toggle("active", x.dataset.mat === state.materialFilter);
      });
      loadPassages();
    });
  });

  // Synchronized Reading Font Size Sliders & Clickable A- / A+ Step Buttons
  $$("[data-font-slider]").forEach((inp) => {
    inp.addEventListener("input", (e) => {
      applyReaderFontSize(e.target.value, true);
    });
  });
  $$("[data-font-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const delta = Number(btn.dataset.fontStep) || 0;
      const next = Math.max(14, Math.min(24, Number(state.readerFontSize || 17) + delta));
      applyReaderFontSize(next, true);
    });
  });

  // Rhythm note autosave
  let noteTimer = null;
  $("#rhythmNoteInput").addEventListener("input", (e) => {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(async () => {
      await api("/api/rhythm/note", { method: "POST", body: JSON.stringify({ note: e.target.value }) });
      $("#rhythmSavedTip").textContent = "已保存";
      setTimeout(() => ($("#rhythmSavedTip").textContent = ""), 1500);
    }, 600);
  });

  // Stepper
  $$(".step-btn").forEach((b) => b.addEventListener("click", () => switchStep(b.dataset.step)));

  // Step 1 controls: whole-passage cached audio + 0ms single-sentence seeking
  $("#playFullBtn").addEventListener("click", () => {
    if (!state.currentPassage) return;
    ensurePassageAudioBundle({ autoplayFull: true });
  });
  if ($("#cacheFullAudioBtn")) {
    $("#cacheFullAudioBtn").addEventListener("click", () => {
      if (!state.currentPassage) return;
      ensurePassageAudioBundle({ autoplayFull: false });
    });
  }
  const pAudioEl = $("#passageAudio");
  if (pAudioEl) {
    pAudioEl.addEventListener("timeupdate", () => {
      const t = pAudioEl.currentTime;
      if (state.activeSegmentStopAt !== null && t >= state.activeSegmentStopAt - 0.03) {
        pAudioEl.pause();
        state.activeSegmentStopAt = null;
        $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
        return;
      }
      if (!pAudioEl.paused && state.activeSegmentStopAt === null) {
        const key = getCurrentPassageAudioKey();
        const bundle = state.passageAudioCache[key];
        const segs = bundle?.segments || [];
        const activeSeg = segs.find((s) => t >= s.start - 0.05 && t <= s.end + 0.12);
        $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
        if (activeSeg) {
          const card = $(`#listen-card-${activeSeg.idx}`);
          if (card) card.classList.add("playing");
        }
      }
    });
    pAudioEl.addEventListener("ended", () => {
      state.activeSegmentStopAt = null;
      $$(".listen-card.playing").forEach((el) => el.classList.remove("playing"));
      setAudioStatus("");
    });
    pAudioEl.addEventListener("seeking", () => {
      // If user manually drags the native progress bar, cancel single-sentence auto-stop
      if (state.activeSegmentStopAt !== null) {
        const key = getCurrentPassageAudioKey();
        const bundle = state.passageAudioCache[key];
        const cur = pAudioEl.currentTime;
        const insideTarget = (bundle?.segments || []).some(
          (s) => Math.abs(s.end - state.activeSegmentStopAt) < 0.05 && cur >= s.start - 0.25 && cur <= s.end + 0.15
        );
        if (!insideTarget) state.activeSegmentStopAt = null;
      }
    });
  }
  $("#stopAudioBtn").addEventListener("click", stopAudio);
  $("#voiceSelect").addEventListener("change", (e) => {
    state.voice = e.target.value;
    localStorage.setItem("nh_tts_voice", state.voice);
    syncPassageAudioBar();
    api("/api/settings", { method: "POST", body: JSON.stringify({ tts_voice: state.voice }) }).catch(() => {});
  });
  $$("#speedGroup .chip").forEach((c) => {
    c.addEventListener("click", () => {
      $$("#speedGroup .chip").forEach((x) => x.classList.remove("active"));
      c.classList.add("active");
      state.rate = Number(c.dataset.rate);
      syncPassageAudioBar();
    });
  });
  $$("#listenModeSwitch .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      $$("#listenModeSwitch .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.listenMode = b.dataset.mode;
      renderListenPanel();
    });
  });
  $("#resetBlindBtn").addEventListener("click", () => {
    state.revealedListenSet.clear();
    renderListenPanel();
  });
  const shadowToggle = $("#shadowAiScoreToggle");
  if (shadowToggle) {
    shadowToggle.checked = state.shadowAiScoreEnabled;
    shadowToggle.addEventListener("change", (e) => {
      state.shadowAiScoreEnabled = Boolean(e.target.checked);
      localStorage.setItem("nh_shadow_ai_score", state.shadowAiScoreEnabled ? "1" : "0");
      showToast(state.shadowAiScoreEnabled ? "已开启跟读录音 AI 发音评分" : "已关闭跟读 AI 评分（仅保留纯录音回放）");
    });
  }
  $("#checkClozeBtn").addEventListener("click", () => {
    let total = 0, right = 0;
    $$(".cloze-input").forEach((inp) => {
      total++;
      const expected = (inp.dataset.answer || "").trim().toLowerCase();
      if (inp.value.trim().toLowerCase() === expected) {
        right++;
        inp.classList.add("correct");
        inp.classList.remove("wrong");
      } else {
        inp.classList.add("wrong");
        inp.classList.remove("correct");
        inp.value = `${inp.value ? inp.value + " → " : ""}${inp.dataset.answer}`;
      }
    });
    showToast(`挖空核对完成：${right} / ${total} 准确`);
  });

  // Global Two-Stage Selection Bar & Expandable Meaning Card listeners
  let _selChangeTimer = null;
  document.addEventListener("mouseup", (e) => {
    state.lastPointerPos = { x: e.clientX, y: e.clientY };
    if (e.target.closest("#selectionPopover")) return;
    setTimeout(() => handleReadingSelection(e), 18);
  });
  document.addEventListener("touchend", (e) => {
    if (e.target.closest("#selectionPopover")) return;
    setTimeout(() => handleReadingSelection(e), 160);
  });
  document.addEventListener("selectionchange", () => {
    if (window.innerWidth > 640) return;
    clearTimeout(_selChangeTimer);
    _selChangeTimer = setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      const cleaned = cleanSelectedExpression(sel.toString());
      if (cleaned && cleaned !== state.selectedHighlight.text) {
        handleReadingSelection(null);
      }
    }, 300);
  });
  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest("#selectionPopover")) hideSelectionPopover();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideSelectionPopover();
  });

  $("#popCloseBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    hideSelectionPopover();
    if (window.getSelection) window.getSelection().removeAllRanges();
  });

  $("#popSpeakBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    const target = state.selectedHighlight.draft?.front || state.selectedHighlight.text;
    if (target) speakText(target);
  });

  $("#popDictBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    triggerSelectionLookup("dict");
  });

  $("#popAiBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    triggerSelectionLookup("ai");
  });

  $("#popQuickSaveBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    handleQuickSaveFromBar();
  });

  $("#popEditCardBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    const d = state.selectedHighlight.draft;
    $("#newCardFront").value = d?.front || state.selectedHighlight.text;
    $("#newCardBack").value = d?.back || "";
    $("#newCardCtx").value = d?.context_sentence || state.selectedHighlight.context;
    $("#newCardTag").value = d?.tag || state.selectedHighlight.defaultTag || "Highlight";
    state.pendingHighlightEditMeta = {
      contextKey: state.selectedHighlight.contextKey || "",
      trayKey: state.selectedHighlight.trayKey || "",
      passageId: state.selectedHighlight.passageId || "",
      phonetic: d?.phonetic || "",
    };
    hideSelectionPopover();
    $("#newCardModal").classList.remove("hidden");
    setTimeout(() => $("#newCardBack").focus(), 60);
  });

  $("#popSaveCardBtn").addEventListener("click", async (e) => {
    e.stopPropagation();
    const d = state.selectedHighlight.draft;
    if (!d || !d.back) {
      $("#popEditCardBtn").click();
      return;
    }
    const cardPayload = {
      front: d.front || state.selectedHighlight.text,
      back: d.back,
      phonetic: d.phonetic || "",
      context_sentence: d.context_sentence || state.selectedHighlight.context,
      tag: d.tag || state.selectedHighlight.defaultTag || "Highlight",
      passage_id: state.selectedHighlight.passageId || "",
    };
    const ok = await quickAddCard(cardPayload);
    if (!ok) return;
    recordHighlightInSession(
      state.selectedHighlight.contextKey,
      state.selectedHighlight.trayKey,
      cardPayload
    );
    $("#popSaveCardBtn").textContent = "✓ 已存入复习卡";
    $("#popSaveCardBtn").disabled = true;
    setTimeout(() => {
      hideSelectionPopover();
      if (window.getSelection) window.getSelection().removeAllRanges();
    }, 650);
  });

  // Step transitions
  $("#finishListenBtn").addEventListener("click", async () => {
    if (state.currentPassage) {
      const res = await api(`/api/passages/${state.currentPassage.id}/progress`, {
        method: "POST",
        body: JSON.stringify({ step: "listen", done: true }),
      });
      state.currentPassage.progress = res.progress;
      updateStepperDots(res.progress);
      updateTopStats(res.stats);
      loadPassages();
      scheduleSilentCloudSync();
    }
    switchStep("read");
  });
  $("#backToListenBtn").addEventListener("click", () => switchStep("listen"));
  $("#finishReadBtn").addEventListener("click", async () => {
    if (state.currentPassage) {
      const res = await api(`/api/passages/${state.currentPassage.id}/progress`, {
        method: "POST",
        body: JSON.stringify({ step: "read", done: true }),
      });
      state.currentPassage.progress = res.progress;
      updateStepperDots(res.progress);
      updateTopStats(res.stats);
      loadPassages();
      scheduleSilentCloudSync();
    }
    switchStep("write");
  });
  $("#backToReadBtn").addEventListener("click", () => switchStep("read"));
  $("#finishWriteBtn").addEventListener("click", () => switchStep("review"));

  $("#toggleAllZhBtn").addEventListener("click", () => {
    state.showAllZh = !state.showAllZh;
    renderReadPanel();
  });

  // Step 3 editor
  $("#toggleSampleBtn").addEventListener("click", () => $("#sampleRewriteBox").classList.toggle("hidden"));
  $("#writingInput").addEventListener("input", (e) => {
    const words = e.target.value.trim() ? e.target.value.trim().split(/\s+/).length : 0;
    $("#wordCounter").textContent = `${words} 词`;
  });
  $("#dictateBtn").addEventListener("click", async () => {
    const btn = $("#dictateBtn");
    // If currently recording in MediaRecorder fallback mode, click again stops & transcribes
    if (state.dictateRec && state.dictateRec.state === "recording") {
      btn.disabled = true;
      btn.textContent = "⏳ 正在转写…";
      try {
        state.dictateRec.stop();
      } catch (_) {
        btn.disabled = false;
        btn.textContent = "🎙 口语转写";
      }
      return;
    }

    const lang = state.voice.startsWith("en-GB") ? "en-GB" : "en-US";
    const startDictateFallback = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
        showToast("当前浏览器不支持录音转写，请直接键盘输入");
        btn.textContent = "🎙 口语转写";
        return;
      }
      try {
        showToast("当前环境已切换为录音转写模式", 2600);
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const { recorder: mr, mimeType, ext } = createAdaptiveMediaRecorder(stream);
        const chunks = [];
        mr.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        mr.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          state.dictateRec = null;
          btn.classList.remove("btn-recording");
          const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
          try {
            const text = await uploadAudioForAsr(blob, mimeType, ext, lang);
            if (text) {
              const box = $("#writingInput");
              box.value = (box.value ? box.value.trim() + " " : "") + text;
              box.dispatchEvent(new Event("input"));
              showToast("录音转写已填入");
            } else {
              showToast("未识别到清晰英文，请靠近麦克风重试");
            }
          } catch (err) {
            showToast(err.message, 5000);
          } finally {
            btn.disabled = false;
            btn.textContent = "🎙 口语转写";
          }
        };
        state.dictateRec = mr;
        mr.start();
        btn.classList.add("btn-recording");
        btn.textContent = "⏹ 停止并转写";
      } catch (err) {
        showToast("无法开启麦克风：" + err.message);
        btn.textContent = "🎙 口语转写";
      }
    };

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      await startDictateFallback();
      return;
    }

    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = false;
    let started = false;
    let fellBack = false;
    btn.textContent = "🎙 正在聆听英文…";

    const watchdog = setTimeout(() => {
      if (!started && !fellBack) {
        fellBack = true;
        try { rec.stop(); } catch (_) {}
        startDictateFallback();
      }
    }, 3500);

    rec.onstart = () => {
      started = true;
      clearTimeout(watchdog);
    };
    rec.onresult = (ev) => {
      started = true;
      clearTimeout(watchdog);
      const box = $("#writingInput");
      box.value = (box.value ? box.value.trim() + " " : "") + ev.results[0][0].transcript;
      box.dispatchEvent(new Event("input"));
      showToast("语音转写已填入");
    };
    rec.onerror = (ev) => {
      clearTimeout(watchdog);
      if (ev.error === "network" || ev.error === "service-not-allowed" || ev.error === "service-not-available") {
        if (!fellBack) {
          fellBack = true;
          try { rec.stop(); } catch (_) {}
          startDictateFallback();
        }
        return;
      }
      if (ev.error !== "aborted") {
        showToast("语音转写出错：" + ev.error);
      }
    };
    rec.onend = () => {
      clearTimeout(watchdog);
      if (!fellBack) btn.textContent = "🎙 口语转写";
    };
    try {
      rec.start();
    } catch (_) {
      clearTimeout(watchdog);
      fellBack = true;
      await startDictateFallback();
    }
  });

  $("#gradeWritingBtn").addEventListener("click", async () => {
    const p = state.currentPassage;
    const text = $("#writingInput").value.trim();
    if (!p) return;
    if (text.split(/\s+/).length < 5) { showToast("请至少写出一句完整英文再提交精批"); return; }
    const btn = $("#gradeWritingBtn");
    btn.disabled = true;
    btn.textContent = "AI 正在精批…";
    try {
      const res = await api("/api/writing/grade", {
        method: "POST",
        body: JSON.stringify({
          passage_id: p.id,
          passage_title: p.title,
          prompt_text: p.writing_prompt,
          user_text: text,
          discipline: p.discipline_label || p.discipline,
        }),
      });
      renderGradingResult(res.submission.feedback);
      p.submissions = [res.submission, ...(p.submissions || [])];
      renderSubmissionHistory(p.submissions);
      p.progress.write = true;
      updateStepperDots(p.progress);
      updateTopStats(res.stats);
      loadPassages();
      scheduleSilentCloudSync();
      showToast("AI 精批完成！");
    } catch (err) {
      showToast(err.message, 4500);
    } finally {
      btn.disabled = false;
      btn.textContent = "提交 AI 精批与三档改写";
    }
  });

  // Dedicated Cards Studio filter, search, mobile sync & keyboard
  $$("#cardFilterSwitch .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      $$("#cardFilterSwitch .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.cardDueOnly = b.dataset.due === "true";
      loadCards();
    });
  });
  if ($("#cardTagFilter")) {
    $("#cardTagFilter").addEventListener("change", (e) => {
      state.cardTagFilter = e.target.value;
      loadCards();
    });
  }
  if ($("#cardSearchInput")) {
    $("#cardSearchInput").addEventListener("input", (e) => {
      state.cardSearchQuery = e.target.value;
      renderCardLibrary(state.allCardsCache || []);
    });
  }
  if ($("#openMobileSyncBtn")) {
    $("#openMobileSyncBtn").addEventListener("click", openMobileSyncModal);
  }
  if ($("#openMobileSyncFromMenuBtn")) {
    $("#openMobileSyncFromMenuBtn").addEventListener("click", openMobileSyncModal);
  }
  if ($("#spaceOpenSyncBtn")) {
    $("#spaceOpenSyncBtn").addEventListener("click", () => {
      $("#spaceModal")?.classList.add("hidden");
      openMobileSyncModal();
    });
  }
  if ($("#mobileSyncCodeInput")) {
    $("#mobileSyncCodeInput").addEventListener("input", refreshMobileSyncQr);
  }
  if ($("#randomSyncCodeBtn")) {
    $("#randomSyncCodeBtn").addEventListener("click", async () => {
      const prevSpace = state.userSpace;
      const code = generateUniqueSpaceId("nh");
      $("#mobileSyncCodeInput").value = code;
      try {
        await api("/api/space/rename", {
          method: "POST",
          body: JSON.stringify({ new_space: code }),
        });
        migrateLocalHighlights(prevSpace, code);
        setActiveUserSpace(code);
        loadHighlightRecords();
      } catch (_) {}
      refreshMobileSyncQr();
      runCloudCardSync(false);
    });
  }
  if ($("#runCloudSyncBtn")) {
    $("#runCloudSyncBtn").addEventListener("click", () => runCloudCardSync(true));
  }
  if ($("#copySpaceUrlBtn")) {
    $("#copySpaceUrlBtn").addEventListener("click", async () => {
      const url = $("#spaceSyncUrlText")?.textContent || "";
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        showToast("📋 已复制手机全站直达链接，发到微信打开即可直登同书房！");
      } catch (_) {
        showToast("链接：" + url, 4000);
      }
    });
  }
  if ($("#copyMobileUrlBtn")) {
    $("#copyMobileUrlBtn").addEventListener("click", async () => {
      const url = $("#mobileSyncUrlText")?.textContent || "";
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        showToast("📋 已复制手机离线刷卡链接，发到微信打开即可！");
      } catch (_) {
        showToast("链接：" + url, 4000);
      }
    });
  }
  document.addEventListener("keydown", (e) => {
    if (!state.cardsStudioOpen) return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    if (!state.cards.length) return;
    const card = state.cards[state.activeCardIdx];
    if (e.code === "Space") {
      e.preventDefault();
      state.cardFlipped = !state.cardFlipped;
      renderFlashcardStage();
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      speakText(card.front);
    } else if (state.cardFlipped && ["1", "2", "3"].includes(e.key)) {
      const map = { 1: 1, 2: 3, 3: 5 };
      submitCardReview(card.id, map[e.key]);
    }
  });

  // Modals
  $$(".close-modal").forEach((b) => b.addEventListener("click", () => $(`#${b.dataset.close}`).classList.add("hidden")));
  $$(".modal-backdrop").forEach((bg) => bg.addEventListener("click", (e) => { if (e.target === bg) bg.classList.add("hidden"); }));

  $("#openImportBtn").addEventListener("click", () => {
    closeUnifiedMenu();
    updateKeyStatusText();
    $("#importModal").classList.remove("hidden");
  });
  if ($("#openLocalExeModalBtn")) {
    $("#openLocalExeModalBtn").addEventListener("click", () => {
      closeUnifiedMenu();
      closeHelpMenu();
      $("#localExeModal").classList.remove("hidden");
    });
  }
  if ($("#confirmDownloadExeBtn")) {
    $("#confirmDownloadExeBtn").addEventListener("click", () => {
      $("#localExeModal").classList.add("hidden");
      showToast("正在下载本地免安装整合包（26.6MB），解压后双击 EXE 即可自动生成桌面快捷方式", 4000);
    });
  }
  $("#openNewCardBtn").addEventListener("click", () => {
    state.pendingHighlightEditMeta = null;
    $("#newCardFront").value = "";
    $("#newCardBack").value = "";
    $("#newCardCtx").value = "";
    $("#newCardTag").value = "IELTS / Academic";
    $("#newCardModal").classList.remove("hidden");
  });
  $("#toggleExamStudioBtn").addEventListener("click", () => toggleExamStudio(!state.examStudioOpen));
  $("#backToReadingStudioBtn").addEventListener("click", () => toggleExamStudio(false));

  $$("#examModeSwitch .seg-btn").forEach((b) => {
    b.addEventListener("click", async () => {
      stopSpeakingRecording();
      $$("#examModeSwitch .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.examMode = b.dataset.emode;
      $("#examGradingResult").classList.add("hidden");
      syncExamSubWorkspace();
      await loadExamHistory();
    });
  });

  // IELTS Speaking Mock Examiner bindings
  $("#startSpeakingBtn").addEventListener("click", async () => {
    stopSpeakingRecording();
    clearInterval(state.speaking.prepTimerId);
    const btn = $("#startSpeakingBtn");
    const part = $("#speakingPartSelect").value;
    const topicHint = $("#speakingTopicInput").value.trim();
    btn.disabled = true;
    btn.textContent = "🎙 考官正在入场准备题目…";
    try {
      const res = await api("/api/speaking/start", {
        method: "POST",
        body: JSON.stringify({ part, topic_hint: topicHint }),
      });
      const sess = res.session || {};
      const sp = state.speaking;
      sp.active = true;
      sp.mode = part;
      sp.stage = sess.stage || (part === "full" ? "part1" : part);
      sp.topicTitle = sess.topic_title || topicHint || "IELTS Speaking Mock";
      sp.badge = sess.badge || "IELTS Speaking";
      sp.cueCard = sess.cue_card && sess.cue_card.prompt ? sess.cue_card : null;
      sp.vocabBoost = sess.vocab_boost || [];
      sp.recElapsedSec = 0;
      sp.lastAudioUrl = "";
      sp.history = [
        {
          role: "examiner",
          text: sess.examiner_opening || "Good afternoon. Let us begin the speaking test.",
          zh: sess.examiner_opening_zh || "",
          revealed: false,
          showZh: false,
        },
      ];

      $("#speakingActiveRoom").classList.remove("hidden");
      $("#speakingReportBox").classList.add("hidden");
      $("#speakingVocabDrawer").classList.add("hidden");
      $("#speakingTopicTitle").textContent = sp.topicTitle;
      $("#speakingAnswerInput").value = "";
      $("#speakingRecTimer").textContent = "00:00";
      $("#speakingSelfAudioWrap").classList.add("hidden");
      $("#cueCardNotes").value = "";
      $("#prepTimerDisplay").textContent = "准备计时 01:00";
      updateSpeakingWordCount();
      updateSpeakingStageBadge();
      renderSpeakingCueCard();
      renderSpeakingVocab();
      renderSpeakingFeed();

      if ($("#speakingAutoVoice").checked && sess.examiner_opening) {
        speakText(sess.examiner_opening);
      }
      showToast("🎙 模拟考场已开启，请听考官提问后点击开口作答");
    } catch (err) {
      showToast(err.message, 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = "🎙 开启模拟考场";
    }
  });

  $("#toggleSpeakingVocabBtn").addEventListener("click", () => {
    $("#speakingVocabDrawer").classList.toggle("hidden");
  });

  $("#speakingBlindMode").addEventListener("change", () => {
    renderSpeakingFeed();
  });

  $("#startPrepTimerBtn").addEventListener("click", () => {
    const sp = state.speaking;
    clearInterval(sp.prepTimerId);
    sp.prepLeftSec = 60;
    $("#prepTimerDisplay").textContent = `准备计时 ${formatSecClock(sp.prepLeftSec)}`;
    sp.prepTimerId = setInterval(() => {
      sp.prepLeftSec -= 1;
      $("#prepTimerDisplay").textContent = `准备计时 ${formatSecClock(sp.prepLeftSec)}`;
      if (sp.prepLeftSec <= 0) {
        clearInterval(sp.prepTimerId);
        $("#prepTimerDisplay").textContent = "准备时间到 · 请开始 1~2 分钟独白";
        showToast("⏱ 1 分钟准备时间到，请点击「点击开口作答」开始陈述！", 4000);
      }
    }, 1000);
  });

  $("#speakingMicBtn").addEventListener("click", startSpeakingRecording);
  $("#speakingAnswerInput").addEventListener("input", updateSpeakingWordCount);
  $("#clearSpeakingInputBtn").addEventListener("click", () => {
    stopSpeakingRecording();
    state.speaking.recElapsedSec = 0;
    state.speaking.lastAudioUrl = "";
    $("#speakingAnswerInput").value = "";
    $("#speakingRecTimer").textContent = "00:00";
    $("#speakingSelfAudioWrap").classList.add("hidden");
    updateSpeakingWordCount();
  });

  $("#sendSpeakingTurnBtn").addEventListener("click", async () => {
    stopSpeakingRecording();
    const sp = state.speaking;
    if (!sp.active) {
      showToast("请先点击上方「开启模拟考场」");
      return;
    }
    const answer = $("#speakingAnswerInput").value.trim();
    if (answer.split(/\s+/).length < 2) {
      showToast("请先开口作答或输入英文回答后再提交给考官");
      return;
    }

    const duration = sp.recElapsedSec || 0;
    const audioUrl = sp.lastAudioUrl || "";
    const apiHistory = sp.history
      .filter((h) => h.role === "examiner" || h.role === "candidate")
      .map((h) => ({ role: h.role, text: h.text, duration_sec: h.duration_sec || 0 }));

    sp.history.push({ role: "candidate", text: answer, duration_sec: duration, audioUrl });
    sp.recElapsedSec = 0;
    sp.lastAudioUrl = "";
    $("#speakingAnswerInput").value = "";
    $("#speakingRecTimer").textContent = "00:00";
    $("#speakingSelfAudioWrap").classList.add("hidden");
    updateSpeakingWordCount();
    renderSpeakingFeed();

    const btn = $("#sendSpeakingTurnBtn");
    btn.disabled = true;
    btn.textContent = "考官正在听题并思考追问…";
    try {
      const res = await api("/api/speaking/turn", {
        method: "POST",
        body: JSON.stringify({
          mode: sp.mode,
          stage: sp.stage,
          topic_title: sp.topicTitle,
          transcript_history: apiHistory,
          user_answer: answer,
          duration_sec: duration,
        }),
      });
      const turn = res.turn || {};
      if (turn.quick_nudge) {
        sp.history.push({ role: "nudge", text: turn.quick_nudge });
      }
      sp.stage = turn.next_stage || sp.stage;
      if (turn.cue_card && turn.cue_card.prompt) {
        sp.cueCard = turn.cue_card;
        renderSpeakingCueCard();
      }
      if (turn.examiner_reply) {
        sp.history.push({
          role: "examiner",
          text: turn.examiner_reply,
          zh: turn.examiner_reply_zh || "",
          revealed: false,
          showZh: false,
        });
      }
      updateSpeakingStageBadge();
      renderSpeakingFeed();
      if ($("#speakingAutoVoice").checked && turn.examiner_reply) {
        speakText(turn.examiner_reply);
      }
      if (sp.stage === "finished") {
        showToast("本场考官提问已完成，请点击右上角「结束并生成四维成绩单」查看得分！", 4500);
      }
    } catch (err) {
      showToast(err.message, 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = "提交回答 → 考官追问";
    }
  });

  $("#finishSpeakingBtn").addEventListener("click", async () => {
    stopSpeakingRecording();
    const sp = state.speaking;
    const cleanHistory = sp.history
      .filter((h) => h.role === "examiner" || h.role === "candidate")
      .map((h) => ({ role: h.role, text: h.text, duration_sec: h.duration_sec || 0 }));
    const hasCandidate = cleanHistory.some((h) => h.role === "candidate");
    if (!hasCandidate) {
      showToast("请先至少完成 1 轮口语作答再生成考官成绩单");
      return;
    }

    const btn = $("#finishSpeakingBtn");
    btn.disabled = true;
    btn.textContent = "考官正在按四维标准打分…";
    try {
      const res = await api("/api/speaking/evaluate", {
        method: "POST",
        body: JSON.stringify({
          mode: sp.mode,
          topic_title: sp.topicTitle,
          transcript_history: cleanHistory,
        }),
      });
      renderSpeakingReport(res.record.feedback, res.record.prompt_title);
      if (res.stats) updateTopStats(res.stats);
      await loadExamHistory();
      scheduleSilentCloudSync();
      $("#speakingReportBox").scrollIntoView({ behavior: "smooth", block: "start" });
      showToast("雅思口语四维成绩单已生成，并自动同步至「📜 足迹」！");
    } catch (err) {
      showToast(err.message, 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = "📊 结束并生成四维成绩单";
    }
  });

  $("#examPromptSelect").addEventListener("change", applySelectedExamPrompt);
  $$("#examSourceModeToggle .seg-btn").forEach((b) =>
    b.addEventListener("click", () => {
      state.examSourceMode = b.dataset.smode === "ai_mock" ? "ai_mock" : "web_real";
      state.examChipBatch = 0;
      syncExamSourceModeUI();
      renderExamQuickChips();
    })
  );
  $("#refreshExamChipsBtn").addEventListener("click", () => {
    state.examChipBatch += 1;
    renderExamQuickChips();
  });
  $("#examAgentGenBtn").addEventListener("click", () => triggerExamAgentPrompt(null, $("#examAgentGenBtn")));

  // Dedicated Listening & Reading Drill Bank bindings
  $$("#drillSourceModeToggle .seg-btn").forEach((b) =>
    b.addEventListener("click", () => {
      state.drill.sourceMode = b.dataset.smode === "ai_mock" ? "ai_mock" : "web_real";
      state.drill.chipBatch = 0;
      syncDrillSourceModeUI();
      renderDrillQuickChips();
    })
  );
  $("#refreshDrillChipsBtn").addEventListener("click", () => {
    state.drill.chipBatch += 1;
    renderDrillQuickChips();
  });
  $("#drillAgentGenBtn").addEventListener("click", () => triggerDrillAgent($("#drillAgentGenBtn")));
  if ($("#drillBackToHubBtn")) {
    $("#drillBackToHubBtn").addEventListener("click", showDrillHub);
  }
  if ($("#drillNextSetBtn")) {
    $("#drillNextSetBtn").addEventListener("click", () => {
      const list = getFilteredDrillSets();
      if (!list.length) return;
      const curIdx = list.findIndex((d) => d.id === state.drill.activeId);
      const next = list[(curIdx + 1) % list.length];
      if (next) {
        selectDrillSet(next.id, true);
        showToast(`已切换下一篇：${next.section_code || next.title}`);
      }
    });
  }
  if ($("#drillLevelFilter")) {
    $("#drillLevelFilter").addEventListener("change", (e) => {
      state.drill.levelFilter = e.target.value;
      renderDrillCatalog();
    });
  }
  if ($("#drillAgentSection")) {
    $("#drillAgentSection").addEventListener("change", (e) => {
      const opt = e.target.selectedOptions?.[0];
      if (opt && opt.dataset.lvl && $("#drillAgentLevel")) {
        $("#drillAgentLevel").value = opt.dataset.lvl;
      }
    });
  }
  $$("#drillExamFilter .drill-exam-bigtab").forEach((b) =>
    b.addEventListener("click", () => {
      state.drill.examFilter = b.dataset.dexam;
      state.drill.chipBatch = 0;
      syncDrillExamUiMeta();
      renderDrillCatalog();
      renderDrillQuickChips();
    })
  );
  $$("#drillSkillFilter .seg-btn").forEach((b) =>
    b.addEventListener("click", () => {
      $$("#drillSkillFilter .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      state.drill.skillFilter = b.dataset.dskill;
      renderDrillCatalog();
    })
  );
  $$("#drillSpeedGroup .chip").forEach((c) =>
    c.addEventListener("click", () => {
      state.drill.rate = Number(c.dataset.drate || 0.92);
      const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
      syncDrillSpeedUI(item);
    })
  );
  if ($("#drillReadQuestionsToggle")) {
    $("#drillReadQuestionsToggle").addEventListener("change", (e) => {
      state.drill.includeQuestions = Boolean(e.target.checked);
      const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
      syncDrillSpeedUI(item);
    });
  }
  $$("#drillQPauseWrap [data-qpause]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sec = Number(btn.dataset.qpause) === 8 ? 8 : 13;
      state.cet6QuestionPauseSec = sec;
      localStorage.setItem("nh_cet6_q_pause_sec", String(sec));
      const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
      syncDrillSpeedUI(item);
      showToast(sec === 13 ? "已切换为六级官方 13 秒题间停顿" : "已切换为 8 秒紧凑题间停顿");
    });
  });
  if ($("#drillBlindStemToggle")) {
    $("#drillBlindStemToggle").addEventListener("change", (e) => {
      state.drill.blindStemMode = Boolean(e.target.checked);
      state.drill.revealedStems = new Set();
      renderActiveDrill();
    });
  }
  const dAudioPlayer = $("#drillAudioPlayer");
  if (dAudioPlayer) {
    dAudioPlayer.addEventListener("timeupdate", () => {
      if (state.activeSegmentStopAt !== null && dAudioPlayer.currentTime >= state.activeSegmentStopAt - 0.03) {
        dAudioPlayer.pause();
        state.activeSegmentStopAt = null;
        setDrillAudioStatus("");
      }
    });
    dAudioPlayer.addEventListener("ended", () => {
      state.activeSegmentStopAt = null;
      setDrillAudioStatus("");
    });
  }
  if ($("#drillAddToLibraryBtn")) {
    $("#drillAddToLibraryBtn").addEventListener("click", importActiveDrillToLibrary);
  }
  $("#drillPlayAudioBtn").addEventListener("click", () => {
    playDrillAudio(null);
  });
  $("#drillStopAudioBtn").addEventListener("click", stopAudio);
  $("#drillToggleScriptBtn").addEventListener("click", () => {
    state.drill.showScript = !state.drill.showScript;
    renderActiveDrill();
  });
  $("#drillResetBtn").addEventListener("click", () => {
    hideSelectionPopover();
    state.drill.answers = {};
    state.drill.submitted = false;
    const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
    if (item && typeof clearDrillMarks === "function") {
      clearDrillMarks(item.id, false);
    }
    if (item) {
      clearAiExplainEntry(`drill:${item.id}`);
    }
    state.drill.showScript = item ? item.skill !== "listening" : true;
    if (typeof drillTimer !== "undefined" && item) {
      drillTimer.reset({
        mode: "up",
        targetSec: getDrillSuggestedSeconds(item),
        autoStart: true,
      });
    }
    renderActiveDrill();
    showToast("已清空作答与标注，计时已重置，可重新刷本套题");
  });
  $("#drillAiExplainAllBtn")?.addEventListener("click", () => {
    triggerActiveDrillAiExplain(null);
  });
  $("#drillSubmitBtn").addEventListener("click", async () => {
    const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
    if (!item) return;
    const qs = item.questions || [];
    const total = qs.length;
    const answered = Object.keys(state.drill.answers).length;
    if (answered < total) {
      showToast(`还有 ${total - answered} 题未选择，请全部作答后再核验`);
      return;
    }
    let durationSec = 0;
    if (typeof drillTimer !== "undefined") {
      drillTimer.pause(false);
      durationSec = drillTimer.getElapsedSeconds();
    }
    state.drill.submitted = true;
    state.drill.showScript = true;
    renderActiveDrill();
    dismissContextTip("exam");
    completeStarterTask("exam");

    let right = 0;
    qs.forEach((q, qi) => {
      if (state.drill.answers[qi] === q.answer) right += 1;
    });
    const pct = total ? Math.round((right / total) * 100) : 0;
    // Automatically sync exam drill completion into 📜 足迹 and drill recent history!
    try {
      const compRes = await api("/api/completions", {
        method: "POST",
        body: JSON.stringify({
          module: "exam_drill",
          item_id: item.id,
          title: item.title,
          subtitle: `${item.year_group || ""} · ${item.section_code || item.badge || ""}`.replace(/^\s*·\s*/, ""),
          score_badge: `${right} / ${total} (${pct}%)`,
          mastery: pct >= 80 ? "mastered" : "done",
          note: item.source_note ? item.source_note.slice(0, 80) : "",
          snapshot: {
            exam: item.exam || "cet6",
            skill: item.skill || "listening",
            drill_id: item.id,
            ...(durationSec > 0 ? { duration_sec: durationSec } : {}),
          },
        }),
      });
      if (compRes.stats) updateTopStats(compRes.stats);
      scheduleSilentCloudSync();
      const saveBtn = $("#saveDrillDoneBtn");
      if (saveBtn) {
        saveBtn.classList.remove("btn-warm");
        saveBtn.classList.add("btn-saved");
        saveBtn.textContent = "✓ 已自动同步至足迹";
      }
      loadDrillRecentHistory();
    } catch (_) {}
    const durTip = durationSec > 0 ? `（耗时 ${formatDurationMmSs(durationSec)}）` : "";
    showToast(`✅ 已完成自动判分并同步至「📜 足迹」${durTip}！原文与选项现已开放划词记录。`);
  });
  $("#exitReviseBannerBtn")?.addEventListener("click", () => {
    $("#examReviseBanner")?.classList.add("hidden");
  });
  $("#examAnswerInput").addEventListener("input", (e) => {
    const raw = e.target.value;
    const words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
    $("#examWordCounter").textContent = `${words} 词`;
    if (
      e.isTrusted &&
      raw.trim().length > 0 &&
      typeof writingTimer !== "undefined" &&
      !writingTimer.isRunning() &&
      !writingTimer.manuallyPaused &&
      writingTimer.getElapsedSeconds() === 0
    ) {
      writingTimer.start();
    }
  });

  $("#submitExamGradeBtn").addEventListener("click", async () => {
    const promptVal = $("#examPromptInput").value.trim();
    const userVal = $("#examAnswerInput").value.trim();
    if (promptVal.length < 6) {
      showToast("请先选择内置题目或粘贴完整题干/中文原文");
      return;
    }
    if (userVal.split(/\s+/).length < 6) {
      showToast("请至少写出一段完整英文作答再提交批改");
      return;
    }
    const sel = $("#examPromptSelect");
    const chosen = state.examPrompts.find((p) => p.id === sel.value);
    const title = chosen ? chosen.title : "自定义真题练习";

    let writeDurationSec = 0;
    if (typeof writingTimer !== "undefined") {
      writingTimer.pause(false);
      writeDurationSec = writingTimer.getElapsedSeconds();
    }
    state.lastExamWriteDurationSec = writeDurationSec;

    const btn = $("#submitExamGradeBtn");
    btn.disabled = true;
    btn.textContent = "考官级 AI 正在逐项精批（约 10~15 秒）…";
    try {
      const res = await api("/api/exam-studio/grade", {
        method: "POST",
        body: JSON.stringify({
          mode: state.examMode,
          prompt_title: title,
          prompt_text: state.examMode === "cet6_translation" ? "六级段落翻译" : promptVal,
          source_zh: state.examMode === "cet6_translation" ? promptVal : "",
          user_text: userVal,
          duration_sec: writeDurationSec,
        }),
      });
      state.examActiveModelTab = "polished";
      $("#examReviseBanner")?.classList.add("hidden");
      renderExamGradingResult(res.record.feedback);
      if (res.stats) updateTopStats(res.stats);
      dismissContextTip("exam");
      completeStarterTask("exam");
      await loadExamHistory();
      scheduleSilentCloudSync();
      showToast("考官级精批完成，已自动存入本板块历史档案与「📜 足迹」！");
    } catch (err) {
      showToast(err.message, 4500);
    } finally {
      btn.disabled = false;
      btn.textContent = "提交考官级 AI 精批";
    }
  });

  $("#openSpaceBtn").addEventListener("click", () => {
    closeUnifiedMenu();
    $("#spaceCodeInput").value = state.userSpace === "default" ? "" : state.userSpace;
    $("#spaceModal").classList.remove("hidden");
  });
  $("#randomSpaceBtn").addEventListener("click", () => {
    $("#spaceCodeInput").value = generateUniqueSpaceId("nh");
  });
  $("#renameSpaceBtn")?.addEventListener("click", async () => {
    const raw = sanitizeClientSpace($("#spaceCodeInput").value);
    if (raw.length < 2 || raw === "default") {
      showToast("请输入至少 2 位自定义书房号（不能为 default）");
      return;
    }
    if (raw === state.userSpace) {
      showToast(`当前书房号已经是：${raw}`);
      return;
    }
    const prevSpace = state.userSpace;
    const btn = $("#renameSpaceBtn");
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = "迁移改名中…";
    try {
      const res = await api("/api/space/rename", {
        method: "POST",
        body: JSON.stringify({ new_space: raw }),
      });
      const finalSpace = res.new_space || raw;
      migrateLocalHighlights(prevSpace, finalSpace);
      setActiveUserSpace(finalSpace);
      $("#spaceModal").classList.add("hidden");
      state.bootstrap = await api("/api/bootstrap");
      loadHighlightRecords();
      loadDrillMarks();
      updateTopStats(state.bootstrap.stats);
      $("#rhythmNoteInput").value = state.bootstrap.stats.today_note || "";
      updateKeyStatusText();
      updateApiInlineHint();
      await loadPassages();
      if (state.passages.length > 0) await selectPassage(state.passages[0].id);
      if (state.cardsStudioOpen) await loadCards();
      if (state.booksStudioOpen) await loadBooksShelf();
      scheduleSilentCloudSync();
      showToast(`✓ 已将当前书房改名为：${finalSpace}（全部数据已保留）`, 3200);
    } catch (err) {
      showToast("改名失败：" + err.message, 4000);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });
  $("#switchSpaceBtn").addEventListener("click", async () => {
    const raw = sanitizeClientSpace($("#spaceCodeInput").value);
    if (raw.length < 2 || raw === "default") {
      showToast("请输入至少 2 位有效的书房号（不能为 default）");
      return;
    }
    setActiveUserSpace(raw);
    $("#spaceModal").classList.add("hidden");
    state.bootstrap = await api("/api/bootstrap");
    loadHighlightRecords();
    loadDrillMarks();
    updateTopStats(state.bootstrap.stats);
    $("#rhythmNoteInput").value = state.bootstrap.stats.today_note || "";
    updateKeyStatusText();
    updateApiInlineHint();
    await loadPassages();
    if (state.passages.length > 0) await selectPassage(state.passages[0].id);
    if (state.cardsStudioOpen) await loadCards();
    if (state.booksStudioOpen) await loadBooksShelf();
    showToast(`已切换至书房：${raw}`);
  });

  $("#openSettingsBtn").addEventListener("click", () => {
    closeUnifiedMenu();
    $("#settingsFeedback").textContent = "";
    $("#setApiKey").value = "";
    if ($("#setAsrApiKey")) $("#setAsrApiKey").value = "";
    refreshAsrProviderHint();
    updateAsrKeyStatusText();
    checkCloudCampusWarning();
    $("#settingsModal").classList.remove("hidden");
  });
  $("#setBaseUrl").addEventListener("input", checkCloudCampusWarning);
  $("#jumpToSettingsBtn").addEventListener("click", () => {
    $("#importModal").classList.add("hidden");
    $("#settingsModal").classList.remove("hidden");
  });

  // Import modal tabs
  $$("#importTabSwitch .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      $$("#importTabSwitch .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      const tab = b.dataset.tab;
      $("#importTabDiscover").classList.toggle("hidden", tab !== "discover");
      $("#importTabPaste").classList.toggle("hidden", tab !== "paste");
    });
  });

  // Quick topic chips
  $$("#quickTopicChips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      $("#discoverTopicInput").value = c.dataset.topic;
      if (c.dataset.disc) $("#discoverDisciplineSelect").value = c.dataset.disc;
    });
  });

  // Submit AI Topic Discovery
  $("#submitDiscoverBtn").addEventListener("click", async () => {
    const topic = $("#discoverTopicInput").value.trim();
    if (topic.length < 2) { showToast("请先输入你想探索的具体话题"); return; }
    const sel = $("#discoverDisciplineSelect");
    const discLabel = sel.options[sel.selectedIndex].text;
    const btn = $("#submitDiscoverBtn");
    btn.disabled = true;
    btn.textContent = "正在检索真实学术文献并由 AI 编写精读篇（约 10~15 秒）…";
    try {
      const res = await api("/api/passages/discover", {
        method: "POST",
        body: JSON.stringify({
          topic,
          discipline: sel.value,
          discipline_label: discLabel,
          target_level: $("#discoverLevelSelect").value,
          search_real_papers: $("#discoverSearchPapers").checked,
        }),
      });
      $("#importModal").classList.add("hidden");
      $("#discoverTopicInput").value = "";
      updateTopStats(res.stats);
      await loadPassages();
      await selectPassage(res.passage.id);
      switchStep("listen");
      scheduleSilentCloudSync();
      showToast(`已生成「${topic}」专属精读短文！`);
    } catch (err) {
      showToast(err.message, 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = "✦ 自动寻源并生成精读篇";
    }
  });

  // Submit manual paste
  $("#submitImportBtn").addEventListener("click", async () => {
    const raw = $("#importRawText").value.trim();
    if (raw.length < 15) { showToast("请粘贴至少一句完整英文"); return; }
    const sel = $("#importDisciplineSelect");
    const discLabel = sel.options[sel.selectedIndex].text;
    const useAi = $("#importUseAi").checked;
    const btn = $("#submitImportBtn");
    btn.disabled = true;
    btn.textContent = useAi ? "AI 正在分段并行拆解全文（约 6~15 秒）…" : "正在离线导入…";
    try {
      const res = await api("/api/passages/import", {
        method: "POST",
        body: JSON.stringify({
          title: $("#importTitle").value.trim() || `${discLabel} · 精读`,
          raw_text: raw,
          discipline: sel.value,
          discipline_label: discLabel,
          category: "custom",
          use_ai: useAi,
        }),
      });
      $("#importModal").classList.add("hidden");
      $("#importRawText").value = "";
      $("#importTitle").value = "";
      updateTopStats(res.stats);
      await loadPassages();
      await selectPassage(res.passage.id);
      state.expandedSentenceIdx = 0;
      switchStep("read");
      scheduleSilentCloudSync();
      const sentCnt = (res.passage.sentences || []).length;
      const vocabCnt = (res.passage.vocab || []).length;
      if (res.ai_parsed) {
        const extra = res.ai_warning ? `（${res.ai_warning}）` : "";
        showToast(`✓ 导入成功！AI 已自动解析 ${sentCnt} 句精读与 ${vocabCnt} 张核心词卡${extra}`, 4600);
      } else if (useAi) {
        showToast(
          `已导入原文，但 AI 自动解析未生效：${res.ai_warning || "请检查 API Key"}。可点击本页「✦ 一键 AI 解析全篇」重试`,
          5500
        );
      } else {
        showToast(`已离线导入 ${sentCnt} 句原文，随时可点击「✦ 一键 AI 解析全篇」补全解析`, 3600);
      }
    } catch (err) {
      showToast(err.message, 4500);
    } finally {
      btn.disabled = false;
      btn.textContent = "导入到我的书架";
    }
  });

  // One-click full-passage AI re-parse on Step 02
  $("#reparsePassageBtn")?.addEventListener("click", async () => {
    const p = state.currentPassage;
    const btn = $("#reparsePassageBtn");
    if (!p || !btn) return;
    btn.disabled = true;
    btn.textContent = "⏳ AI 正在分段解析全篇…";
    try {
      const res = await api(`/api/passages/${p.id}/reparse`, { method: "POST" });
      if (res.passage) {
        state.currentPassage = res.passage;
        state.expandedSentenceIdx = 0;
        renderCurrentPassage();
        await loadPassages();
        scheduleSilentCloudSync();
        const extra = res.ai_warning ? `（${res.ai_warning}）` : "";
        showToast(`✓ AI 已完成全篇 ${(res.passage.sentences || []).length} 句精读拆解与词卡提取！${extra}`, 4200);
      }
    } catch (err) {
      showToast("AI 全篇解析失败：" + err.message, 5000);
    } finally {
      btn.disabled = false;
      renderReadPanel();
    }
  });

  // Settings
  $("#setProvider").addEventListener("change", () => {
    const preset = state.bootstrap.providers[$("#setProvider").value];
    if (preset) {
      if (preset.base_url) $("#setBaseUrl").value = preset.base_url;
      if (preset.default_model) $("#setModel").value = preset.default_model;
    }
    refreshProviderHint();
    checkCloudCampusWarning();
  });

  $("#setAsrProvider")?.addEventListener("change", () => {
    const prov = $("#setAsrProvider").value || "auto";
    const preset = (state.bootstrap.asr_providers || {})[prov];
    if (preset && $("#setAsrBaseUrl")) {
      $("#setAsrBaseUrl").value = preset.base_url || "";
    }
    refreshAsrProviderHint();
  });

  $("#saveSettingsBtn").addEventListener("click", async () => {
    const provider = $("#setProvider").value;
    const base_url = $("#setBaseUrl").value.trim();
    const model = $("#setModel").value.trim();
    const voice = $("#setVoice").value;
    const keyVal = $("#setApiKey").value.trim();

    const asrProvider = $("#setAsrProvider") ? $("#setAsrProvider").value || "auto" : "auto";
    const asrBaseUrl = $("#setAsrBaseUrl") ? $("#setAsrBaseUrl").value.trim() : "";
    const asrKeyVal = $("#setAsrApiKey") ? $("#setAsrApiKey").value.trim() : "";

    // Always store personal API settings privately in this user's own browser localStorage
    const noPersonalKeyMode = provider === "public_free" || provider === "ollama";
    const nextLocal = {
      provider,
      base_url: provider === "public_free" ? "__PUBLIC_FREE__" : base_url,
      model,
      api_key: noPersonalKeyMode ? "" : keyVal || state.localLlm.api_key || "",
    };
    state.localLlm = nextLocal;
    saveLocalLlmConfig(nextLocal);

    const nextAsr =
      asrProvider === "auto"
        ? { provider: "auto", base_url: "", api_key: "" }
        : {
            provider: asrProvider,
            base_url: asrBaseUrl,
            api_key: asrKeyVal || state.localAsr.api_key || "",
          };
    state.localAsr = nextAsr;
    saveLocalAsrConfig(nextAsr);
    localStorage.setItem("nh_tts_voice", voice);

    const payload = {
      llm_provider: provider,
      llm_base_url: base_url,
      llm_model: model,
      asr_provider: asrProvider,
      asr_base_url: asrProvider === "auto" ? "" : asrBaseUrl,
      tts_voice: voice,
      user_discipline: $("#setDiscipline").value,
    };
    const isLocalHost = ["127.0.0.1", "localhost"].includes(window.location.hostname);
    if (keyVal && isLocalHost) payload.llm_api_key = keyVal;
    if (isLocalHost) {
      if (asrProvider === "auto") payload.asr_api_key = "";
      else if (asrKeyVal) payload.asr_api_key = asrKeyVal;
    }

    try {
      const res = await api("/api/settings", { method: "POST", body: JSON.stringify(payload) });
      state.bootstrap.settings = res.settings;
      state.voice = voice;
      $("#voiceSelect").value = state.voice;
      updateKeyStatusText();
      updateAsrKeyStatusText();
      updateApiInlineHint();
      $("#settingsFeedback").style.color = "var(--accent)";
      $("#settingsFeedback").textContent = "✓ 设置已私密保存至你的浏览器本地。";
      showToast("设置已保存");
    } catch (err) {
      $("#settingsFeedback").style.color = "var(--danger)";
      $("#settingsFeedback").textContent = "保存失败：" + err.message;
    }
  });

  $("#testApiBtn").addEventListener("click", async () => {
    const fb = $("#settingsFeedback");
    fb.style.color = "var(--ink-muted)";
    fb.textContent = "正在先保存当前配置并测试连通性…";
    $("#saveSettingsBtn").click();
    setTimeout(async () => {
      try {
        const res = await api("/api/settings/test", { method: "POST" });
        fb.style.color = "var(--accent)";
        fb.textContent = `✓ 连接成功！模型 ${res.model} 返回：${res.reply}`;
      } catch (err) {
        fb.style.color = "var(--danger)";
        fb.textContent = "✗ 连接失败：" + err.message;
      }
    }, 350);
  });

  // Manual / Highlighted card submit
  $("#submitNewCardBtn").addEventListener("click", async () => {
    const front = $("#newCardFront").value.trim();
    const back = $("#newCardBack").value.trim();
    if (!front || !back) { showToast("请填写正面英文与背面释义"); return; }
    const hlMeta = state.pendingHighlightEditMeta;
    const payload = {
      front,
      back,
      phonetic: hlMeta?.phonetic || "",
      context_sentence: $("#newCardCtx").value.trim(),
      tag: $("#newCardTag").value.trim() || "Academic",
      passage_id: hlMeta ? hlMeta.passageId : (state.currentPassage && !state.examStudioOpen ? state.currentPassage.id : ""),
    };
    const ok = await quickAddCard(payload);
    if (ok && hlMeta && hlMeta.contextKey) {
      recordHighlightInSession(hlMeta.contextKey, hlMeta.trayKey, payload);
    }
    state.pendingHighlightEditMeta = null;
    $("#newCardModal").classList.add("hidden");
    if (state.cardsStudioOpen) await loadCards();
  });

  // Completion Save & History Footprint bindings
  $("#openHistoryBtn")?.addEventListener("click", () => openCompletionHistoryModal("all"));
  $("#openHistoryFromMenuBtn")?.addEventListener("click", () => {
    closeUnifiedMenu();
    openCompletionHistoryModal("all");
  });
  $$("#completionFilterTabs .seg-btn").forEach((b) => {
    b.addEventListener("click", () => {
      $$("#completionFilterTabs .seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      loadCompletionHistory(b.dataset.cmod || "all");
    });
  });

  $("#saveListenDoneBtn")?.addEventListener("click", () =>
    saveDailyPassageCompletion("daily_listen", $("#saveListenDoneBtn"))
  );
  $("#saveReadDoneBtn")?.addEventListener("click", () =>
    saveDailyPassageCompletion("daily_read", $("#saveReadDoneBtn"))
  );
  $("#saveWriteDoneBtn")?.addEventListener("click", () =>
    saveDailyPassageCompletion("daily_write", $("#saveWriteDoneBtn"))
  );
  $("#markPassageMasteredBtn")?.addEventListener("click", () =>
    saveDailyPassageCompletion("daily_mastered", $("#markPassageMasteredBtn"))
  );
}

/* ==================== User Completion Policy, History & Redo Footprint ==================== */

function syncDailyCompletionButtons() {
  const p = state.currentPassage;
  const prog = p?.progress || {};
  const setBtn = (sel, done, labelIdle, labelDone) => {
    const b = $(sel);
    if (!b) return;
    b.classList.toggle("btn-saved", Boolean(done));
    b.textContent = done ? labelDone : labelIdle;
  };
  setBtn("#saveListenDoneBtn", prog.listen, "✓ 已完成并保存", "✓ 精听已保存（再次记录）");
  setBtn("#saveReadDoneBtn", prog.read, "✓ 已完成并保存", "✓ 精读已保存（再次记录）");
  setBtn("#saveWriteDoneBtn", prog.write, "✓ 本步已完成并保存", "✓ 输出已保存（再次记录）");
  const mBtn = $("#markPassageMasteredBtn");
  if (mBtn) {
    mBtn.classList.toggle("btn-saved", Boolean(prog.mastered));
    mBtn.classList.toggle("btn-warm", !prog.mastered);
    mBtn.textContent = prog.mastered ? "🏆 本篇已读透" : "🏆 标记本篇已读透";
  }
}

async function saveCompletionRecord(payload, triggerBtn = null) {
  const origText = triggerBtn ? triggerBtn.textContent : "";
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = "保存中…";
  }
  try {
    const res = await api("/api/completions", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (res.stats) updateTopStats(res.stats);
    if (res.progress && state.currentPassage && state.currentPassage.id === payload.item_id) {
      state.currentPassage.progress = res.progress;
      updateStepperDots(res.progress);
      syncDailyCompletionButtons();
      renderCurrentPassage();
      loadPassages();
    }
    if (triggerBtn) {
      triggerBtn.classList.remove("btn-warm", "btn-subtle");
      triggerBtn.classList.add("btn-saved");
      triggerBtn.textContent = "✓ 已保存至足迹";
      triggerBtn.disabled = false;
    }
    scheduleSilentCloudSync();
    const labelMap = {
      daily_listen: "01 精听跟读",
      daily_read: "02 精读拆句",
      daily_write: "03 精炼输出",
      daily_mastered: "整篇已读透",
      exam_drill: "真题刷题",
      exam_writing: "考场写译",
      exam_speaking: "雅思口语",
    };
    showToast(`✓ 已保存完成记录（${labelMap[payload.module] || "学习足迹"}），可随时在右上角「📜 足迹」查看或重做`, 3400);
    return res;
  } catch (err) {
    showToast("保存完成记录失败：" + err.message, 4000);
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = origText;
    }
    return null;
  }
}

async function saveDailyPassageCompletion(module, triggerBtn = null, scoreBadge = "", note = "") {
  const p = state.currentPassage;
  if (!p) return;
  const dp = p.difficulty_profile || {};
  const stepMap = {
    daily_listen: "listen",
    daily_read: "read",
    daily_write: "write",
    daily_mastered: "listen",
  };
  await saveCompletionRecord(
    {
      module,
      item_id: p.id,
      title: p.title,
      subtitle: `${dp.label || ""} · ${dp.material_short || ""}`.replace(/^\s*·\s*|\s*·\s*$/g, ""),
      score_badge: scoreBadge || (module === "daily_mastered" ? "🏆 已读透" : "✓ 已完成"),
      mastery: module === "daily_mastered" ? "mastered" : "done",
      note: note || p.subtitle || "",
      snapshot: {
        passage_id: p.id,
        step: stepMap[module] || "listen",
      },
    },
    triggerBtn
  );
}

function openCompletionHistoryModal(defaultModule = "all") {
  const modal = $("#completionHistoryModal");
  if (!modal) return;
  $$("#completionFilterTabs .seg-btn").forEach((x) => {
    x.classList.toggle("active", (x.dataset.cmod || "all") === defaultModule);
  });
  modal.classList.remove("hidden");
  loadCompletionHistory(defaultModule);
}

async function loadCompletionHistory(moduleFilter = "all") {
  const listEl = $("#completionHistoryList");
  if (!listEl) return;
  listEl.innerHTML = `<div class="hint-note" style="padding:18px;text-align:center;">正在载入学习足迹…</div>`;
  try {
    const res = await api(`/api/completions?module=${encodeURIComponent(moduleFilter)}&limit=80`);
    const sum = res.summary || {};
    if ($("#compStatTotal")) $("#compStatTotal").textContent = String(sum.total_records || 0);
    if ($("#compStatMastered")) $("#compStatMastered").textContent = String(sum.mastered_passages || 0);
    if ($("#compStatToday")) $("#compStatToday").textContent = String(sum.today_count || 0);

    const recs = res.records || [];
    if (!recs.length) {
      listEl.innerHTML = `
        <div class="hint-note" style="padding:26px 14px;text-align:center;">
          暂无已保存的完成记录。<br/>
          在精听/精读/输出、真题刷题交卷或写译精批后，点击 <strong>「✓ 已完成并保存」</strong> 或 <strong>「🏆 标记已读透」</strong>，这里会自动沉淀你的成长足迹并支持随时重做。
        </div>`;
      return;
    }

    const modLabels = {
      daily_listen: "🎧 01 精听",
      daily_read: "📖 02 精读",
      daily_write: "✍ 03 输出",
      daily_mastered: "🏆 整篇读透",
      exam_drill: "📝 听读刷题",
      exam_writing: "✒ 考场写译",
      exam_speaking: "🎙 雅思口语",
    };

    listEl.innerHTML = recs
      .map((r, i) => {
        const isMastered = r.mastery === "mastered" || r.module === "daily_mastered";
        const timeStr = (r.completed_at || "").replace("T", " ").slice(0, 16);
        const durBadge = renderDurationBadgeHtml(r.snapshot?.duration_sec);
        return `
          <div class="comp-record-card ${isMastered ? "is-mastered" : ""}">
            <div class="comp-record-main">
              <div class="comp-record-meta">
                <span class="badge ${isMastered ? "badge-mastered" : "badge-accent"}">${modLabels[r.module] || r.module}</span>
                ${r.score_badge ? `<span class="badge badge-warm">${esc(r.score_badge)}</span>` : ""}
                ${durBadge}
                <span class="label-muted">${esc(timeStr)}</span>
              </div>
              <div class="comp-record-title">${renderBilingualTitleHtml(r.title)}</div>
              ${r.subtitle || r.note ? `<div class="comp-record-sub">${esc(r.subtitle || r.note)}</div>` : ""}
            </div>
            <div class="comp-record-actions">
              <button type="button" class="btn btn-xs btn-subtle comp-view-btn" data-cidx="${i}">↗ 查看</button>
              <button type="button" class="btn btn-xs btn-primary comp-redo-btn" data-cidx="${i}">↺ 重做</button>
              <button type="button" class="icon-btn comp-del-btn" data-crid="${r.id}" title="彻底删除此条记录">✕</button>
            </div>
          </div>`;
      })
      .join("");

    $$(".comp-view-btn").forEach((b) =>
      b.addEventListener("click", () => revisitCompletionRecord(recs[Number(b.dataset.cidx)], false))
    );
    $$(".comp-redo-btn").forEach((b) =>
      b.addEventListener("click", () => revisitCompletionRecord(recs[Number(b.dataset.cidx)], true))
    );
    $$(".comp-del-btn").forEach((b) =>
      b.addEventListener("click", async () => {
        const resDel = await api(`/api/completions/${b.dataset.crid}`, { method: "DELETE" });
        if (resDel.stats) updateTopStats(resDel.stats);
        if (resDel.progress && state.currentPassage && state.currentPassage.id === resDel.item_id) {
          state.currentPassage.progress = resDel.progress;
          updateStepperDots(resDel.progress);
          syncDailyCompletionButtons();
          renderCurrentPassage();
        }
        await loadPassages();
        if (resDel.module === "exam_writing" || resDel.module === "exam_speaking") {
          loadExamHistory().catch(() => {});
        } else if (resDel.module === "exam_drill") {
          loadDrillRecentHistory().catch(() => {});
        }
        scheduleSilentCloudSync();
        showToast("已彻底删除该条完成记录");
        loadCompletionHistory(moduleFilter);
      })
    );
  } catch (err) {
    listEl.innerHTML = `<div class="hint-note" style="padding:18px;text-align:center;color:var(--danger);">载入失败：${esc(err.message)}</div>`;
  }
}

async function revisitCompletionRecord(rec, redo = false) {
  if (!rec) return;
  $("#completionHistoryModal")?.classList.add("hidden");
  const snap = rec.snapshot || {};

  if (rec.module.startsWith("daily_")) {
    const pid = snap.passage_id || rec.item_id;
    const modToResetStep = {
      daily_listen: "listen",
      daily_read: "read",
      daily_write: "write",
      daily_review: "review",
      daily_mastered: "mastered",
    };
    const modToTargetTab = {
      daily_listen: "listen",
      daily_read: "read",
      daily_write: "write",
      daily_review: "review",
      daily_mastered: "listen",
    };
    const resetStep = modToResetStep[rec.module] || snap.step || "listen";
    const targetTab = modToTargetTab[rec.module] || snap.step || "listen";
    try {
      if (redo) {
        // Scoped reset: ONLY reset this single module step without touching other steps of the same passage
        const rst = await api(`/api/passages/${encodeURIComponent(pid)}/reset`, {
          method: "POST",
          body: JSON.stringify({ step: resetStep }),
        });
        if (rst.stats) updateTopStats(rst.stats);
        await loadPassages();
      }
      await selectPassage(pid);
      switchStep(targetTab);
      if (redo) {
        if (targetTab === "listen") {
          state.listenMode = "blind";
          state.revealedListenSet = new Set();
          state.listenQAnswers = {};
          state.listenQSubmitted = false;
          state.listenRevealedQStems = new Set();
          $$("#listenModeSwitch .seg-btn").forEach((x) => x.classList.toggle("active", x.dataset.mode === "blind"));
          renderListenPanel();
        } else if (targetTab === "read") {
          state.expandedSentenceIdx = -1;
          renderReadPanel();
        } else if (targetTab === "write") {
          renderWritePanel();
        }
        const labelMap = {
          listen: "01 精听跟读",
          read: "02 精读拆句",
          write: "03 精炼输出",
          mastered: "整篇读透标记",
        };
        showToast(`↺ 已仅重置「${labelMap[resetStep] || resetStep}」，同篇其他板块完成状态不受影响`);
      }
    } catch (err) {
      showToast("无法定位该篇文章（可能已被删除）：" + err.message, 4000);
    }
    return;
  }

  if (rec.module === "exam_drill") {
    await setMainView("exam");
    await switchExamMode("exam_drill");
    const did = snap.drill_id || rec.item_id;
    const found = state.drill.sets.find((d) => d.id === did);
    if (found) {
      state.drill.examFilter = found.exam || state.drill.examFilter;
      syncDrillExamUiMeta();
      selectDrillSet(found.id, true);
      showToast(redo ? "↺ 已清空答案，开始重做本套真题！" : "已打开对应套卷");
    } else {
      showToast("未在当前题库中找到该套卷");
    }
    return;
  }

  if (rec.module === "exam_writing") {
    const mode = snap.exam_mode || "ielts_writing";
    await setMainView("exam");
    await switchExamMode(mode);
    const matchedRec = snap.exam_record_id
      ? (state.examHistoryCache || []).find((x) => Number(x.id) === Number(snap.exam_record_id))
      : null;
    if (matchedRec) {
      $("#examPromptInput").value =
        matchedRec.mode === "cet6_translation"
          ? matchedRec.source_zh || matchedRec.prompt_text
          : matchedRec.prompt_text;
      $("#examAnswerInput").value = redo ? "" : matchedRec.user_text || "";
      $("#examAnswerInput").dispatchEvent(new Event("input"));
      if (redo) {
        $("#examReviseBanner")?.classList.add("hidden");
        $("#examGradingResult")?.classList.add("hidden");
        $("#examAnswerInput")?.focus();
        showToast("↺ 已载入原题并清空作答框，开始新一轮重写/重译！");
      } else {
        renderExamGradingResult(matchedRec.feedback);
        if ($("#examReviseBanner")) {
          $("#examReviseBanner").classList.remove("hidden");
          $("#examReviseBannerText").textContent = `✏ 已恢复历史稿（${matchedRec.feedback?.score_badge || "已批"}）`;
        }
        $("#examAnswerInput")?.focus();
        showToast("已恢复原题、原稿与批改对照，可直接修改再提交！");
      }
      return;
    }
    if (snap.prompt_id && snap.prompt_id !== "__custom__" && $("#examPromptSelect")) {
      const hasOpt = Array.from($("#examPromptSelect").options).some((o) => o.value === snap.prompt_id);
      $("#examPromptSelect").value = hasOpt ? snap.prompt_id : "__custom__";
      applySelectedExamPrompt();
    }
    if (snap.source_zh || snap.prompt_text) {
      $("#examPromptInput").value = mode === "cet6_translation" ? snap.source_zh || snap.prompt_text : snap.prompt_text;
    }
    if ($("#examAnswerInput")) {
      $("#examAnswerInput").value = redo ? "" : snap.user_text || "";
      $("#examAnswerInput").dispatchEvent(new Event("input"));
    }
    if (redo) {
      $("#examReviseBanner")?.classList.add("hidden");
      $("#examGradingResult")?.classList.add("hidden");
      $("#examAnswerInput")?.focus();
      showToast("↺ 已载入原题并清空作答框，开始新一轮重写/重译！");
    }
    return;
  }

  if (rec.module === "exam_speaking") {
    await setMainView("exam");
    await switchExamMode("ielts_speaking");
    if (snap.speaking_mode && $("#speakingPartSelect")) {
      $("#speakingPartSelect").value = snap.speaking_mode;
    }
    if (snap.topic_title && $("#speakingTopicInput")) {
      $("#speakingTopicInput").value = snap.topic_title;
    }
    showToast(redo ? "已填好同款口语话题，点击「开启模拟考场」即可重练！" : "已定位至口语考场");
  }
}

/* ==================== Phase 2: Minimalist English Books Library & Immersive Reader ==================== */

function applyBookTypography() {
  const fs = Math.max(14, Math.min(24, Math.round(Number(state.books.fontSize) || 18)));
  const lh = Math.max(1.5, Math.min(2.3, Number(state.books.lineHeight) || 1.9));
  state.books.fontSize = fs;
  state.books.lineHeight = lh;
  document.documentElement.style.setProperty("--book-font-size", `${fs}px`);
  document.documentElement.style.setProperty("--book-line-height", String(lh));
  if ($("#bookFontRange")) $("#bookFontRange").value = String(fs);
  if ($("#bookFontVal")) $("#bookFontVal").textContent = `${fs}px`;
  $$("#bookLineHeightGroup .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", Math.abs(Number(btn.dataset.lh) - lh) < 0.06);
  });
}

async function loadBooksShelf() {
  try {
    const res = await api("/api/books");
    state.books.list = res.books || [];
    renderBooksShelf();
  } catch (err) {
    showToast("载入个人书架失败：" + err.message, 3200);
  }
}

function renderBooksShelf() {
  const list = state.books.list || [];
  const countEl = $("#booksShelfCount");
  const emptyEl = $("#booksEmptyState");
  const gridEl = $("#booksShelfGrid");
  if (countEl) countEl.textContent = `${list.length}`;
  if (!emptyEl || !gridEl) return;

  if (!list.length) {
    emptyEl.classList.remove("hidden");
    gridEl.classList.add("hidden");
    gridEl.innerHTML = "";
    return;
  }

  emptyEl.classList.add("hidden");
  gridEl.classList.remove("hidden");
  gridEl.innerHTML = list
    .map((b) => {
      const chNum = (Number(b.current_chapter) || 0) + 1;
      const total = Math.max(1, Number(b.total_chapters) || 1);
      const pct = Math.max(0, Math.min(100, Math.round((Number(b.overall_progress) || 0) * 100)));
      const started = b.current_chapter > 0 || b.current_progress > 0.02;
      const badgeText = b.level_badge || "Classic";
      return `
        <article class="book-shelf-card" data-book-card="${esc(b.id)}">
          <div>
            <div class="book-shelf-top">
              <h4 class="book-shelf-title">${esc(b.title)}</h4>
              <span class="badge badge-subtle" style="flex-shrink:0;">${esc(badgeText)}</span>
            </div>
            <div class="book-shelf-author">${esc(b.author || "Unknown Author")}</div>
          </div>
          <div>
            <div class="book-shelf-prog-meta">
              <span>Ch. ${chNum} / ${total}</span>
              <span>${pct}%</span>
            </div>
            <div class="book-prog-track"><div class="book-prog-fill" style="width:${pct}%;"></div></div>
          </div>
          <div class="book-shelf-actions">
            <button type="button" class="btn btn-primary btn-sm" data-open-book="${esc(b.id)}">${started ? "继续阅读 →" : "开始阅读 →"}</button>
            <button type="button" class="book-del-btn" data-delete-book="${esc(b.id)}" title="移除" aria-label="删除书籍">🗑</button>
          </div>
        </article>
      `;
    })
    .join("");
}

async function searchOpenBooks(query) {
  const q = String(query || "").trim();
  const statusEl = $("#bookSearchStatus");
  const boxEl = $("#bookSearchResults");
  const btn = $("#bookSearchBtn");
  if (!q) {
    showToast("请输入书名或作者");
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = "…";
  }
  if (statusEl) {
    statusEl.classList.remove("hidden");
    statusEl.textContent = `Searching "${q}"…`;
  }

  try {
    const res = await api(`/api/books/search?q=${encodeURIComponent(q)}&limit=8`);
    const items = res.results || [];
    const notice = res.copyright_notice || null;
    state.books.searchResults = items;

    if (!items.length && notice) {
      if (statusEl) statusEl.classList.add("hidden");
      if (boxEl) {
        boxEl.classList.remove("hidden");
        boxEl.innerHTML = `
          <div class="book-search-res-head">
            <span>Copyright Notice</span>
            <button type="button" class="btn btn-xs btn-subtle" id="bookCloseSearchResBtn">✕</button>
          </div>
          <div class="book-copyright-card">
            <div class="book-search-meta">
              <div class="book-search-title">${esc(notice.title || q)}</div>
              <div class="book-search-sub">
                <span>${esc(notice.author || "")}${notice.year ? ` (${esc(String(notice.year))})` : ""}</span>
                ${notice.genre ? `<span class="badge badge-subtle">${esc(notice.genre)}</span>` : ""}
              </div>
              <div class="book-copyright-desc">${esc(notice.message || "该书受版权保护，公开书库不提供免费全文；可上传个人 .epub / .txt 阅读。")}</div>
            </div>
            <button type="button" class="btn btn-subtle btn-xs" id="bookNoticeUploadBtn">＋ .epub / .txt</button>
          </div>`;
      }
      return;
    }

    if (!items.length) {
      if (statusEl) {
        statusEl.textContent = `No public-domain English match for "${q}". Try uploading a local .epub / .txt.`;
      }
      if (boxEl) {
        boxEl.classList.add("hidden");
        boxEl.innerHTML = "";
      }
      return;
    }
    if (statusEl) statusEl.classList.add("hidden");
    renderBookSearchResults(items);
  } catch (err) {
    if (statusEl) {
      statusEl.classList.remove("hidden");
      statusEl.textContent = `搜索失败：${err.message}`;
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "搜索";
    }
  }
}

function renderBookSearchResults(items) {
  const boxEl = $("#bookSearchResults");
  if (!boxEl) return;
  boxEl.classList.remove("hidden");
  boxEl.innerHTML =
    `<div class="book-search-res-head">
      <span>${items.length} results</span>
      <button type="button" class="btn btn-xs btn-subtle" id="bookCloseSearchResBtn">✕</button>
    </div>` +
    items
      .map(
        (item, idx) => `
      <div class="book-search-item">
        <div class="book-search-meta">
          <div class="book-search-title">${esc(item.title)}</div>
          <div class="book-search-sub">
            <span>${esc(item.author || "Classic Author")}</span>
            <span class="badge badge-subtle">${esc(item.genre || item.level_badge || "Classic")}</span>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-xs" data-import-book-idx="${idx}">＋ 阅读</button>
      </div>`
      )
      .join("");
}

async function importOnlineBookCandidate(idx, triggerBtn = null) {
  const item = (state.books.searchResults || [])[idx];
  if (!item) return;
  const origText = triggerBtn ? triggerBtn.textContent : "";
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = "加载中…";
  }
  try {
    const res = await api("/api/books/import-online", {
      method: "POST",
      body: JSON.stringify({
        candidate_id: item.candidate_id || "",
        title: item.title || "",
        author: item.author || "",
        genre: item.genre || item.level_badge || "",
        level_badge: item.genre || item.level_badge || "",
        source_type: item.source_type || "remote_epub",
        source_id: item.source_id || "",
        source_url: item.source_url || "",
        fallback_url: item.fallback_url || "",
      }),
    });
    const book = res.book;
    if (book && res.chapter) {
      state.books.chapterCache.set(`${book.id}:${res.chapter.chapter_index}`, res.chapter);
    }
    $("#bookSearchResults")?.classList.add("hidden");
    $("#bookSearchStatus")?.classList.add("hidden");
    await loadBooksShelf();
    scheduleSilentCloudSync();
    dismissTip("books");
    showToast(
      res.already_exists
        ? `📖 已在书架中，正在续读《${book.title}》`
        : `✓ 已导入《${book.title}》（共 ${book.total_chapters} 章，仅拉取第 1 章）`
    );
    if (book) {
      await openBookReader(book.id, res.chapter || null);
    }
  } catch (err) {
    showToast(err.message, 4200);
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = origText;
    }
  }
}

async function uploadLocalBookFile(file) {
  if (!file) return;
  const btn = $("#bookUploadBtn");
  const orig = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "解析目录中…";
  }
  try {
    const fd = new FormData();
    fd.append("file", file, file.name);
    const resp = await fetch("/api/books/upload", {
      method: "POST",
      headers: { "X-User-Space": state.userSpace || "default" },
      body: fd,
    });
    if (!resp.ok) {
      let detail = `上传失败 (${resp.status})`;
      try {
        const j = await resp.json();
        if (j.detail) detail = j.detail;
      } catch (_) {}
      throw new Error(detail);
    }
    const res = await resp.json();
    const book = res.book;
    if (book && res.chapter) {
      state.books.chapterCache.set(`${book.id}:${res.chapter.chapter_index}`, res.chapter);
    }
    await loadBooksShelf();
    scheduleSilentCloudSync();
    dismissTip("books");
    showToast(`✓ 已解析《${book.title}》（共 ${book.total_chapters} 章，仅入库第 1 章）`);
    if (book) {
      await openBookReader(book.id, res.chapter || null);
    }
  } catch (err) {
    showToast(err.message, 4200);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig;
    }
    if ($("#bookUploadInput")) $("#bookUploadInput").value = "";
  }
}

async function deleteShelfBook(bookId) {
  const target = (state.books.list || []).find((b) => b.id === bookId);
  const label = target ? `《${target.title}》` : "这本书";
  if (!window.confirm(`确定将 ${label} 从书架移除吗？（本书划词存入的所有 SM-2 复习卡片将完整保留）`)) return;
  try {
    await api(`/api/books/${encodeURIComponent(bookId)}`, { method: "DELETE" });
    for (const k of Array.from(state.books.chapterCache.keys())) {
      if (k.startsWith(`${bookId}:`)) state.books.chapterCache.delete(k);
    }
    await loadBooksShelf();
    scheduleSilentCloudSync();
    showToast(`已从书架移除 ${label}`);
  } catch (err) {
    showToast("删除失败：" + err.message, 3200);
  }
}

/* ==================== Immersive Reader Core ==================== */

function setBookHudVisible(visible) {
  state.books.hudVisible = Boolean(visible);
  $("#bookTopHud")?.classList.toggle("hud-hidden", !visible);
  $("#bookBottomHud")?.classList.toggle("hud-hidden", !visible);
  if (!visible) {
    $("#bookAppearancePanel")?.classList.add("hidden");
    $("#bookAppearanceBtn")?.classList.remove("active");
  }
}

function setBookTocDrawerOpen(open) {
  const drawer = $("#bookTocDrawer");
  if (!drawer) return;
  drawer.classList.toggle("hidden", !open);
  $("#bookOpenTocBtn")?.setAttribute("aria-expanded", String(Boolean(open)));
  if (open) {
    renderBookTocDrawer();
    setTimeout(() => {
      drawer.querySelector(".book-toc-item.active")?.scrollIntoView({ block: "center" });
    }, 30);
  }
}

function renderBookTocDrawer() {
  const b = state.books.activeBook;
  if (!b) return;
  const cachedSet = new Set(b.cached_chapters || []);
  if ($("#bookTocBookTitle")) $("#bookTocBookTitle").textContent = b.title;
  if ($("#bookTocBookMeta")) {
    $("#bookTocBookMeta").textContent = `${b.author || "英文原著"} · 共 ${b.total_chapters} 章 · 已缓存 ${cachedSet.size} 章`;
  }
  const listEl = $("#bookTocList");
  if (!listEl) return;
  const toc = b.toc || [];
  listEl.innerHTML = toc
    .map((ch, idx) => {
      const isCur = idx === state.books.activeChapterIndex;
      const isCached = cachedSet.has(idx) || state.books.chapterCache.has(`${b.id}:${idx}`);
      return `
        <button type="button" class="book-toc-item${isCur ? " active" : ""}" data-toc-idx="${idx}">
          <span class="book-toc-item-title">${idx + 1}. ${esc(ch.title || `Chapter ${idx + 1}`)}</span>
          ${isCached ? '<span class="book-toc-cached-dot" title="已缓存，秒开"></span>' : ""}
        </button>`;
    })
    .join("");
}

function updateBookModeUi() {
  const mode = state.books.readingMode === "page" ? "page" : "scroll";
  state.books.readingMode = mode;
  const view = $("#bookReaderView");
  if (view) view.setAttribute("data-mode", mode);
  if ($("#bookModeIcon")) $("#bookModeIcon").textContent = mode === "page" ? "⇄" : "↕";
  if ($("#bookModeLabel")) $("#bookModeLabel").textContent = mode === "page" ? "左右翻页" : "上下滑动";
  $("#bookModeToggleBtn")?.classList.toggle("active", mode === "page");
}

function updateBookAmbientAndHud() {
  const b = state.books.activeBook;
  const ch = state.books.activeChapter;
  if (!b) return;
  const chIdx = state.books.activeChapterIndex;
  const total = Math.max(1, Number(b.total_chapters) || (b.toc || []).length || 1);
  const chTitle = (ch && ch.title) || (b.toc && b.toc[chIdx] && b.toc[chIdx].title) || `Chapter ${chIdx + 1}`;
  const pct = Math.max(0, Math.min(100, Math.round((state.books.currentProgress || 0) * 100)));

  if ($("#bookAmbientTitle")) $("#bookAmbientTitle").textContent = b.title;
  if ($("#bookAmbientChapter")) $("#bookAmbientChapter").textContent = chTitle;
  if ($("#bookHudTitle")) $("#bookHudTitle").textContent = b.title;
  if ($("#bookHudSub")) $("#bookHudSub").textContent = `${chTitle} (${chIdx + 1}/${total})`;

  const nextIdx = chIdx + 1;
  const hasNext = nextIdx < total;
  const nextReady =
    hasNext &&
    (state.books.chapterCache.has(`${b.id}:${nextIdx}`) ||
      (b.cached_chapters || []).includes(nextIdx));

  if ($("#bookAmbientFooterLeft")) {
    $("#bookAmbientFooterLeft").textContent =
      `第 ${chIdx + 1} / ${total} 章` + (nextReady ? " · 下章已预备" : "");
  }
  if ($("#bookAmbientFooterRight")) {
    $("#bookAmbientFooterRight").textContent =
      state.books.readingMode === "page"
        ? `第 ${state.books.pageIndex + 1} / ${state.books.totalPages} 页 · ${pct}%`
        : `${pct}%`;
  }

  if ($("#bookProgressRange")) $("#bookProgressRange").value = String(pct);
  if ($("#bookHudPct")) $("#bookHudPct").textContent = `${pct}%`;
  if ($("#bookPrevChBtn")) $("#bookPrevChBtn").disabled = chIdx <= 0;
  if ($("#bookNextChBtn")) $("#bookNextChBtn").disabled = !hasNext;

  const scrollNextBar = $("#bookScrollNextBar");
  if (scrollNextBar) {
    scrollNextBar.classList.toggle("hidden", state.books.readingMode === "page");
    if ($("#bookScrollPrevBtn")) $("#bookScrollPrevBtn").disabled = chIdx <= 0;
    const nextBtn = $("#bookScrollNextBtn");
    if (nextBtn) {
      nextBtn.disabled = !hasNext;
      nextBtn.textContent = !hasNext
        ? "全书完"
        : nextReady
        ? "下一章已就绪 · 秒开 →"
        : "继续阅读下一章 →";
    }
  }
}

function scheduleSaveBookProgress(immediate = false) {
  const b = state.books.activeBook;
  if (!b) return;
  const bookId = b.id;
  const payload = {
    current_chapter: state.books.activeChapterIndex,
    current_progress: Math.max(0, Math.min(1, Number(state.books.currentProgress) || 0)),
    reading_mode: state.books.readingMode === "page" ? "page" : "scroll",
  };
  b.current_chapter = payload.current_chapter;
  b.current_progress = payload.current_progress;
  b.reading_mode = payload.reading_mode;
  b.overall_progress = Math.min(1, (payload.current_chapter + payload.current_progress) / Math.max(1, b.total_chapters || 1));

  clearTimeout(state.books.progressSaveTimer);
  const run = async () => {
    try {
      await api(`/api/books/${encodeURIComponent(bookId)}/progress`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      scheduleSilentCloudSync();
    } catch (_) {}
  };
  if (immediate) {
    run();
  } else {
    state.books.progressSaveTimer = setTimeout(run, 1400);
  }
}

function maybePrefetchNextChapter(progressRatio) {
  const b = state.books.activeBook;
  if (!b) return;
  const total = Math.max(1, Number(b.total_chapters) || (b.toc || []).length || 1);
  const nextIdx = state.books.activeChapterIndex + 1;
  if (nextIdx >= total) return;

  // Trigger silent prefetch once reader enters the final 10% (>= 0.90) of current chapter
  if (progressRatio < 0.9) return;

  const cacheKey = `${b.id}:${nextIdx}`;
  if (state.books.chapterCache.has(cacheKey) || state.books.prefetchLock.has(cacheKey)) {
    return;
  }

  state.books.prefetchLock.add(cacheKey);
  api(`/api/books/${encodeURIComponent(b.id)}/chapters/${nextIdx}/prefetch`, {
    method: "POST",
  })
    .then((res) => {
      if (res && res.chapter) {
        state.books.chapterCache.set(cacheKey, res.chapter);
      }
      if (res && Array.isArray(res.cached_chapters) && state.books.activeBook && state.books.activeBook.id === b.id) {
        state.books.activeBook.cached_chapters = res.cached_chapters;
      } else if (state.books.activeBook && state.books.activeBook.id === b.id) {
        const set = new Set(state.books.activeBook.cached_chapters || []);
        set.add(nextIdx);
        state.books.activeBook.cached_chapters = Array.from(set);
      }
      updateBookAmbientAndHud();
    })
    .catch(() => {
      // Silent failure: release lock so a later retry or manual chapter switch can load it
    })
    .finally(() => {
      state.books.prefetchLock.delete(cacheKey);
    });
}

function recomputeBookPagination(targetProgress = null) {
  const stage = $("#bookStage");
  const content = $("#bookReaderContent");
  if (!stage || !content) return;
  if (state.books.readingMode !== "page") {
    content.style.transform = "";
    content.style.removeProperty("--book-col-width");
    content.style.removeProperty("--book-col-gap");
    return;
  }

  const vp = $("#bookViewport");
  if (vp) vp.scrollTop = 0;

  const stageW = Math.max(240, Math.floor(stage.getBoundingClientRect().width));
  const colGap = window.innerWidth <= 600 ? 28 : 44;
  content.style.setProperty("--book-col-width", `${stageW}px`);
  content.style.setProperty("--book-col-gap", `${colGap}px`);
  content.style.transform = "translate3d(0, 0, 0)";

  // Force layout measurement after updating exact column metrics
  const stride = stageW + colGap;
  const scrollW = content.scrollWidth;
  const totalPages = Math.max(1, Math.round((scrollW + colGap) / stride));
  state.books.pageStride = stride;
  state.books.totalPages = totalPages;

  let nextPage = state.books.pageIndex;
  if (targetProgress !== null) {
    nextPage = totalPages <= 1 ? 0 : Math.round(Math.max(0, Math.min(1, targetProgress)) * (totalPages - 1));
  }
  goToBookPage(nextPage, false);
}

function goToBookPage(pageIdx, save = true) {
  const content = $("#bookReaderContent");
  if (!content || state.books.readingMode !== "page") return;
  const total = Math.max(1, state.books.totalPages || 1);
  const clamped = Math.max(0, Math.min(total - 1, pageIdx));
  state.books.pageIndex = clamped;
  content.style.transform = `translate3d(${-clamped * state.books.pageStride}px, 0, 0)`;

  const posRatio = total <= 1 ? 1.0 : clamped / (total - 1);
  const readCoverage = total <= 1 ? 1.0 : (clamped + 1) / total;
  state.books.currentProgress = posRatio;
  updateBookAmbientAndHud();
  maybePrefetchNextChapter(Math.max(posRatio, readCoverage));
  if (save) scheduleSaveBookProgress(false);
}

function applyScrollProgressRestore(progress) {
  const vp = $("#bookViewport");
  if (!vp || state.books.readingMode !== "scroll") return;
  const maxScroll = Math.max(0, vp.scrollHeight - vp.clientHeight);
  const clamped = Math.max(0, Math.min(1, Number(progress) || 0));
  vp.scrollTop = Math.round(maxScroll * clamped);
  state.books.currentProgress = maxScroll <= 20 ? 1.0 : clamped;
  updateBookAmbientAndHud();
  maybePrefetchNextChapter(maxScroll <= 20 ? 1.0 : clamped);
}

function renderActiveBookChapter(chapter, restoreProgress = 0) {
  state.books.activeChapter = chapter;
  const content = $("#bookReaderContent");
  if (!content) return;
  const paras = chapter.paragraphs || [];
  const headingHtml = `<h2 class="book-ch-heading">${esc(chapter.title || `Chapter ${chapter.chapter_index + 1}`)}</h2>`;
  const parasHtml = paras
    .map((p, i) => `<p class="book-para" data-bpidx="${i}">${esc(p)}</p>`)
    .join("");
  content.innerHTML = headingHtml + parasHtml;
  state.books.currentProgress = Math.max(0, Math.min(1, Number(restoreProgress) || 0));
  state.books.pageIndex = 0;

  updateBookModeUi();
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (state.books.readingMode === "page") {
        recomputeBookPagination(restoreProgress);
      } else {
        applyScrollProgressRestore(restoreProgress);
      }
      updateBookAmbientAndHud();
    });
  });
}

async function loadAndShowBookChapter(chapterIndex, restoreProgress = 0) {
  const b = state.books.activeBook;
  if (!b) return;
  stopBookReadAloud();
  hideSelectionPopover();
  const total = Math.max(1, Number(b.total_chapters) || (b.toc || []).length || 1);
  const idx = Math.max(0, Math.min(total - 1, Number(chapterIndex) || 0));
  state.books.activeChapterIndex = idx;

  const cacheKey = `${b.id}:${idx}`;
  const cached = state.books.chapterCache.get(cacheKey);
  if (cached) {
    renderActiveBookChapter(cached, restoreProgress);
    scheduleSaveBookProgress(false);
    return;
  }

  const content = $("#bookReaderContent");
  if (content) {
    content.style.transform = "";
    content.innerHTML = `<div class="book-loading-state">正在按需拉取第 ${idx + 1} 章正文…</div>`;
  }
  updateBookAmbientAndHud();

  try {
    const res = await api(`/api/books/${encodeURIComponent(b.id)}/chapters/${idx}`);
    if (state.books.activeBook?.id !== b.id || state.books.activeChapterIndex !== idx) return;
    if (res.book) {
      state.books.activeBook = { ...state.books.activeBook, ...res.book };
    }
    if (res.chapter) {
      state.books.chapterCache.set(cacheKey, res.chapter);
      renderActiveBookChapter(res.chapter, restoreProgress);
      scheduleSaveBookProgress(false);
    }
  } catch (err) {
    if (content) {
      content.innerHTML = `<div class="book-loading-state">加载第 ${idx + 1} 章失败：${esc(err.message)}</div>`;
    }
    showToast(err.message, 3600);
  }
}

async function openBookReader(bookId, preloadedChapter = null) {
  let book = (state.books.list || []).find((b) => b.id === bookId);
  if (!book) {
    await loadBooksShelf();
    book = (state.books.list || []).find((b) => b.id === bookId);
  }
  if (!book) {
    showToast("未找到该书籍");
    return;
  }

  stopAudio();
  stopBookReadAloud();
  hideSelectionPopover();
  state.books.activeBook = book;
  state.books.readingOpen = true;
  state.books.readingMode = book.reading_mode || localStorage.getItem("nh_book_mode") || "scroll";
  applyBookTypography();
  updateBookModeUi();

  document.documentElement.classList.add("book-reading-immersive");
  document.body.classList.add("book-reading-immersive");
  $("#bookReaderView")?.classList.remove("hidden");
  setBookHudVisible(false);

  const startCh = Math.max(0, Number(book.current_chapter) || 0);
  const startProg = Math.max(0, Math.min(1, Number(book.current_progress) || 0));
  if (preloadedChapter && Number(preloadedChapter.chapter_index) === startCh) {
    state.books.chapterCache.set(`${book.id}:${startCh}`, preloadedChapter);
  }
  await loadAndShowBookChapter(startCh, startProg);
}

function closeBookReader(refreshShelf = true) {
  if (!state.books.readingOpen) return;
  stopBookReadAloud();
  hideSelectionPopover();
  scheduleSaveBookProgress(true);
  state.books.readingOpen = false;
  setBookTocDrawerOpen(false);
  setBookHudVisible(false);
  document.documentElement.classList.remove("book-reading-immersive");
  document.body.classList.remove("book-reading-immersive");
  $("#bookReaderView")?.classList.add("hidden");
  if (refreshShelf && state.booksStudioOpen) {
    loadBooksShelf();
  }
}

function toggleBookReadingMode() {
  const prevProgress = state.books.currentProgress || 0;
  const nextMode = state.books.readingMode === "page" ? "scroll" : "page";
  state.books.readingMode = nextMode;
  localStorage.setItem("nh_book_mode", nextMode);
  updateBookModeUi();
  requestAnimationFrame(() => {
    if (nextMode === "page") {
      recomputeBookPagination(prevProgress);
    } else {
      const content = $("#bookReaderContent");
      if (content) content.style.transform = "";
      applyScrollProgressRestore(prevProgress);
    }
    updateBookAmbientAndHud();
    scheduleSaveBookProgress(false);
  });
  showToast(nextMode === "page" ? "已切换为「左右翻页」模式（支持滑屏与点边缘翻页）" : "已切换为「上下滑动」模式", 2200);
}

function flipBookPageDelta(delta) {
  if (!state.books.readingOpen || state.books.readingMode !== "page") return;
  const next = state.books.pageIndex + delta;
  const totalPages = Math.max(1, state.books.totalPages || 1);
  const totalCh = Math.max(1, state.books.activeBook?.total_chapters || 1);
  if (next >= totalPages) {
    if (state.books.activeChapterIndex + 1 < totalCh) {
      loadAndShowBookChapter(state.books.activeChapterIndex + 1, 0);
    } else {
      showToast("已读到本书最后一页");
    }
    return;
  }
  if (next < 0) {
    if (state.books.activeChapterIndex > 0) {
      loadAndShowBookChapter(state.books.activeChapterIndex - 1, 1);
    } else {
      showToast("已经是第 1 页");
    }
    return;
  }
  goToBookPage(next, true);
}

/* ==================== Whole-Chapter Read Aloud (Edge-TTS + SpeechSynthesis Fallback) ==================== */

function stopBookReadAloud() {
  state.books.ttsRunId += 1;
  state.books.ttsPlaying = false;
  state.books.ttsParagraphIdx = -1;
  if (state.books.ttsAbort) {
    try {
      state.books.ttsAbort.abort();
    } catch (_) {}
    state.books.ttsAbort = null;
  }
  if (state.books.ttsAudio) {
    try {
      state.books.ttsAudio.pause();
      state.books.ttsAudio.src = "";
    } catch (_) {}
  }
  if (window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  }
  $$(".book-para.tts-active").forEach((el) => el.classList.remove("tts-active"));
  const btn = $("#bookReadAloudBtn");
  if (btn) {
    btn.classList.remove("active");
    btn.textContent = "🔊 朗读";
  }
}

function playSingleBookParagraphAudio(text, runId) {
  return new Promise(async (resolve) => {
    const finish = () => resolve();
    if (runId !== state.books.ttsRunId) return finish();

    const speakLocalFallback = () => {
      if (!window.speechSynthesis || runId !== state.books.ttsRunId) return finish();
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = (state.voice || "").includes("GB") ? "en-GB" : "en-US";
        u.rate = state.rate || 1.0;
        u.onend = finish;
        u.onerror = finish;
        window.speechSynthesis.speak(u);
      } catch (_) {
        finish();
      }
    };

    const controller = new AbortController();
    state.books.ttsAbort = controller;
    const tid = setTimeout(() => controller.abort(), 14000);

    try {
      let url = "";
      if (text.length > 300) {
        const resp = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: text.slice(0, 3000), voice: state.voice, rate: state.rate }),
          signal: controller.signal,
        });
        clearTimeout(tid);
        if (!resp.ok || runId !== state.books.ttsRunId) throw new Error("tts err");
        const j = await resp.json();
        url = j.audio_url;
      } else {
        const qs = new URLSearchParams({ text, voice: state.voice, rate: String(state.rate) });
        const resp = await fetch(`/api/tts?${qs.toString()}`, { signal: controller.signal });
        clearTimeout(tid);
        if (!resp.ok || runId !== state.books.ttsRunId) throw new Error("tts err");
        const blob = await resp.blob();
        url = URL.createObjectURL(blob);
      }
      if (runId !== state.books.ttsRunId) return finish();
      if (!state.books.ttsAudio) state.books.ttsAudio = new Audio();
      const audio = state.books.ttsAudio;
      audio.onended = () => {
        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
        finish();
      };
      audio.onerror = () => {
        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
        speakLocalFallback();
      };
      audio.src = url;
      await audio.play();
    } catch (_) {
      clearTimeout(tid);
      if (runId !== state.books.ttsRunId) return finish();
      speakLocalFallback();
    }
  });
}

async function toggleBookReadAloud() {
  if (state.books.ttsPlaying) {
    stopBookReadAloud();
    showToast("已停止本章朗读", 1500);
    return;
  }
  const ch = state.books.activeChapter;
  const paras = (ch && ch.paragraphs) || [];
  if (!paras.length) return;

  stopAudio();
  stopBookReadAloud();
  state.books.ttsPlaying = true;
  const runId = state.books.ttsRunId;
  const btn = $("#bookReadAloudBtn");
  if (btn) {
    btn.classList.add("active");
    btn.textContent = "■ 停止";
  }

  for (let i = 0; i < paras.length; i += 1) {
    if (runId !== state.books.ttsRunId) break;
    state.books.ttsParagraphIdx = i;
    $$(".book-para.tts-active").forEach((el) => el.classList.remove("tts-active"));
    const pEl = $(`#bookReaderContent .book-para[data-bpidx="${i}"]`);
    if (pEl) {
      pEl.classList.add("tts-active");
      if (state.books.readingMode === "scroll") {
        pEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
    await playSingleBookParagraphAudio(paras[i], runId);
  }

  if (runId === state.books.ttsRunId) {
    stopBookReadAloud();
    showToast("本章朗读完成", 1800);
  }
}

/* ==================== Book Library Event Bindings ==================== */

function bindBookLibraryEvents() {
  $("#bookSearchBtn")?.addEventListener("click", () => {
    searchOpenBooks($("#bookSearchInput")?.value || "");
  });
  $("#bookSearchInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      searchOpenBooks($("#bookSearchInput")?.value || "");
    }
  });

  $("#bookQuickChips")?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-book-query]");
    if (!chip) return;
    const q = chip.dataset.bookQuery || "";
    if ($("#bookSearchInput")) $("#bookSearchInput").value = q;
    searchOpenBooks(q);
  });

  $("#bookUploadBtn")?.addEventListener("click", () => {
    $("#bookUploadInput")?.click();
  });
  $("#bookUploadInput")?.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) uploadLocalBookFile(file);
  });

  $("#bookSearchResults")?.addEventListener("click", (e) => {
    if (e.target.closest("#bookCloseSearchResBtn")) {
      $("#bookSearchResults")?.classList.add("hidden");
      return;
    }
    if (e.target.closest("#bookNoticeUploadBtn")) {
      $("#bookUploadInput")?.click();
      return;
    }
    const impBtn = e.target.closest("[data-import-book-idx]");
    if (impBtn) {
      importOnlineBookCandidate(Number(impBtn.dataset.importBookIdx), impBtn);
    }
  });

  $("#booksShelfGrid")?.addEventListener("click", (e) => {
    const delBtn = e.target.closest("[data-delete-book]");
    if (delBtn) {
      e.stopPropagation();
      deleteShelfBook(delBtn.dataset.deleteBook);
      return;
    }
    const openBtn = e.target.closest("[data-open-book]") || e.target.closest("[data-book-card]");
    if (openBtn) {
      const bid = openBtn.dataset.openBook || openBtn.dataset.bookCard;
      if (bid) openBookReader(bid);
    }
  });

  // Scroll progress tracking & 90% silent next-chapter prefetch
  let _scrollRaf = 0;
  $("#bookViewport")?.addEventListener(
    "scroll",
    () => {
      if (!state.books.readingOpen || state.books.readingMode !== "scroll") return;
      if (_scrollRaf) return;
      _scrollRaf = requestAnimationFrame(() => {
        _scrollRaf = 0;
        const vp = $("#bookViewport");
        if (!vp) return;
        const maxScroll = Math.max(0, vp.scrollHeight - vp.clientHeight);
        const ratio = maxScroll <= 20 ? 1.0 : Math.max(0, Math.min(1, vp.scrollTop / maxScroll));
        state.books.currentProgress = ratio;
        updateBookAmbientAndHud();
        maybePrefetchNextChapter(ratio);
        scheduleSaveBookProgress(false);
      });
    },
    { passive: true }
  );

  // Tap center for HUD / tap edges for page flip + touch horizontal swipe
  let touchStartX = 0;
  let touchStartY = 0;
  let touchMoved = false;
  let lastTouchEndAt = 0;
  const viewport = $("#bookViewport");

  viewport?.addEventListener(
    "touchstart",
    (e) => {
      if (!state.books.readingOpen || e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchMoved = false;
    },
    { passive: true }
  );

  viewport?.addEventListener(
    "touchmove",
    (e) => {
      if (!state.books.readingOpen || e.touches.length !== 1) return;
      const dx = Math.abs(e.touches[0].clientX - touchStartX);
      const dy = Math.abs(e.touches[0].clientY - touchStartY);
      if (dx > 10 || dy > 10) touchMoved = true;
    },
    { passive: true }
  );

  viewport?.addEventListener(
    "touchend",
    (e) => {
      if (!state.books.readingOpen || !e.changedTouches.length) return;
      lastTouchEndAt = Date.now();
      const selText = window.getSelection ? window.getSelection().toString().trim() : "";
      if (selText.length > 0 || !$("#selectionPopover")?.classList.contains("hidden")) return;

      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (state.books.readingMode === "page" && Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (state.books.hudVisible) setBookHudVisible(false);
        flipBookPageDelta(dx < 0 ? 1 : -1);
      }
    },
    { passive: true }
  );

  viewport?.addEventListener("click", (e) => {
    if (!state.books.readingOpen) return;
    if (e.target.closest("button, a, input, #bookScrollNextBar")) return;
    if (touchMoved && Date.now() - lastTouchEndAt < 350) return;
    const selText = window.getSelection ? window.getSelection().toString().trim() : "";
    if (selText.length > 0) return;
    if (!$("#selectionPopover")?.classList.contains("hidden")) {
      hideSelectionPopover();
      return;
    }

    const rect = viewport.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);

    if (state.books.readingMode === "page") {
      if (state.books.hudVisible) {
        setBookHudVisible(false);
        return;
      }
      if (relX < 0.28) {
        flipBookPageDelta(-1);
      } else if (relX > 0.72) {
        flipBookPageDelta(1);
      } else {
        setBookHudVisible(true);
      }
    } else {
      setBookHudVisible(!state.books.hudVisible);
    }
  });

  // Top & Bottom HUD controls + Always-visible ambient back button
  $("#bookAmbientBackBtn")?.addEventListener("click", () => closeBookReader(true));
  $("#bookBackBtn")?.addEventListener("click", () => closeBookReader(true));
  $("#bookReadAloudBtn")?.addEventListener("click", () => toggleBookReadAloud());
  $("#bookOpenTocBtn")?.addEventListener("click", () => setBookTocDrawerOpen(true));
  $("#bookTocQuickBtn")?.addEventListener("click", () => setBookTocDrawerOpen(true));
  $("#bookCloseTocBtn")?.addEventListener("click", () => setBookTocDrawerOpen(false));
  $("#bookTocBackdrop")?.addEventListener("click", () => setBookTocDrawerOpen(false));

  $("#bookTocList")?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-toc-idx]");
    if (!item) return;
    const idx = Number(item.dataset.tocIdx);
    setBookTocDrawerOpen(false);
    setBookHudVisible(false);
    loadAndShowBookChapter(idx, 0);
  });

  $("#bookPrevChBtn")?.addEventListener("click", () => {
    if (state.books.activeChapterIndex > 0) {
      loadAndShowBookChapter(state.books.activeChapterIndex - 1, 0);
    }
  });
  $("#bookNextChBtn")?.addEventListener("click", () => {
    const total = state.books.activeBook?.total_chapters || 1;
    if (state.books.activeChapterIndex + 1 < total) {
      loadAndShowBookChapter(state.books.activeChapterIndex + 1, 0);
    }
  });
  $("#bookScrollPrevBtn")?.addEventListener("click", () => {
    if (state.books.activeChapterIndex > 0) {
      loadAndShowBookChapter(state.books.activeChapterIndex - 1, 0);
    }
  });
  $("#bookScrollNextBtn")?.addEventListener("click", () => {
    const total = state.books.activeBook?.total_chapters || 1;
    if (state.books.activeChapterIndex + 1 < total) {
      loadAndShowBookChapter(state.books.activeChapterIndex + 1, 0);
    }
  });

  $("#bookProgressRange")?.addEventListener("input", (e) => {
    const ratio = Math.max(0, Math.min(1, Number(e.target.value) / 100));
    if (state.books.readingMode === "page") {
      const targetPage =
        state.books.totalPages <= 1 ? 0 : Math.round(ratio * (state.books.totalPages - 1));
      goToBookPage(targetPage, true);
    } else {
      applyScrollProgressRestore(ratio);
      scheduleSaveBookProgress(false);
    }
  });

  $("#bookModeToggleBtn")?.addEventListener("click", () => toggleBookReadingMode());

  $("#bookAppearanceBtn")?.addEventListener("click", () => {
    const panel = $("#bookAppearancePanel");
    if (!panel) return;
    const willOpen = panel.classList.contains("hidden");
    panel.classList.toggle("hidden", !willOpen);
    $("#bookAppearanceBtn")?.classList.toggle("active", willOpen);
  });

  $("#bookQuickThemeBtn")?.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "ink" ? "paper" : "ink", true);
  });
  $("#bookPaperThemeBtn")?.addEventListener("click", () => applyTheme("paper", true));
  $("#bookInkThemeBtn")?.addEventListener("click", () => applyTheme("ink", true));

  $("#bookFontRange")?.addEventListener("input", (e) => {
    const keepProg = state.books.currentProgress;
    state.books.fontSize = Number(e.target.value) || 18;
    localStorage.setItem("nh_book_font_size", String(state.books.fontSize));
    applyBookTypography();
    if (state.books.readingMode === "page") {
      requestAnimationFrame(() => recomputeBookPagination(keepProg));
    }
  });
  $$("[data-book-font-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const keepProg = state.books.currentProgress;
      const delta = Number(btn.dataset.bookFontStep) || 0;
      state.books.fontSize = Math.max(14, Math.min(24, Number(state.books.fontSize || 18) + delta));
      localStorage.setItem("nh_book_font_size", String(state.books.fontSize));
      applyBookTypography();
      if (state.books.readingMode === "page") {
        requestAnimationFrame(() => recomputeBookPagination(keepProg));
      }
    });
  });

  $("#bookLineHeightGroup")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-lh]");
    if (!btn) return;
    const keepProg = state.books.currentProgress;
    state.books.lineHeight = Number(btn.dataset.lh) || 1.9;
    localStorage.setItem("nh_book_line_height", String(state.books.lineHeight));
    applyBookTypography();
    if (state.books.readingMode === "page") {
      requestAnimationFrame(() => recomputeBookPagination(keepProg));
    }
  });

  // Resize recalculation for multi-column paged mode
  let _bookResizeTimer = null;
  window.addEventListener("resize", () => {
    if (!state.books.readingOpen || state.books.readingMode !== "page") return;
    clearTimeout(_bookResizeTimer);
    _bookResizeTimer = setTimeout(() => {
      recomputeBookPagination(state.books.currentProgress);
    }, 120);
  });

  // Keyboard shortcuts inside reader
  document.addEventListener("keydown", (e) => {
    if (!state.books.readingOpen) return;
    if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
    if (e.key === "Escape") {
      if (!$("#bookTocDrawer")?.classList.contains("hidden")) {
        setBookTocDrawerOpen(false);
      } else if (state.books.hudVisible) {
        setBookHudVisible(false);
      } else {
        closeBookReader(true);
      }
      return;
    }
    if (state.books.readingMode === "page") {
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        flipBookPageDelta(1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        flipBookPageDelta(-1);
      }
    }
  });

  // Flush reading progress on tab hide/close
  window.addEventListener("pagehide", () => {
    if (state.books.readingOpen && state.books.activeBook) {
      scheduleSaveBookProgress(true);
    }
  });
}

/* ==================== Study Timers (Drill & Writing/Translation) ==================== */

function formatDurationMmSs(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function renderDurationBadgeHtml(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s <= 0) return "";
  return `<span class="badge badge-duration" title="本次作答耗时">⏱ ${formatDurationMmSs(s)}</span>`;
}

function getDrillSuggestedSeconds(item) {
  if (!item) return 10 * 60;
  const exam = String(item.exam || "cet6").toLowerCase();
  const skill = String(item.skill || "reading").toLowerCase();
  const dtype = String(item.drill_type || "mcq").toLowerCase();
  const sec = String(item.section_code || "");
  if (exam === "cet6" && skill === "reading") {
    if (dtype === "banked_cloze" || sec.includes("选词")) return 8 * 60;
    if (dtype === "para_matching" || sec.includes("匹配")) return 15 * 60;
    return 10 * 60;
  }
  if (exam === "ielts" && skill === "reading") {
    return 20 * 60;
  }
  const suggestedMin = Math.max(4, Number(item.suggested_minutes || 6));
  return Math.round(suggestedMin * 60);
}

function createStudyTimer({ pillSel, digitsSel, modeTagSel = null, toggleBtnSel, hideBtnSel, onRender = null }) {
  const timer = {
    mode: "up",
    targetSec: 600,
    accumulatedMs: 0,
    startedAtMs: null,
    intervalId: null,
    hiddenDigits: false,
    manuallyPaused: false,
    pausedByVisibility: false,
    overtimeNotified: false,

    isRunning() {
      return this.startedAtMs !== null;
    },

    getElapsedMs() {
      if (this.startedAtMs === null) return this.accumulatedMs;
      return this.accumulatedMs + Math.max(0, Date.now() - this.startedAtMs);
    },

    getElapsedSeconds() {
      return Math.floor(this.getElapsedMs() / 1000);
    },

    start() {
      if (this.startedAtMs !== null) {
        this.render();
        return;
      }
      this.startedAtMs = Date.now();
      this.manuallyPaused = false;
      this.pausedByVisibility = false;
      clearInterval(this.intervalId);
      this.intervalId = setInterval(() => this.render(), 500);
      this.render();
    },

    pause(isAuto = false) {
      if (this.startedAtMs !== null) {
        this.accumulatedMs += Math.max(0, Date.now() - this.startedAtMs);
        this.startedAtMs = null;
      }
      clearInterval(this.intervalId);
      this.intervalId = null;
      if (isAuto) {
        this.pausedByVisibility = true;
      } else {
        this.manuallyPaused = true;
        this.pausedByVisibility = false;
      }
      this.render();
    },

    togglePause() {
      if (this.isRunning()) this.pause(false);
      else this.start();
    },

    toggleHide() {
      this.hiddenDigits = !this.hiddenDigits;
      this.render();
    },

    setCountdown(seconds, autoStart = false) {
      this.mode = "down";
      this.targetSec = Math.max(60, Math.round(Number(seconds) || 600));
      this.overtimeNotified = false;
      if (autoStart && !this.isRunning()) this.start();
      else this.render();
    },

    setCountUp(autoStart = false) {
      this.mode = "up";
      this.overtimeNotified = false;
      if (autoStart && !this.isRunning()) this.start();
      else this.render();
    },

    toggleMode(targetSeconds = null) {
      if (this.mode === "up") {
        this.setCountdown(targetSeconds || this.targetSec || 600, false);
      } else {
        this.setCountUp(false);
      }
    },

    reset({ mode = "up", targetSec = 600, autoStart = false } = {}) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      this.mode = mode;
      this.targetSec = Math.max(60, Math.round(Number(targetSec) || 600));
      this.accumulatedMs = 0;
      this.startedAtMs = null;
      this.manuallyPaused = false;
      this.pausedByVisibility = false;
      this.overtimeNotified = false;
      if (autoStart) this.start();
      else this.render();
    },

    render() {
      const pill = $(pillSel);
      const digitsEl = $(digitsSel);
      const modeTagEl = modeTagSel ? $(modeTagSel) : null;
      const toggleBtn = $(toggleBtnSel);
      const hideBtn = $(hideBtnSel);
      if (!pill || !digitsEl) return;

      const elapsedSec = this.getElapsedSeconds();
      const running = this.isRunning();
      const isDown = this.mode === "down";
      const remSec = this.targetSec - elapsedSec;
      const isOvertime = isDown && remSec < 0;

      pill.classList.toggle("is-countdown", isDown && !isOvertime);
      pill.classList.toggle("is-overtime", isOvertime && !this.hiddenDigits);
      pill.classList.toggle("is-paused", !running);
      pill.classList.toggle("is-stealth", this.hiddenDigits);

      if (this.hiddenDigits) {
        digitsEl.textContent = running ? "计时中" : "已暂停";
        if (modeTagEl) modeTagEl.textContent = "";
      } else if (isDown) {
        if (remSec >= 0) {
          digitsEl.textContent = formatDurationMmSs(remSec);
          if (modeTagEl) modeTagEl.textContent = "倒计";
        } else {
          digitsEl.textContent = `+${formatDurationMmSs(-remSec)}`;
          if (modeTagEl) modeTagEl.textContent = "超时";
          if (!this.overtimeNotified && running) {
            this.overtimeNotified = true;
            showToast("⏱ 已超出建议时长，请从容作答（不强制交卷）", 3200);
          }
        }
      } else {
        digitsEl.textContent = formatDurationMmSs(elapsedSec);
        if (modeTagEl) modeTagEl.textContent = "正计";
      }

      if (toggleBtn) {
        toggleBtn.textContent = running ? "⏸" : "▶";
        toggleBtn.title = running ? "暂停计时" : "继续计时";
      }
      if (hideBtn) {
        hideBtn.textContent = this.hiddenDigits ? "🙈" : "👁";
        hideBtn.title = this.hiddenDigits ? "恢复显示计时数字" : "隐藏数字（后台静默计时）";
      }
      if (typeof onRender === "function") onRender(this);
    },
  };
  return timer;
}

const drillTimer = createStudyTimer({
  pillSel: "#drillTimerPill",
  digitsSel: "#drillTimerDigits",
  modeTagSel: "#drillTimerModeTag",
  toggleBtnSel: "#drillTimerToggleBtn",
  hideBtnSel: "#drillTimerHideBtn",
});

const writingTimer = createStudyTimer({
  pillSel: "#writingTimerPill",
  digitsSel: "#writingTimerDigits",
  toggleBtnSel: "#writingTimerToggleBtn",
  hideBtnSel: "#writingTimerHideBtn",
  onRender: syncWritingPresetButtonsActive,
});

function getWritingTimerPresetsForMode(mode) {
  if (mode === "ielts_writing") {
    return [
      { key: "ielts_t2", label: "40m", title: "雅思大作文标准倒计时 40:00", sec: 40 * 60 },
      { key: "ielts_t1", label: "20m", title: "雅思小作文标准倒计时 20:00", sec: 20 * 60 },
    ];
  }
  return [
    { key: "cet6_std", label: "30m", title: "六级写作/翻译标准倒计时 30:00", sec: 30 * 60 },
  ];
}

function syncWritingPresetButtonsActive() {
  $$("#writingTimerPresets .timer-preset-btn").forEach((btn) => {
    const sec = Number(btn.dataset.tsec || 0);
    const active = writingTimer.mode === "down" && writingTimer.targetSec === sec;
    btn.classList.toggle("active", active);
  });
}

function refreshWritingTimerPresets(resetTimer = false) {
  const wrap = $("#writingTimerPresets");
  const presets = getWritingTimerPresetsForMode(state.examMode);
  if (wrap) {
    wrap.innerHTML = presets
      .map(
        (p) =>
          `<button type="button" class="timer-preset-btn" data-tsec="${p.sec}" title="${esc(p.title)}">${esc(p.label)}</button>`
      )
      .join("");
    $$("#writingTimerPresets .timer-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sec = Number(btn.dataset.tsec || 1800);
        if (writingTimer.mode === "down" && writingTimer.targetSec === sec) {
          writingTimer.setCountUp(false);
          showToast("已切换为自由正计时", 2000);
        } else {
          writingTimer.setCountdown(sec, true);
          showToast(`已开启考场标准倒计时（${Math.round(sec / 60)} 分钟）`, 2200);
        }
      });
    });
  }
  if (resetTimer) {
    state.lastExamWriteDurationSec = 0;
    const defaultTarget = presets[0]?.sec || 30 * 60;
    writingTimer.reset({ mode: "up", targetSec: defaultTarget, autoStart: false });
  } else {
    syncWritingPresetButtonsActive();
  }
}

function bindStudyTimers() {
  $("#drillTimerModeBtn")?.addEventListener("click", () => {
    const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
    const suggested = getDrillSuggestedSeconds(item);
    drillTimer.toggleMode(suggested);
    const mins = Math.round(suggested / 60);
    showToast(
      drillTimer.mode === "down"
        ? `已切换为题型建议倒计时（${mins} 分钟）`
        : "已切换为正计时模式",
      2200
    );
  });
  $("#drillTimerToggleBtn")?.addEventListener("click", () => drillTimer.togglePause());
  $("#drillTimerHideBtn")?.addEventListener("click", () => drillTimer.toggleHide());

  $("#writingTimerDisplayBtn")?.addEventListener("click", () => {
    if (!writingTimer.isRunning() && writingTimer.getElapsedSeconds() === 0) {
      writingTimer.start();
    } else {
      writingTimer.togglePause();
    }
  });
  $("#writingTimerToggleBtn")?.addEventListener("click", () => writingTimer.togglePause());
  $("#writingTimerHideBtn")?.addEventListener("click", () => writingTimer.toggleHide());

  refreshWritingTimerPresets(true);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (drillTimer.isRunning()) drillTimer.pause(true);
      if (writingTimer.isRunning()) writingTimer.pause(true);
    } else {
      const inActiveDrill =
        state.examStudioOpen &&
        state.examMode === "exam_drill" &&
        Boolean(state.drill.activeId) &&
        !state.drill.submitted;
      if (drillTimer.pausedByVisibility && inActiveDrill) {
        drillTimer.start();
      }
      const inActiveWriting =
        state.examStudioOpen &&
        state.examMode !== "exam_drill" &&
        state.examMode !== "ielts_speaking";
      if (writingTimer.pausedByVisibility && inActiveWriting) {
        writingTimer.start();
      }
    }
  });

  // Expose timer instances for clean automated verification
  window.__nhStudyTimers = { drillTimer, writingTimer };
}

/* ==================== Drill Pre-Submit Annotations (Underline & Circle) ==================== */

const MARK_COLOR_PRESETS = ["#d4923a", "#3d8c78", "#8560b8", "#c96a5b", "#4e7eb5"];

function normalizeHexColor(raw, fallback) {
  const s = String(raw || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
}

function hexToRgba(hex, alpha) {
  const clean = normalizeHexColor(hex, "#d4923a").slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function applyDrillMarkColors(underlineHex, circleHex, save = true) {
  const uHex = normalizeHexColor(underlineHex, "#d4923a");
  const cHex = normalizeHexColor(circleHex, "#c96a5b");
  state.markUnderlineColor = uHex;
  state.markCircleColor = cHex;
  if (save) {
    localStorage.setItem("nh_mark_underline_color", uHex);
    localStorage.setItem("nh_mark_circle_color", cHex);
  }
  const isInk = document.documentElement.getAttribute("data-theme") === "ink";
  const root = document.documentElement.style;
  root.setProperty("--mark-underline-color", uHex);
  root.setProperty("--mark-underline-bg", hexToRgba(uHex, isInk ? 0.24 : 0.17));
  root.setProperty("--mark-underline-line", hexToRgba(uHex, isInk ? 0.86 : 0.8));
  root.setProperty("--mark-circle-color", cHex);
  root.setProperty("--mark-circle-bg", hexToRgba(cHex, isInk ? 0.16 : 0.11));
  root.setProperty("--mark-circle-line", hexToRgba(cHex, isInk ? 0.88 : 0.82));

  $$("[data-mark-kind='underline']").forEach((btn) => {
    btn.classList.toggle("active", normalizeHexColor(btn.dataset.markColor, "") === uHex);
  });
  $$("[data-mark-kind='circle']").forEach((btn) => {
    btn.classList.toggle("active", normalizeHexColor(btn.dataset.markColor, "") === cHex);
  });
  $$("[data-mark-picker='underline']").forEach((inp) => {
    if (inp.value.toLowerCase() !== uHex) inp.value = uHex;
  });
  $$("[data-mark-picker='circle']").forEach((inp) => {
    if (inp.value.toLowerCase() !== cHex) inp.value = cHex;
  });
}

function getDrillMarksStorageKey() {
  return `nh_drill_marks_${state.userSpace || "default"}`;
}

function loadDrillMarks() {
  try {
    const raw = JSON.parse(localStorage.getItem(getDrillMarksStorageKey()) || "{}");
    state.drillMarks = raw && typeof raw === "object" ? raw : {};
  } catch (_) {
    state.drillMarks = {};
  }
}

function saveDrillMarks() {
  try {
    const entries = Object.entries(state.drillMarks || {}).filter(([, arr]) => Array.isArray(arr) && arr.length > 0);
    if (entries.length > 60) {
      entries.sort((a, b) => {
        const ta = Math.max(...a[1].map((m) => m.createdAt || 0));
        const tb = Math.max(...b[1].map((m) => m.createdAt || 0));
        return tb - ta;
      });
      state.drillMarks = Object.fromEntries(entries.slice(0, 60));
    } else {
      state.drillMarks = Object.fromEntries(entries);
    }
    localStorage.setItem(getDrillMarksStorageKey(), JSON.stringify(state.drillMarks));
  } catch (_) {}
}

function clearDrillMarks(drillId, rerender = true) {
  if (!drillId || !state.drillMarks) return;
  delete state.drillMarks[drillId];
  saveDrillMarks();
  if (rerender && state.drill.activeId === drillId) {
    renderActiveDrill();
  }
}

function syncDrillAnnotateToggleUI() {
  const btn = $("#drillAnnotateToggleBtn");
  if (!btn) return;
  const on = Boolean(state.drillAnnotateEnabled);
  btn.classList.toggle("is-on", on);
  btn.setAttribute("aria-pressed", String(on));
  btn.textContent = on ? "🖍 标注开" : "🖍 标注关";
  btn.title = on ? "做题划线 / 圈词已开启（点击关闭防误触）" : "做题划线 / 圈词已关闭（点击开启）";
}

function isNodeExcludedFromMarkable(node, scopeEl) {
  let el = node && node.nodeType === 1 ? node : node?.parentElement;
  while (el && el !== scopeEl) {
    if (
      el.matches &&
      el.matches(".cloze-inline-blank, .para-match-letter, button, select, input, textarea, .rehide-hint, .blind-stem-mask")
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function collectMarkableTextNodes(scopeEl) {
  const nodes = [];
  if (!scopeEl) return nodes;
  const walker = document.createTreeWalker(scopeEl, NodeFilter.SHOW_TEXT, null);
  let n = walker.nextNode();
  while (n) {
    if (n.nodeValue && !isNodeExcludedFromMarkable(n, scopeEl)) {
      nodes.push(n);
    }
    n = walker.nextNode();
  }
  return nodes;
}

function unwrapMarksInScope(scopeEl) {
  if (!scopeEl) return;
  const marks = Array.from(scopeEl.querySelectorAll("mark[data-mark-id]"));
  marks.forEach((mk) => {
    const parent = mk.parentNode;
    if (!parent) return;
    while (mk.firstChild) {
      parent.insertBefore(mk.firstChild, mk);
    }
    parent.removeChild(mk);
  });
  scopeEl.normalize();
}

function computeRangeOffsetsInScope(range, scopeEl) {
  const nodes = collectMarkableTextNodes(scopeEl);
  if (!nodes.length) return null;
  let totalOffset = 0;
  let start = -1;
  let end = -1;
  for (const tn of nodes) {
    const len = tn.nodeValue.length;
    if (tn === range.startContainer) {
      start = totalOffset + Math.max(0, Math.min(len, range.startOffset));
    }
    if (tn === range.endContainer) {
      end = totalOffset + Math.max(0, Math.min(len, range.endOffset));
    }
    if (start === -1 || end === -1) {
      try {
        if (range.intersectsNode(tn)) {
          if (start === -1) start = totalOffset;
          end = totalOffset + len;
        }
      } catch (_) {}
    }
    totalOffset += len;
  }
  if (start < 0 || end <= start) return null;
  return { start, end, fullText: nodes.map((n) => n.nodeValue).join("") };
}

function wrapOffsetSpanInScope(scopeEl, mark) {
  const nodes = collectMarkableTextNodes(scopeEl);
  if (!nodes.length) return;
  const segs = [];
  let cursor = 0;
  for (const tn of nodes) {
    const len = tn.nodeValue.length;
    const nodeStart = cursor;
    const nodeEnd = cursor + len;
    const ovStart = Math.max(mark.start, nodeStart);
    const ovEnd = Math.min(mark.end, nodeEnd);
    if (ovEnd > ovStart) {
      segs.push({ node: tn, from: ovStart - nodeStart, to: ovEnd - nodeStart });
    }
    cursor = nodeEnd;
  }
  for (let i = segs.length - 1; i >= 0; i -= 1) {
    const { node, from, to } = segs[i];
    if (!node.parentNode) continue;
    let target = node;
    if (to < target.nodeValue.length) {
      target.splitText(to);
    }
    if (from > 0) {
      target = target.splitText(from);
    }
    const mk = document.createElement("mark");
    mk.className = mark.kind === "circle" ? "drill-mark-circle" : "drill-mark-underline";
    mk.dataset.markId = mark.id;
    mk.dataset.markKind = mark.kind;
    mk.title = state.drill.submitted
      ? mark.kind === "circle"
        ? "点击查词 / 存卡或移除标记"
        : "点击查看或移除标记"
      : "点击可取消标记";
    target.parentNode.insertBefore(mk, target);
    mk.appendChild(target);
  }
}

function applyDrillAnnotationsToScope(drillId, scopeEl) {
  if (!drillId || !scopeEl) return;
  const scopeName = scopeEl.dataset.markScope;
  if (!scopeName) return;
  unwrapMarksInScope(scopeEl);
  const all = (state.drillMarks && state.drillMarks[drillId]) || [];
  const list = all
    .filter((m) => m.scope === scopeName && m.end > m.start)
    .slice()
    .sort((a, b) => b.start - a.start);
  list.forEach((m) => wrapOffsetSpanInScope(scopeEl, m));
}

function applyDrillAnnotationsToDom(drillId) {
  const stage = $("#activeDrillStage");
  if (!stage || !drillId) return;
  const scopes = stage.querySelectorAll("[data-mark-scope]");
  scopes.forEach((el) => applyDrillAnnotationsToScope(drillId, el));
}

function upsertDrillMark(drillId, newMark) {
  if (!drillId || !newMark) return null;
  if (!state.drillMarks || typeof state.drillMarks !== "object") state.drillMarks = {};
  const list = Array.isArray(state.drillMarks[drillId]) ? state.drillMarks[drillId].slice() : [];
  const filtered = list.filter(
    (m) => !(m.scope === newMark.scope && m.start < newMark.end && m.end > newMark.start)
  );
  const created = {
    id: `mk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    scope: newMark.scope,
    kind: newMark.kind === "circle" ? "circle" : "underline",
    start: newMark.start,
    end: newMark.end,
    text: newMark.text,
    context: newMark.context || "",
    createdAt: Date.now(),
  };
  filtered.push(created);
  state.drillMarks[drillId] = filtered;
  saveDrillMarks();
  return created;
}

function removeDrillMarkById(drillId, markId) {
  if (!drillId || !markId || !state.drillMarks?.[drillId]) return null;
  const list = state.drillMarks[drillId];
  const target = list.find((m) => m.id === markId) || null;
  if (!target) return null;
  state.drillMarks[drillId] = list.filter((m) => m.id !== markId);
  saveDrillMarks();
  const scopeEl = $(`#activeDrillStage [data-mark-scope="${CSS.escape(target.scope)}"]`);
  if (scopeEl) applyDrillAnnotationsToScope(drillId, scopeEl);
  const item = state.drill.sets.find((d) => d.id === drillId);
  if (item) renderDrillCircledTray(item);
  return target;
}

function openAnnotatePopoverAt({ text, rect, pendingMark }) {
  const pop = $("#selectionPopover");
  if (!pop) return;
  state.pendingDrillMark = pendingMark;
  state.activePopoverMarkId = "";
  const isMobile = window.innerWidth <= 640;
  pop.classList.add("compact-bar");
  $("#popLookupBar")?.classList.add("hidden");
  $("#popAnnotateBar")?.classList.remove("hidden");
  $("#popRemoveMarkBtn")?.classList.add("hidden");
  $("#popDetailArea")?.classList.add("hidden");

  if (isMobile) {
    pop.classList.remove("below");
    pop.style.left = "";
    pop.style.top = "";
  } else {
    const halfW = Math.min(160, Math.floor(window.innerWidth * 0.44));
    const centerX = Math.max(halfW + 8, Math.min(window.innerWidth - halfW - 8, rect.left + rect.width / 2));
    const showBelow = rect.top < 120;
    pop.classList.toggle("below", showBelow);
    pop.style.left = `${centerX}px`;
    const rawTop = showBelow ? rect.bottom : rect.top;
    const clampedTop = showBelow
      ? Math.min(window.innerHeight - 90, Math.max(20, rawTop))
      : Math.max(90, Math.min(window.innerHeight - 24, rawTop));
    pop.style.top = `${clampedTop}px`;
  }

  const preview = text.length > 42 ? text.slice(0, 42) + "…" : text;
  if ($("#popQuickTerm")) $("#popQuickTerm").textContent = preview;
  pop.classList.remove("hidden");
}

function tryOpenDrillAnnotatePopover(sel, range) {
  const toEl = (node) => (node ? (node.nodeType === 1 ? node : node.parentElement) : null);
  const startEl = toEl(range.startContainer);
  const endEl = toEl(range.endContainer);
  if (!startEl || !endEl) return false;
  if (
    startEl.closest("#selectionPopover, .modal-card, .drill-opt-btn, .para-match-btn, .word-bank-chip, .cloze-inline-blank, button, select, .blind-stem-mask") ||
    endEl.closest("#selectionPopover, .modal-card, .drill-opt-btn, .para-match-btn, .word-bank-chip, .cloze-inline-blank, button, select, .blind-stem-mask")
  ) {
    return false;
  }
  const startScope = startEl.closest("#activeDrillStage [data-mark-scope]");
  const endScope = endEl.closest("#activeDrillStage [data-mark-scope]");
  if (!startScope || !endScope || startScope !== endScope) {
    return false;
  }
  const rawSel = sel.toString().replace(/\s+/g, " ").trim();
  if (rawSel.length < 1 || rawSel.length > 500 || !/[A-Za-z0-9]/.test(rawSel)) {
    hideSelectionPopover();
    return false;
  }
  const offsets = computeRangeOffsetsInScope(range, startScope);
  if (!offsets || offsets.end <= offsets.start) return false;

  // Trim leading/trailing whitespace from exact character span
  let s = offsets.start;
  let e = offsets.end;
  while (s < e && /\s/.test(offsets.fullText[s])) s += 1;
  while (e > s && /\s/.test(offsets.fullText[e - 1])) e -= 1;
  if (e <= s) return false;

  const exactText = offsets.fullText.slice(s, e).replace(/\s+/g, " ").trim();
  const rect = range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return false;

  const contextSentence = extractSentenceAroundOffset(offsets.fullText, s, e - s);
  openAnnotatePopoverAt({
    text: exactText,
    rect,
    pendingMark: {
      drillId: state.drill.activeId,
      scope: startScope.dataset.markScope,
      start: s,
      end: e,
      text: exactText,
      context: contextSentence,
    },
  });
  return true;
}

function renderDrillCircledTray(item) {
  const tray = $("#drillCircledTray");
  if (!tray || !item) return;
  const allMarks = (state.drillMarks && state.drillMarks[item.id]) || [];
  const circled = allMarks.filter((m) => m.kind === "circle");
  if (!state.drill.submitted || !circled.length) {
    tray.classList.add("hidden");
    tray.innerHTML = "";
    return;
  }
  // Deduplicate circled words (case-insensitive) preserving order
  const seen = new Set();
  const uniqueCircled = [];
  for (const m of circled) {
    const key = (m.text || "").trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    uniqueCircled.push(m);
  }
  const savedList = (state.highlightRecords && state.highlightRecords[`drill:${item.id}`]) || [];
  const savedSet = new Set(savedList.map((x) => String(x.front || "").trim().toLowerCase()));

  tray.classList.remove("hidden");
  tray.innerHTML = `
    <div class="hl-tray-head">
      <span>⭕ 本篇圈词待查（${uniqueCircled.length}）<span class="hl-tray-sub">点击直接查词 / AI 解析入卡</span></span>
      <button type="button" class="drill-circled-clear-btn" id="drillClearMarksBtn" title="清除本篇所有划线与圈词">清空本篇标注</button>
    </div>
    <div class="hl-tray-chips">
      ${uniqueCircled
        .map((m, idx) => {
          const isSaved = savedSet.has(m.text.trim().toLowerCase());
          return `<button type="button" class="hl-chip drill-circled-chip ${isSaved ? "is-saved" : ""}" data-cm-idx="${idx}" title="点击查词并可一键存入 SM-2 词卡"><span class="hl-chip-word">${esc(m.text)}</span>${isSaved ? `<span class="hl-chip-zh">✓ 已存卡</span>` : ""}</button>`;
        })
        .join("")}
    </div>`;

  $("#drillClearMarksBtn")?.addEventListener("click", () => {
    clearDrillMarks(item.id, true);
    showToast("已清空本篇所有划线与圈词标注");
  });

  tray.querySelectorAll("[data-cm-idx]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const mark = uniqueCircled[Number(btn.dataset.cmIdx)];
      if (!mark) return;
      const rect = btn.getBoundingClientRect();
      const meta = getHighlightContextMeta($("#drillPassageBox"));
      openSelectionPopoverAt({
        text: mark.text,
        contextSentence: mark.context || "",
        meta,
        rect,
        allowLocalVocab: false,
        activeMarkId: mark.id,
      });
      triggerSelectionLookup("dict");
    });
  });
}

function bindDrillAnnotationControls() {
  syncDrillAnnotateToggleUI();

  $("#drillAnnotateToggleBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (window.getSelection) window.getSelection().removeAllRanges();
    state.drillAnnotateEnabled = !state.drillAnnotateEnabled;
    localStorage.setItem("nh_drill_annotate_enabled", state.drillAnnotateEnabled ? "1" : "0");
    syncDrillAnnotateToggleUI();
    hideSelectionPopover();
    showToast(
      state.drillAnnotateEnabled ? "🖍 已开启做题划线 / 圈词标注" : "已关闭做题标注（防误触）",
      2000
    );
  });

  const commitPendingMark = (kind) => {
    const pm = state.pendingDrillMark;
    if (!pm || !pm.drillId) return;
    upsertDrillMark(pm.drillId, { ...pm, kind });
    const scopeEl = $(`#activeDrillStage [data-mark-scope="${CSS.escape(pm.scope)}"]`);
    if (scopeEl) applyDrillAnnotationsToScope(pm.drillId, scopeEl);
    hideSelectionPopover();
    if (window.getSelection) window.getSelection().removeAllRanges();
    showToast(
      kind === "circle" ? "⭕ 已圈词留痕（交卷后点击可直接查词入卡）" : "🖍 已划线标记（点击标记可取消）",
      2000
    );
  };

  $("#popMarkUnderlineBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    commitPendingMark("underline");
  });

  $("#popMarkCircleBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    commitPendingMark("circle");
  });

  $("#popRemoveMarkBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const mid = state.activePopoverMarkId;
    const did = state.drill.activeId;
    if (mid && did) {
      removeDrillMarkById(did, mid);
      showToast("已移除该条标注", 1800);
    }
    hideSelectionPopover();
  });

  // Delegated click handler on existing <mark data-mark-id> inside #activeDrillStage
  $("#activeDrillStage")?.addEventListener("click", (e) => {
    const mk = e.target.closest("mark[data-mark-id]");
    if (!mk) return;
    const selText = window.getSelection ? window.getSelection().toString().trim() : "";
    if (selText.length > 0) return;
    const drillId = state.drill.activeId;
    const markId = mk.dataset.markId;
    if (!drillId || !markId) return;

    e.stopPropagation();
    if (!state.drill.submitted) {
      removeDrillMarkById(drillId, markId);
      showToast("已取消标记", 1500);
      return;
    }

    const mark = (state.drillMarks?.[drillId] || []).find((m) => m.id === markId);
    if (!mark) return;
    const rect = mk.getBoundingClientRect();
    const container = mk.closest("#drillPassageBox, #drillQuestionsList") || $("#drillPassageBox");
    const meta = getHighlightContextMeta(container);
    openSelectionPopoverAt({
      text: mark.text.slice(0, 260),
      contextSentence: mark.context || "",
      meta,
      rect,
      allowLocalVocab: false,
      activeMarkId: mark.id,
    });
  });

  // Color preset swatches & custom color pickers (unified menu + settings modal)
  $$("[data-mark-kind][data-mark-color]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.markKind;
      const hex = btn.dataset.markColor;
      if (kind === "underline") {
        applyDrillMarkColors(hex, state.markCircleColor, true);
        showToast("已更新做题「划线」颜色", 1600);
      } else {
        applyDrillMarkColors(state.markUnderlineColor, hex, true);
        showToast("已更新做题「圈词」颜色", 1600);
      }
    });
  });

  $$("[data-mark-picker]").forEach((inp) => {
    inp.addEventListener("input", () => {
      const kind = inp.dataset.markPicker;
      if (kind === "underline") {
        applyDrillMarkColors(inp.value, state.markCircleColor, true);
      } else {
        applyDrillMarkColors(state.markUnderlineColor, inp.value, true);
      }
    });
  });
}

/* ==================== Post-Submit AI Per-Question Deep Analysis ==================== */

function getAiExplainEntry(ctxKey) {
  if (!state.aiExplainCache || typeof state.aiExplainCache !== "object") {
    state.aiExplainCache = {};
  }
  if (!state.aiExplainCache[ctxKey]) {
    state.aiExplainCache[ctxKey] = {
      overall_summary: "",
      byIndex: {},
      loadingAll: false,
      loadingSet: new Set(),
      model: "",
    };
  }
  return state.aiExplainCache[ctxKey];
}

function clearAiExplainEntry(ctxKey) {
  if (state.aiExplainCache && ctxKey) {
    delete state.aiExplainCache[ctxKey];
  }
}

function renderAiSummaryCardHtml(entry) {
  if (!entry || !entry.overall_summary) return "";
  return `
    <div class="ai-drill-summary-card">
      <div class="ai-drill-summary-head">
        <span>✦ AI 整套复盘</span>
        ${entry.model ? `<span class="label-muted" style="font-weight:400;">${esc(entry.model)}</span>` : ""}
      </div>
      <div>${esc(entry.overall_summary)}</div>
    </div>`;
}

function renderAiQuestionAnalysisHtml(aiItem, isWrong) {
  if (!aiItem) return "";
  const rows = [];
  if (aiItem.evidence_quote) {
    rows.push(`
      <div class="ai-q-analysis-row">
        <span class="ai-q-label">📍 原文定位</span>
        <div class="ai-q-quote">${esc(aiItem.evidence_quote)}</div>
      </div>`);
  }
  if (aiItem.correct_reason) {
    rows.push(`
      <div class="ai-q-analysis-row">
        <span class="ai-q-label">✓ 正确依据</span>
        <div class="ai-q-text">${esc(aiItem.correct_reason)}</div>
      </div>`);
  }
  if (aiItem.distractor_diagnosis) {
    rows.push(`
      <div class="ai-q-analysis-row ${isWrong ? "is-wrong-diag" : ""}">
        <span class="ai-q-label">${isWrong ? "⚠ 错因诊断（针对你所选）" : "⚠ 干扰项排雷"}</span>
        <div class="ai-q-text">${esc(aiItem.distractor_diagnosis)}</div>
      </div>`);
  }
  if (aiItem.key_vocab_paraphrase) {
    rows.push(`
      <div class="ai-q-analysis-row">
        <span class="ai-q-label">🔑 考点替换 / 关键表达</span>
        <div class="ai-q-text">${esc(aiItem.key_vocab_paraphrase)}</div>
      </div>`);
  }
  if (!rows.length) return "";
  return `<div class="ai-q-analysis-box">${rows.join("")}</div>`;
}

async function requestAiDrillExplain({
  ctxKey,
  title,
  exam,
  skill,
  drillType,
  passageText,
  wordBank,
  questions,
  userAnswers,
  targetIndices = null,
  rerender,
}) {
  const entry = getAiExplainEntry(ctxKey);
  const isAll = !Array.isArray(targetIndices) || targetIndices.length === 0;
  if (isAll && entry.loadingAll) return;
  if (!isAll && targetIndices.every((i) => entry.loadingSet.has(i))) return;

  if (isAll) {
    entry.loadingAll = true;
  } else {
    targetIndices.forEach((i) => entry.loadingSet.add(i));
  }
  if (typeof rerender === "function") rerender();

  const normalizedAnswers = {};
  Object.entries(userAnswers || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && !Number.isNaN(Number(v))) {
      normalizedAnswers[String(k)] = Number(v);
    }
  });

  try {
    const res = await api("/api/exam-studio/drills/explain", {
      method: "POST",
      body: JSON.stringify({
        title: title || "",
        exam: exam || "cet6",
        skill: skill || "reading",
        drill_type: drillType || "mcq",
        passage_text: passageText || "",
        word_bank: wordBank || [],
        questions: (questions || []).map((q) => ({
          q: q.q || "",
          options: q.options || [],
          answer: Number(q.answer ?? 0),
          explanation: q.explanation || "",
        })),
        user_answers: normalizedAnswers,
        target_indices: isAll ? null : targetIndices,
      }),
    });
    if (res.overall_summary) {
      entry.overall_summary = res.overall_summary;
    }
    if (res.model) {
      entry.model = res.model;
    }
    (res.items || []).forEach((it) => {
      if (it && typeof it.index === "number") {
        entry.byIndex[it.index] = it;
      }
    });
    const cnt = (res.items || []).length;
    if (cnt === 0) {
      showToast("AI 暂未返回完整逐题内容，请再点一次重试", 3600);
    } else {
      showToast(
        isAll ? `✦ AI 已完成全部 ${cnt} 题深度精析！` : `✦ 已完成第 ${Number(targetIndices[0]) + 1} 题精析`,
        2600
      );
    }
  } catch (err) {
    showToast("AI 逐题解析失败：" + err.message, 5000);
  } finally {
    if (isAll) {
      entry.loadingAll = false;
    } else {
      targetIndices.forEach((i) => entry.loadingSet.delete(i));
    }
    if (typeof rerender === "function") rerender();
  }
}

function triggerActiveDrillAiExplain(targetIndices = null) {
  const item = state.drill.sets.find((d) => d.id === state.drill.activeId);
  if (!item || !state.drill.submitted) return;
  requestAiDrillExplain({
    ctxKey: `drill:${item.id}`,
    title: item.title || "",
    exam: item.exam || "cet6",
    skill: item.skill || "reading",
    drillType: item.drill_type || "mcq",
    passageText: item.passage_text || "",
    wordBank: item.word_bank || [],
    questions: item.questions || [],
    userAnswers: state.drill.answers || {},
    targetIndices,
    rerender: renderActiveDrill,
  });
}

window.addEventListener("DOMContentLoaded", init);
