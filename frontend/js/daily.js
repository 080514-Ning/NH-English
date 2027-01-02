// NH English — Module: daily.js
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
  state.activeSegmentStart = null;
  state.activeSegmentStopAt = null;
  if (state.listenLoopTimerId) {
    clearTimeout(state.listenLoopTimerId);
    state.listenLoopTimerId = null;
  }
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

  state.lastListenSentenceIdx = idx;
  state.activeSegmentStart = Math.max(0, seg.start - 0.02);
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
  setAudioStatus(
    state.listenLoopEnabled
      ? `🔁 循环播放第 ${idx + 1} 句（${state.rate}x）`
      : `播放第 ${idx + 1} 句（${state.rate}x）`
  );
}

async function speakText(text, highlightIdx = null, options = {}) {
  const cleanText = String(text || "").trim();
  if (!cleanText) return;
  stopAudio();
  if (highlightIdx !== null) {
    state.lastListenSentenceIdx = highlightIdx;
  }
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
      if (state.listenLoopEnabled && highlightIdx !== null && state.activeStep === "listen" && !state.examStudioOpen && !state.cardsStudioOpen && !state.booksViewOpen) {
        setAudioStatus(`🔁 单句循环中 · 第 ${highlightIdx + 1} 句`);
        state.listenLoopTimerId = setTimeout(() => {
          if (reqId !== state.ttsReqId || !state.listenLoopEnabled) return;
          audio.currentTime = 0;
          audio.play().catch(() => {});
        }, 450);
        return;
      }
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
    box.replaceChildren();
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
      tray.replaceChildren();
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
    $("#popCognatesArea").replaceChildren();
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
    $("#popCognatesArea").replaceChildren();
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
    $("#popCognatesArea").replaceChildren();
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
        cogArea.replaceChildren();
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
  if (!subs.length) { el.replaceChildren(); return; }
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

