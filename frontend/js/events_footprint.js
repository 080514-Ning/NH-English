// NH English — Module: events_footprint.js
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
  if ($("#listenLoopToggle")) {
    $("#listenLoopToggle").addEventListener("click", () => {
      state.listenLoopEnabled = !state.listenLoopEnabled;
      const btn = $("#listenLoopToggle");
      btn.classList.toggle("active-loop", state.listenLoopEnabled);
      btn.setAttribute("aria-pressed", state.listenLoopEnabled ? "true" : "false");
      btn.textContent = state.listenLoopEnabled ? "🔁 单句循环：开" : "🔁 单句循环";
      if (!state.listenLoopEnabled && state.listenLoopTimerId) {
        clearTimeout(state.listenLoopTimerId);
        state.listenLoopTimerId = null;
      }
      showToast(state.listenLoopEnabled ? "🔁 已开启单句循环复读（点击任意单句即可循环）" : "已关闭单句循环复读");
    });
  }
  const pAudioEl = $("#passageAudio");
  if (pAudioEl) {
    pAudioEl.addEventListener("timeupdate", () => {
      const t = pAudioEl.currentTime;
      if (state.activeSegmentStopAt !== null && t >= state.activeSegmentStopAt - 0.03) {
        if (state.listenLoopEnabled && state.activeSegmentStart !== null) {
          pAudioEl.currentTime = state.activeSegmentStart;
          if (pAudioEl.paused) pAudioEl.play().catch(() => {});
          return;
        }
        pAudioEl.pause();
        state.activeSegmentStart = null;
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
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape") {
      const openModals = Array.from($$(".modal-backdrop:not(.hidden)"));
      if (openModals.length) {
        openModals[openModals.length - 1].classList.add("hidden");
        return;
      }
      return;
    }
    const activeEl = document.activeElement;
    if (
      activeEl &&
      (["INPUT", "TEXTAREA", "SELECT"].includes(activeEl.tagName) || activeEl.isContentEditable)
    ) {
      return;
    }
    if (document.querySelector(".modal-backdrop:not(.hidden)")) return;

    // 1. Cards Studio shortcuts: Space flip, A/R speak, 1/2/3 SM-2 rating
    if (state.cardsStudioOpen) {
      if (!state.cards.length) return;
      const card = state.cards[state.activeCardIdx];
      if (!card) return;
      if (e.code === "Space") {
        e.preventDefault();
        state.cardFlipped = !state.cardFlipped;
        renderFlashcardStage();
      } else if (e.key === "r" || e.key === "R" || e.key === "a" || e.key === "A") {
        e.preventDefault();
        speakText(card.front);
      } else if (state.cardFlipped && ["1", "2", "3"].includes(e.key)) {
        e.preventDefault();
        const map = { 1: 1, 2: 3, 3: 5 };
        submitCardReview(card.id, map[e.key]);
      }
      return;
    }

    // 2. Daily Listen shortcuts: Space play/pause, Left/Right +-3s, R replay current sentence, L toggle loop
    if (!state.examStudioOpen && !state.booksViewOpen && state.activeStep === "listen") {
      const pAudio = $("#passageAudio");
      const gAudio = $("#globalAudio");
      const liveAudio =
        pAudio && !pAudio.classList.contains("hidden") && pAudio.src
          ? pAudio
          : gAudio && gAudio.src
            ? gAudio
            : null;
      if (e.code === "Space") {
        e.preventDefault();
        if (liveAudio) {
          if (liveAudio.paused) liveAudio.play().catch(() => {});
          else liveAudio.pause();
        } else {
          $("#playFullBtn")?.click();
        }
      } else if (e.key === "ArrowLeft" && liveAudio && Number.isFinite(liveAudio.currentTime)) {
        e.preventDefault();
        liveAudio.currentTime = Math.max(0, liveAudio.currentTime - 3);
      } else if (e.key === "ArrowRight" && liveAudio && Number.isFinite(liveAudio.currentTime)) {
        e.preventDefault();
        const dur = Number.isFinite(liveAudio.duration) ? liveAudio.duration : liveAudio.currentTime + 3;
        liveAudio.currentTime = Math.min(dur, liveAudio.currentTime + 3);
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        const idx = state.lastListenSentenceIdx || 0;
        const p = state.currentPassage;
        if (!p || !p.sentences?.[idx]) return;
        const bundle = state.passageAudioCache[getCurrentPassageAudioKey()];
        if (bundle && bundle.segments?.[idx]) {
          playPassageSegment(bundle, idx);
        } else {
          speakText(p.sentences[idx].text, idx);
        }
      } else if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        $("#listenLoopToggle")?.click();
      }
      return;
    }

    // 3. Exam Listening Drill shortcuts: Space play/pause, Left/Right +-3s
    if (state.examStudioOpen && state.examMode === "exam_drill" && state.drill.activeId) {
      const drill = state.drill.sets.find((d) => d.id === state.drill.activeId);
      if (!drill || drill.skill !== "listening") return;
      const dAudio = $("#drillAudioPlayer");
      if (e.code === "Space") {
        e.preventDefault();
        if (dAudio && !dAudio.classList.contains("hidden") && dAudio.src) {
          if (dAudio.paused) dAudio.play().catch(() => {});
          else dAudio.pause();
        } else {
          $("#drillPlayAudioBtn")?.click();
        }
      } else if (e.key === "ArrowLeft" && dAudio && dAudio.src && Number.isFinite(dAudio.currentTime)) {
        e.preventDefault();
        dAudio.currentTime = Math.max(0, dAudio.currentTime - 3);
      } else if (e.key === "ArrowRight" && dAudio && dAudio.src && Number.isFinite(dAudio.currentTime)) {
        e.preventDefault();
        const dur = Number.isFinite(dAudio.duration) ? dAudio.duration : dAudio.currentTime + 3;
        dAudio.currentTime = Math.min(dur, dAudio.currentTime + 3);
      }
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
    await stopSpeakingRecordingAsync();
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
    if (item && typeof clearDrillDraft === "function") {
      clearDrillDraft(item.id);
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
    const wrongItems = [];
    qs.forEach((q, qi) => {
      if (state.drill.answers[qi] === q.answer) {
        right += 1;
      } else {
        wrongItems.push({
          qi,
          picked: state.drill.answers[qi],
          answer: q.answer,
          q: String(q.q || "").slice(0, 180),
        });
      }
    });
    if (typeof clearDrillDraft === "function") clearDrillDraft(item.id);
    if (typeof unmasterMistakesForDrill === "function") {
      unmasterMistakesForDrill(item.id, wrongItems.map((w) => w.qi));
    }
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
            wrong_items: wrongItems,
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
      if (typeof loadAiExplainCache === "function") loadAiExplainCache();
      if (typeof loadDrillDrafts === "function") loadDrillDrafts();
      if (typeof loadMasteredMistakes === "function") loadMasteredMistakes();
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
      selectDrillSet(found.id, true, { ignoreDraft: Boolean(redo) });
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

