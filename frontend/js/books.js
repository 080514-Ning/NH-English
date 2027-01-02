// NH English — Module: books.js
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
    gridEl.replaceChildren();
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
        boxEl.replaceChildren();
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
      if (e.isComposing || e.keyCode === 229) return;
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

