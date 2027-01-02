// NH English — Module: drill_tools.js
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
  let mk = scopeEl.querySelector("mark[data-mark-id]");
  while (mk) {
    const parent = mk.parentNode;
    if (parent) {
      while (mk.firstChild) {
        parent.insertBefore(mk.firstChild, mk);
      }
      parent.removeChild(mk);
    } else {
      break;
    }
    mk = scopeEl.querySelector("mark[data-mark-id]");
  }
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
  const list = all.filter((m) => m.scope === scopeName && m.end > m.start);
  // Render underline layer first, then nest circle layer on top so circling a word
  // and underlining its sentence coexist cleanly without overwriting each other.
  const underlines = list
    .filter((m) => m.kind !== "circle")
    .slice()
    .sort((a, b) => b.start - a.start);
  const circles = list
    .filter((m) => m.kind === "circle")
    .slice()
    .sort((a, b) => b.start - a.start);
  underlines.forEach((m) => wrapOffsetSpanInScope(scopeEl, m));
  circles.forEach((m) => wrapOffsetSpanInScope(scopeEl, m));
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
  const kind = newMark.kind === "circle" ? "circle" : "underline";
  // Only replace overlapping marks of the SAME kind (underline vs circle stay independent layers)
  const filtered = list.filter((m) => {
    const mKind = m.kind === "circle" ? "circle" : "underline";
    return !(m.scope === newMark.scope && mKind === kind && m.start < newMark.end && m.end > newMark.start);
  });
  const created = {
    id: `mk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    scope: newMark.scope,
    kind,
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

function getAiExplainStorageKey() {
  return `nh_ai_explain_cache_${state.userSpace || "default"}`;
}

function loadAiExplainCache() {
  state.aiExplainCache = {};
  try {
    const raw = JSON.parse(localStorage.getItem(getAiExplainStorageKey()) || "{}");
    if (!raw || typeof raw !== "object") return;
    Object.entries(raw).forEach(([k, v]) => {
      if (!v || typeof v !== "object") return;
      state.aiExplainCache[k] = {
        overall_summary: String(v.overall_summary || ""),
        byIndex: v.byIndex && typeof v.byIndex === "object" ? v.byIndex : {},
        model: String(v.model || ""),
        updatedAt: Number(v.updatedAt || 0),
        loadingAll: false,
        loadingSet: new Set(),
      };
    });
  } catch (_) {}
}

function saveAiExplainCache() {
  try {
    const entries = Object.entries(state.aiExplainCache || {})
      .filter(([, v]) => v && (v.overall_summary || Object.keys(v.byIndex || {}).length > 0))
      .map(([k, v]) => [
        k,
        {
          overall_summary: v.overall_summary || "",
          byIndex: v.byIndex || {},
          model: v.model || "",
          updatedAt: v.updatedAt || Date.now(),
        },
      ]);
    entries.sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
    localStorage.setItem(getAiExplainStorageKey(), JSON.stringify(Object.fromEntries(entries.slice(0, 20))));
  } catch (_) {}
}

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
      updatedAt: 0,
    };
  }
  return state.aiExplainCache[ctxKey];
}

function clearAiExplainEntry(ctxKey) {
  if (state.aiExplainCache && ctxKey) {
    delete state.aiExplainCache[ctxKey];
    saveAiExplainCache();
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
    entry.updatedAt = Date.now();
    saveAiExplainCache();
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

/* ==================== Unsubmitted Drill Draft Persistence ==================== */

function getDrillDraftsStorageKey() {
  return `nh_drill_drafts_${state.userSpace || "default"}`;
}

function loadDrillDrafts() {
  try {
    const raw = JSON.parse(localStorage.getItem(getDrillDraftsStorageKey()) || "{}");
    state.drillDrafts = raw && typeof raw === "object" ? raw : {};
  } catch (_) {
    state.drillDrafts = {};
  }
}

function persistDrillDrafts() {
  try {
    const entries = Object.entries(state.drillDrafts || {}).filter(
      ([, v]) => v && v.answers && Object.keys(v.answers).length > 0
    );
    entries.sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
    state.drillDrafts = Object.fromEntries(entries.slice(0, 30));
    localStorage.setItem(getDrillDraftsStorageKey(), JSON.stringify(state.drillDrafts));
  } catch (_) {}
}

function getDrillDraft(drillId) {
  if (!drillId || !state.drillDrafts) return null;
  const d = state.drillDrafts[drillId];
  return d && d.answers && Object.keys(d.answers).length > 0 ? d : null;
}

function saveDrillDraft(drillId, answers) {
  if (!drillId) return;
  if (!state.drillDrafts || typeof state.drillDrafts !== "object") state.drillDrafts = {};
  const clean = {};
  Object.entries(answers || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && !Number.isNaN(Number(v))) {
      clean[k] = Number(v);
    }
  });
  if (!Object.keys(clean).length) {
    delete state.drillDrafts[drillId];
  } else {
    const elapsedSec = typeof drillTimer !== "undefined" ? drillTimer.getElapsedSeconds() : 0;
    state.drillDrafts[drillId] = { answers: clean, elapsedSec, updatedAt: Date.now() };
  }
  persistDrillDrafts();
}

function clearDrillDraft(drillId) {
  if (!drillId || !state.drillDrafts) return;
  if (drillId in state.drillDrafts) {
    delete state.drillDrafts[drillId];
    persistDrillDrafts();
  }
}

/* ==================== Mistake Book Aggregation & Focused Redo ==================== */

function getMasteredMistakesStorageKey() {
  return `nh_mastered_mistakes_${state.userSpace || "default"}`;
}

function loadMasteredMistakes() {
  try {
    const raw = JSON.parse(localStorage.getItem(getMasteredMistakesStorageKey()) || "[]");
    state.masteredMistakes = new Set(Array.isArray(raw) ? raw : []);
  } catch (_) {
    state.masteredMistakes = new Set();
  }
}

function saveMasteredMistakes() {
  try {
    const arr = Array.from(state.masteredMistakes || []).slice(-300);
    localStorage.setItem(getMasteredMistakesStorageKey(), JSON.stringify(arr));
  } catch (_) {}
}

function markMistakeMastered(drillId, qi) {
  if (!state.masteredMistakes) state.masteredMistakes = new Set();
  state.masteredMistakes.add(`${drillId}:${qi}`);
  saveMasteredMistakes();
}

function unmasterMistakesForDrill(drillId, wrongIndices) {
  if (!state.masteredMistakes || !drillId) return;
  let changed = false;
  (wrongIndices || []).forEach((qi) => {
    const k = `${drillId}:${qi}`;
    if (state.masteredMistakes.has(k)) {
      state.masteredMistakes.delete(k);
      changed = true;
    }
  });
  if (changed) saveMasteredMistakes();
}

function computeMistakeBook(allDrillCompletions) {
  const seenDrills = new Set();
  const mistakes = [];
  const weakCounts = {};
  const mastered = state.masteredMistakes || new Set();

  for (const r of allDrillCompletions || []) {
    const did = r.snapshot?.drill_id || r.item_id;
    if (!did || seenDrills.has(did)) continue; // newest completion per drill wins
    seenDrills.add(did);
    const wItems = Array.isArray(r.snapshot?.wrong_items) ? r.snapshot.wrong_items : [];
    if (!wItems.length) continue;
    const drillObj = (state.drill.sets || []).find((d) => d.id === did);
    if (!drillObj) continue;

    const typeLabel =
      drillObj.drill_type === "banked_cloze"
        ? "短文选词"
        : drillObj.drill_type === "para_matching"
          ? "段落匹配"
          : drillObj.skill === "listening"
            ? "听力选择"
            : "仔细阅读";

    for (const w of wItems) {
      const qi = Number(w.qi);
      if (Number.isNaN(qi) || mastered.has(`${did}:${qi}`)) continue;
      const qObj = (drillObj.questions || [])[qi];
      if (!qObj) continue;
      weakCounts[typeLabel] = (weakCounts[typeLabel] || 0) + 1;
      mistakes.push({
        key: `${did}:${qi}`,
        drillId: did,
        drill: drillObj,
        qi,
        question: qObj,
        prevPicked: w.picked,
        typeLabel,
        completedAt: r.completed_at || "",
      });
    }
  }
  return { mistakes, weakCounts };
}

function renderDrillMistakeBook(allDrillCompletions) {
  const box = $("#drillMistakeBookBox");
  if (!box) return;
  const { mistakes, weakCounts } = computeMistakeBook(allDrillCompletions);
  state.drill.mistakeBook = mistakes;
  if (!mistakes.length) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  const weakChips = Object.entries(weakCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([label, cnt]) => `<span class="mistake-weak-chip">${esc(label)} <strong>${cnt}</strong> 题</span>`)
    .join("");
  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="part-archive-head" style="margin-bottom:0;">
      <div>
        <strong>🎯 考场错题本（${mistakes.length} 题待巩固）</strong>
        <div class="mistake-weak-chips">${weakChips}</div>
      </div>
      <button type="button" class="btn btn-xs btn-warm" id="openMistakeBookBtn">⚡ 开始定向二刷 →</button>
    </div>`;
  $("#openMistakeBookBtn")?.addEventListener("click", openMistakeBookModal);
}

