// NH English — Module: cards_sync.js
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