function openMistakeBookModal() {
  const modal = $("#mistakeBookModal");
  const listEl = $("#mistakeModalList");
  const sumEl = $("#mistakeModalSummary");
  if (!modal || !listEl) return;
  const mistakes = state.drill.mistakeBook || [];
  if (!mistakes.length) {
    showToast("目前没有待巩固的错题！");
    return;
  }
  modal.classList.remove("hidden");
  const retryState = {};

  const renderModal = () => {
    const remaining = mistakes.filter((m) => !state.masteredMistakes?.has(m.key)).length;
    if (sumEl) {
      sumEl.textContent = `共 ${mistakes.length} 道错题 · 待攻克 ${remaining} 题（答对自动移出错题本）`;
    }
    listEl.innerHTML = mistakes
      .map((m, idx) => {
        const q = m.question;
        const opts = q.options && q.options.length ? q.options : m.drill.word_bank || [];
        const picked = retryState[idx];
        const answered = picked !== undefined;
        const isCorrect = answered && picked === q.answer;
        const isMastered = state.masteredMistakes?.has(m.key);

        let contextHtml = "";
        if (m.drill.drill_type === "banked_cloze") {
          const snippet = String(m.drill.passage_text || "").slice(0, 260);
          contextHtml = `<div class="mistake-item-context">${esc(snippet)}${String(m.drill.passage_text || "").length > 260 ? "…" : ""}</div>`;
        }
        const optsHtml =
          m.drill.drill_type === "para_matching" || m.drill.drill_type === "banked_cloze"
            ? `<div class="para-match-grid">${opts
                .slice(0, 16)
                .map((opt, oi) => {
                  let cls = "para-match-btn";
                  if (answered) {
                    if (oi === q.answer) cls += " correct";
                    else if (picked === oi) cls += " wrong";
                  }
                  return `<button type="button" class="${cls}" data-mb-idx="${idx}" data-mb-oi="${oi}">${esc(opt)}</button>`;
                })
                .join("")}</div>`
            : `<div class="drill-opt-stack">${opts
                .map((opt, oi) => {
                  let cls = "";
                  if (answered) {
                    if (oi === q.answer) cls = "correct";
                    else if (picked === oi) cls = "wrong";
                  }
                  return `<button type="button" class="drill-opt-btn ${cls}" data-mb-idx="${idx}" data-mb-oi="${oi}">${esc(opt)}</button>`;
                })
                .join("")}</div>`;

        const resultHtml = answered
          ? `<div class="drill-explain-box" style="margin-top:8px;">
               <strong>${isCorrect ? "✓ 二刷答对 · 已攻克并移出错题本！" : "✗ 仍未选对 · 正确答案：" + esc(opts[q.answer] || "")}</strong>
               ${q.explanation ? `<br/>${esc(q.explanation)}` : ""}
             </div>`
          : "";

        return `
          <div class="mistake-modal-item ${isMastered ? "is-mastered" : ""}">
            <div class="mistake-item-head">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="badge badge-warm">${esc(m.typeLabel)}</span>
                <strong style="font-size:13px;">${esc(m.drill.title)} · 第 ${m.qi + 1} 题</strong>
              </div>
              <button type="button" class="btn btn-xs btn-subtle mistake-jump-drill-btn" data-mb-did="${esc(m.drillId)}">↗ 原套题精读</button>
            </div>
            ${contextHtml}
            <div class="drill-q-stem" style="margin-bottom:8px;">${esc(q.q || `第 ${m.qi + 1} 空`)}</div>
            ${optsHtml}
            ${resultHtml}
          </div>`;
      })
      .join("");

    listEl.querySelectorAll("[data-mb-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.mbIdx);
        const oi = Number(btn.dataset.mbOi);
        const m = mistakes[idx];
        if (!m) return;
        retryState[idx] = oi;
        if (oi === m.question.answer) {
          markMistakeMastered(m.drillId, m.qi);
          renderDrillMistakeBook(state.drill.lastCompletions || []);
        }
        renderModal();
      });
    });

    listEl.querySelectorAll(".mistake-jump-drill-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const did = btn.dataset.mbDid;
        modal.classList.add("hidden");
        if (did) selectDrillSet(did, true);
      });
    });
  };

  renderModal();
}

/* ==================== IELTS Academic Task 1 Pure SVG Chart Engine ==================== */

const CHART_PALETTE = ["#2c5b4f", "#c96a5b", "#4e7eb5", "#d4923a", "#8560b8", "#6d8a5e"];

function renderExamPromptChart(spec) {
  const box = $("#examPromptChartBox");
  if (!box) return;
  if (!spec || typeof spec !== "object" || !Array.isArray(spec.labels) || !spec.labels.length || !Array.isArray(spec.series) || !spec.series.length) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }

  const ctype = String(spec.type || "bar").toLowerCase();
  const title = String(spec.title || "Academic Data Chart");
  const unit = String(spec.unit || "");
  const labels = spec.labels.map((x) => String(x));
  const series = spec.series
    .filter((s) => s && Array.isArray(s.values) && s.values.length)
    .map((s) => ({
      name: String(s.name || ""),
      values: s.values.map((v) => Number(v) || 0),
    }));
  if (!series.length) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }

  if (ctype === "table") {
    const headCols = labels.map((l) => `<th>${esc(l)}${unit ? ` (${esc(unit)})` : ""}</th>`).join("");
    const bodyRows = series
      .map(
        (s) =>
          `<tr><td>${esc(s.name)}</td>${labels
            .map((_, i) => `<td>${esc(s.values[i] ?? "-")}</td>`)
            .join("")}</tr>`
      )
      .join("");
    box.innerHTML = `
      <div class="exam-chart-title">${esc(title)}</div>
      <table class="exam-chart-table">
        <thead><tr><th>Category</th>${headCols}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>`;
    box.classList.remove("hidden");
    return;
  }

  if (ctype === "pie") {
    const vals = series[0].values.slice(0, labels.length);
    const total = vals.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    const cx = 135;
    const cy = 105;
    const r = 82;
    let angle = -Math.PI / 2;
    const slices = vals.map((val, i) => {
      const frac = Math.max(0, val) / total;
      const sweep = frac * Math.PI * 2;
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(angle + sweep);
      const y2 = cy + r * Math.sin(angle + sweep);
      const mid = angle + sweep / 2;
      const lx = cx + r * 0.64 * Math.cos(mid);
      const ly = cy + r * 0.64 * Math.sin(mid);
      const largeArc = sweep > Math.PI ? 1 : 0;
      const color = CHART_PALETTE[i % CHART_PALETTE.length];
      angle += sweep;
      const path = `<path d="M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${color}" fill-opacity="0.86" stroke="var(--surface)" stroke-width="1.5"/>`;
      const pctTxt = frac >= 0.07 ? `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${val}${esc(unit)}</text>` : "";
      return path + pctTxt;
    });

    const legendSvg = labels
      .slice(0, vals.length)
      .map((lbl, i) => {
        const y = 34 + i * 28;
        const color = CHART_PALETTE[i % CHART_PALETTE.length];
        return `<rect x="252" y="${y - 10}" width="11" height="11" rx="3" fill="${color}"/><text x="270" y="${y}" font-size="12" fill="var(--ink)">${esc(lbl)} (${vals[i]}${esc(unit)})</text>`;
      })
      .join("");

    box.innerHTML = `
      <div class="exam-chart-title">${esc(title)}</div>
      <svg class="exam-chart-svg" viewBox="0 0 470 212" role="img" aria-label="${esc(title)}">
        ${slices.join("")}
        ${legendSvg}
      </svg>`;
    box.classList.remove("hidden");
    return;
  }

  // Line or Bar Chart (shared axes & responsive 520x236 viewBox)
  const W = 520;
  const H = 236;
  const padL = 44;
  const padR = 24;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const allVals = series.flatMap((s) => s.values);
  const rawMax = Math.max(1, ...allVals);
  const step = rawMax <= 10 ? 2 : rawMax <= 25 ? 5 : rawMax <= 60 ? 10 : rawMax <= 100 ? 20 : Math.ceil(rawMax / 5 / 10) * 10;
  const yMax = Math.ceil(rawMax / step) * step;

  const yPos = (v) => padT + plotH - (Math.max(0, v) / yMax) * plotH;
  const gridLines = [];
  for (let v = 0; v <= yMax; v += step) {
    const y = yPos(v);
    gridLines.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="${v === 0 ? "" : "3 3"}"/>` +
      `<text x="${padL - 7}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="var(--ink-muted)">${v}${esc(unit)}</text>`
    );
  }

  let dataSvg = "";
  const xLabelsSvg = [];
  if (ctype === "line") {
    const xPos = (i) =>
      labels.length <= 1 ? padL + plotW / 2 : padL + (i / (labels.length - 1)) * plotW;
    labels.forEach((lbl, i) => {
      xLabelsSvg.push(
        `<text x="${xPos(i).toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="11" fill="var(--ink-secondary)">${esc(lbl)}</text>`
      );
    });
    // Anti-collision label Y layout per X column
    const labelYMap = labels.map((_, i) => {
      const items = series.map((s, si) => ({
        si,
        ly: yPos(s.values[i] ?? 0) - 7,
      }));
      items.sort((a, b) => a.ly - b.ly);
      const minGap = 12.5;
      for (let k = 1; k < items.length; k++) {
        if (items[k].ly - items[k - 1].ly < minGap) {
          items[k].ly = items[k - 1].ly + minGap;
        }
      }
      const bottomLimit = padT + plotH - 3;
      if (items.length && items[items.length - 1].ly > bottomLimit) {
        const shift = items[items.length - 1].ly - bottomLimit;
        items.forEach((it) => { it.ly -= shift; });
      }
      const out = {};
      items.forEach((it) => { out[it.si] = Math.max(padT + 8, it.ly); });
      return out;
    });
    const linesAndDots = series
      .map((s, si) => {
        const color = CHART_PALETTE[si % CHART_PALETTE.length];
        const pts = labels.map((_, i) => `${xPos(i).toFixed(1)},${yPos(s.values[i] ?? 0).toFixed(1)}`).join(" ");
        const dots = labels
          .map((_, i) => {
            const val = s.values[i] ?? 0;
            const cx = xPos(i);
            const cy = yPos(val);
            const ly = labelYMap[i][si];
            return (
              `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.6" fill="${color}" stroke="var(--surface)" stroke-width="1.5"/>` +
              `<text x="${cx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="10" font-weight="600" fill="${color}">${val}${esc(unit)}</text>`
            );
          })
          .join("");
        return `<polyline fill="none" stroke="${color}" stroke-width="2.2" points="${pts}"/>${dots}`;
      })
      .join("");
    dataSvg = linesAndDots;
  } else {
    // Grouped vertical bar chart
    const groupW = plotW / labels.length;
    const barGap = 4;
    const barW = Math.min(28, Math.max(10, (groupW * 0.72 - barGap * (series.length - 1)) / series.length));
    const totalBarsW = barW * series.length + barGap * (series.length - 1);
    labels.forEach((lbl, gi) => {
      const gx = padL + gi * groupW + groupW / 2;
      xLabelsSvg.push(
        `<text x="${gx.toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="11" fill="var(--ink-secondary)">${esc(lbl)}</text>`
      );
      const startX = gx - totalBarsW / 2;
      series.forEach((s, si) => {
        const val = s.values[gi] ?? 0;
        const bx = startX + si * (barW + barGap);
        const by = yPos(val);
        const bh = Math.max(1, padT + plotH - by);
        const color = CHART_PALETTE[si % CHART_PALETTE.length];
        dataSvg +=
          `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${color}" fill-opacity="0.86"/>` +
          `<text x="${(bx + barW / 2).toFixed(1)}" y="${(by - 5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="600" fill="var(--ink-secondary)">${val}</text>`;
      });
    });
  }

  const legendHtml = series
    .map(
      (s, si) =>
        `<span class="exam-chart-legend-item"><span class="exam-chart-swatch" style="background:${CHART_PALETTE[si % CHART_PALETTE.length]};"></span>${esc(s.name)}</span>`
    )
    .join("");

  box.innerHTML = `
    <div class="exam-chart-title">${esc(title)}</div>
    <svg class="exam-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
      ${gridLines.join("")}
      ${xLabelsSvg.join("")}
      ${dataSvg}
    </svg>
    <div class="exam-chart-legend">${legendHtml}</div>`;
  box.classList.remove("hidden");
}

