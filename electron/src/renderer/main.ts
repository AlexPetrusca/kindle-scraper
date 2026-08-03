(() => {
  const statusEl = document.getElementById("status")!;
  const statusSpinnerEl = document.getElementById("status-spinner")!;
  const kindleListEl = document.getElementById("book-list")!;
  const libraryListEl = document.getElementById("library-list")!;
  const searchEl = document.getElementById("search") as HTMLInputElement;
  const rescanButton = document.getElementById("rescan")!;
  const importClippingsButton = document.getElementById("import-clippings")!;
  const tabKindle = document.getElementById("tab-kindle")!;
  const tabLibrary = document.getElementById("tab-library")!;
  const kindleView = document.getElementById("kindle-view")!;
  const libraryView = document.getElementById("library-view")!;
  const toastEl = document.getElementById("toast")!;
  const importProgressEl = document.getElementById("import-progress")!;
  const importProgressFillEl = document.getElementById("import-progress-fill")!;

  let importedIds = new Set<string>();
  let activeTab: "kindle" | "library" = "kindle";
  let kindleBooks: ScannedBook[] = [];
  let libraryBooks: LibraryBook[] = [];
  let hasClippingsFile = false;

  // Small hand-rolled icon set (inline SVG, no icon-font/library dependency
  // to keep with the no-bundler/no-extra-deps setup) shared by empty states
  // and dynamic button labels below.
  const ICONS = {
    tablet: `<svg class="icon icon-xl" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2.2"/><path d="M11 18h2"/></svg>`,
    books: `<svg class="icon icon-xl" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="4" height="16"/><rect x="9" y="2" width="4" height="18"/><rect x="15" y="6" width="4" height="14"/></svg>`,
    search: `<svg class="icon icon-xl" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>`,
    alert: `<svg class="icon icon-xl" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/></svg>`,
    download: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>`,
    check: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`,
    bookOpen: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6a6 6 0 0 0-6-2H3v14h3a6 6 0 0 1 6 2 6 6 0 0 1 6-2h3V4h-3a6 6 0 0 0-6 2z"/><path d="M12 6v14"/></svg>`,
    lock: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`,
    retry: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v5h5"/><path d="M4.6 9a8 8 0 1 1 1.5 8.5"/></svg>`,
    trash: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg>`,
  };

  // 1x1 transparent GIF — given to every cover <img> immediately so the
  // browser always has a valid src to paint. Without this, the brief window
  // before loadCoverInto's fetch resolves renders as a broken-image glyph
  // with the (often long) alt text spilling out of the card.
  const BLANK_COVER =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";

  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  function showToast(message: string, durationMs = 5000): void {
    toastEl.textContent = message;
    toastEl.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("visible"), durationMs);
  }

  function setImportProgress(fraction: number | null): void {
    if (fraction === null) {
      importProgressEl.style.display = "none";
      importProgressFillEl.style.width = "0";
      return;
    }
    importProgressEl.style.display = "";
    importProgressFillEl.style.width = `${Math.round(fraction * 100)}%`;
  }

  // Local, network-free best-effort cleanup of the raw on-device filename
  // (common for anything sourced outside the Kindle store, e.g.
  // "Title -- Author -- Year -- Publisher -- ISBN -- uploader" or
  // "Title - Author (Year) - libgen.li") — display-only, never changes the
  // underlying book.title used for search matching or import. Imported
  // books get a much better version of this from the metadata lookup (see
  // metadataLookup.ts) once that resolves; this just keeps the much larger
  // raw Kindle-tab list readable before anything is imported.
  function cleanRawTitle(raw: string, authors: string[] = []): string {
    if (!raw) return raw;
    let t = raw.replace(/_/g, " ").replace(/\s+/g, " ").trim();
    const dashSplit = t.split(/\s+--\s+/);
    if (dashSplit.length > 1) t = dashSplit[0];
    t = t.replace(/\s*-\s*(libgen\.\w+|anna'?s archive)\s*$/i, "");
    t = t.replace(/\s*\(\d{4}[^)]*\)\s*$/, "");
    for (const author of authors) {
      const prefix = `${author} - `;
      if (author && t.toLowerCase().startsWith(prefix.toLowerCase())) {
        t = t.slice(prefix.length);
        break;
      }
    }
    return t.trim() || raw;
  }

  function escapeHtml(s: string): string {
    const div = document.createElement("div");
    div.textContent = s;
    return div.innerHTML;
  }

  function emptyStateHTML(opts: { icon?: string; spinner?: boolean; title: string; message?: string }): string {
    const iconHtml = opts.spinner
      ? `<div class="empty-icon"><div class="spinner" style="width:22px;height:22px;border-width:2.5px;"></div></div>`
      : opts.icon
      ? `<div class="empty-icon">${opts.icon}</div>`
      : "";
    return `<div class="empty-state">${iconHtml}<h3>${escapeHtml(opts.title)}</h3>${
      opts.message ? `<p>${escapeHtml(opts.message)}</p>` : ""
    }</div>`;
  }

  function setStatus(text: string): void {
    statusEl.textContent = text;
  }

  function setBusy(busy: boolean): void {
    statusSpinnerEl.style.display = busy ? "" : "none";
  }

  // Only shown on the Library tab (that's where imported books live, so
  // that's where "apply Kindle highlights to them" belongs), and only when
  // a connected Kindle actually has a My Clippings.txt to import from.
  function updateImportClippingsVisibility(): void {
    importClippingsButton.style.display = activeTab === "library" && hasClippingsFile ? "" : "none";
  }

  function showTab(tab: "kindle" | "library"): void {
    activeTab = tab;
    const isKindle = tab === "kindle";
    kindleView.style.display = isKindle ? "" : "none";
    libraryView.style.display = isKindle ? "none" : "";
    tabKindle.classList.toggle("active", isKindle);
    tabLibrary.classList.toggle("active", !isKindle);
    rescanButton.style.display = isKindle ? "" : "none";
    updateImportClippingsVisibility();
    if (isKindle) applySearch();
    else renderLibrary();
  }

  function guessImageMime(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
    return "image/jpeg";
  }

  // Keyed by a stable per-book id so re-rendering a card (e.g. while the user
  // is typing a search query) reuses the already-fetched image instead of
  // re-requesting it over IPC every keystroke.
  const coverUrlCache = new Map<string, string>();

  async function loadCoverInto(imgEl: HTMLImageElement, key: string, fetcher: () => Promise<Uint8Array | null>): Promise<void> {
    const cached = coverUrlCache.get(key);
    if (cached) {
      imgEl.src = cached;
      return;
    }
    imgEl.src = BLANK_COVER;
    imgEl.classList.add("loading");
    const bytes = await fetcher();
    if (!bytes) return;
    const blob = new Blob([new Uint8Array(bytes)], { type: guessImageMime(bytes) });
    const url = URL.createObjectURL(blob);
    coverUrlCache.set(key, url);
    imgEl.src = url;
    imgEl.classList.remove("loading");
  }

  function byTitle(a: { title?: string | null }, b: { title?: string | null }): number {
    return (a.title ?? "").localeCompare(b.title ?? "", undefined, { sensitivity: "base" });
  }

  function kindleMatchesQuery(book: ScannedBook, q: string): boolean {
    return (book.title ?? "").toLowerCase().includes(q) || book.authors.some((a) => a.toLowerCase().includes(q));
  }

  function libraryMatchesQuery(book: LibraryBook, q: string): boolean {
    const titles = [book.title, book.cleanTitle].filter((t): t is string => !!t);
    const authors = [...book.authors, ...(book.cleanAuthors ?? [])];
    return titles.some((t) => t.toLowerCase().includes(q)) || authors.some((a) => a.toLowerCase().includes(q));
  }

  type ImportBtnState = "idle" | "drm" | "imported" | "importing" | "failed";

  function setImportButtonState(button: HTMLButtonElement, state: ImportBtnState, errorMsg?: string): void {
    button.className = "btn import-btn";
    button.disabled = false;
    let icon = ICONS.download;
    let label = "Import";
    if (state === "drm") {
      button.disabled = true;
      icon = ICONS.lock;
      label = "DRM protected";
    } else if (state === "imported") {
      button.disabled = true;
      button.classList.add("btn-success");
      icon = ICONS.check;
      label = "Imported";
    } else if (state === "importing") {
      button.disabled = true;
      icon = `<div class="spinner"></div>`;
      label = "Importing…";
    } else if (state === "failed") {
      button.classList.add("btn-danger-outline");
      icon = ICONS.retry;
      label = "Retry import";
      button.title = errorMsg ?? "";
    } else {
      button.classList.add("btn-primary");
    }
    button.innerHTML = `${icon}<span class="btn-label">${label}</span>`;
  }

  function buildKindleBookCard(book: ScannedBook): HTMLElement {
    const id = book.asin ?? book.path;
    const card = document.createElement("div");
    card.className = "book-card";

    const coverWrap = document.createElement("div");
    coverWrap.className = "cover-wrap";
    card.appendChild(coverWrap);

    const img = document.createElement("img");
    img.className = "cover";
    img.alt = book.title ?? "";
    coverWrap.appendChild(img);
    loadCoverInto(img, book.path, () => window.kindle.getCover(book.path));

    if (book.has_drm) {
      const badge = document.createElement("span");
      badge.className = "badge badge-danger drm";
      badge.textContent = "DRM";
      coverWrap.appendChild(badge);
    }

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = book.title ? cleanRawTitle(book.title, book.authors) : "(untitled)";
    card.appendChild(title);

    const author = document.createElement("div");
    author.className = "author";
    author.textContent = book.authors.join(", ");
    card.appendChild(author);

    const importButton = document.createElement("button") as HTMLButtonElement;
    const alreadyImported = importedIds.has(id);
    setImportButtonState(importButton, alreadyImported ? "imported" : book.has_drm ? "drm" : "idle");
    importButton.addEventListener("click", async () => {
      setImportButtonState(importButton, "importing");
      const result = await window.kindle.importBook(book);
      if (result.success) {
        importedIds.add(id);
        setImportButtonState(importButton, "imported");
      } else {
        setImportButtonState(importButton, "failed", result.error);
      }
    });
    card.appendChild(importButton);

    return card;
  }

  function renderKindleList(books: ScannedBook[]): void {
    if (books.length === 0) {
      if (kindleBooks.length > 0) {
        kindleListEl.innerHTML = emptyStateHTML({
          icon: ICONS.search,
          title: "No matches",
          message: `No books match "${searchEl.value.trim()}".`,
        });
      }
      // Otherwise leave whatever scan-progress empty state is already
      // showing (detecting / scanning / not-found) — see scanAndRender.
      return;
    }
    kindleListEl.innerHTML = "";
    for (const book of [...books].sort(byTitle)) kindleListEl.appendChild(buildKindleBookCard(book));
  }

  // Called as each book streams in during a scan. Re-renders the whole (filtered,
  // sorted) list rather than just appending — covers are cache-keyed by path so
  // this doesn't refetch anything already loaded, and scan itself (~100ms/book of
  // real parsing) dwarfs the cost of rebuilding a ~100-book list.
  function appendKindleCardIfMatches(): void {
    applySearch();
  }

  function applySearch(): void {
    const q = searchEl.value.trim().toLowerCase();
    if (activeTab === "library") {
      renderLibraryList(!q ? libraryBooks : libraryBooks.filter((b) => libraryMatchesQuery(b, q)));
    } else {
      renderKindleList(!q ? kindleBooks : kindleBooks.filter((b) => kindleMatchesQuery(b, q)));
    }
  }

  // Guards against overlapping scans (double-clicking Rescan, a USB
  // volume-change event firing mid-scan, a dev-mode reload racing an
  // in-flight scan, etc.) — each scan captures the generation it was started
  // with, and a stale one's callbacks are ignored once a newer scan begins,
  // so books never get double-counted/double-rendered.
  let scanGeneration = 0;

  async function scanAndRender(force = false): Promise<void> {
    const myGeneration = ++scanGeneration;
    setBusy(true);
    setStatus("Looking for a connected Kindle...");
    kindleListEl.innerHTML = emptyStateHTML({ spinner: true, title: "Looking for your Kindle…" });
    kindleBooks = [];

    const { volume, error } = await window.kindle.detectVolume();
    if (error) {
      hasClippingsFile = false;
      updateImportClippingsVisibility();
      setStatus(`Auto-detect unavailable: ${error}`);
      setBusy(false);
      kindleListEl.innerHTML = emptyStateHTML({ icon: ICONS.alert, title: "Can't auto-detect a Kindle", message: error });
      return;
    }
    if (!volume) {
      hasClippingsFile = false;
      updateImportClippingsVisibility();
      setStatus("No Kindle found. Connect one over USB and click Rescan.");
      setBusy(false);
      kindleListEl.innerHTML = emptyStateHTML({
        icon: ICONS.tablet,
        title: "No Kindle connected",
        message: "Connect your Kindle over USB, then click Rescan.",
      });
      return;
    }

    hasClippingsFile = volume.hasClippingsFile;
    updateImportClippingsVisibility();
    setStatus(`Found Kindle at ${volume.volumePath}. Scanning books...`);
    kindleListEl.innerHTML = emptyStateHTML({ spinner: true, title: "Scanning documents…" });
    let count = 0;
    window.kindle.scanBooksStreaming(volume.documentsPath, {
      onBook: (book) => {
        if (myGeneration !== scanGeneration) return;
        count++;
        kindleBooks.push(book);
        appendKindleCardIfMatches();
        setStatus(`${count} book(s) found on ${volume.volumePath}...`);
      },
      onDone: () => {
        if (myGeneration !== scanGeneration) return;
        setStatus(`${count} book(s) found on ${volume.volumePath}`);
        setBusy(false);
        if (count === 0) {
          kindleListEl.innerHTML = emptyStateHTML({
            icon: ICONS.books,
            title: "No books found",
            message: "This Kindle's documents folder doesn't have any KFX or AZW3 books.",
          });
        }
      },
      onError: (message) => {
        if (myGeneration !== scanGeneration) return;
        setStatus(`Scan failed: ${message}`);
        setBusy(false);
        if (count === 0) {
          kindleListEl.innerHTML = emptyStateHTML({ icon: ICONS.alert, title: "Scan failed", message });
        }
      },
    }, force);
  }

  function renderLibraryList(books: LibraryBook[]): void {
    if (books.length === 0) {
      libraryListEl.innerHTML =
        libraryBooks.length === 0
          ? emptyStateHTML({
              icon: ICONS.books,
              title: "Your library is empty",
              message: "Import books from the Kindle tab to see them here.",
            })
          : emptyStateHTML({
              icon: ICONS.search,
              title: "No matches",
              message: `No books match "${searchEl.value.trim()}".`,
            });
      return;
    }

    libraryListEl.innerHTML = "";
    const sortedBooks = [...books].sort((a, b) => byTitle({ title: a.cleanTitle ?? a.title }, { title: b.cleanTitle ?? b.title }));
    for (const book of sortedBooks) {
      const card = document.createElement("div");
      card.className = "book-card";

      const coverWrap = document.createElement("div");
      coverWrap.className = "cover-wrap";
      card.appendChild(coverWrap);

      const deleteButton = document.createElement("button");
      deleteButton.className = "icon-btn delete-btn";
      deleteButton.title = "Delete from library";
      deleteButton.innerHTML = ICONS.trash;
      deleteButton.addEventListener("click", async (event) => {
        event.stopPropagation();
        const displayTitle = book.cleanTitle ?? book.title;
        if (!confirm(`Delete "${displayTitle}" from your library? This can't be undone.`)) return;
        await window.kindle.deleteBook(book.id);
        libraryBooks = libraryBooks.filter((b) => b.id !== book.id);
        importedIds.delete(book.asin ?? book.id);
        applySearch();
      });
      coverWrap.appendChild(deleteButton);

      const img = document.createElement("img");
      img.className = "cover";
      img.alt = book.title;
      coverWrap.appendChild(img);
      loadCoverInto(img, book.id, () => window.kindle.getLibraryCover(book.id));

      const displayAuthors = book.cleanAuthors?.length ? book.cleanAuthors : book.authors;

      const title = document.createElement("div");
      title.className = "title";
      title.textContent = book.cleanTitle ?? book.title;
      card.appendChild(title);

      const author = document.createElement("div");
      author.className = "author";
      author.textContent = book.publishedYear
        ? `${displayAuthors.join(", ")} · ${book.publishedYear}`
        : displayAuthors.join(", ");
      card.appendChild(author);

      const progressBar = document.createElement("div");
      progressBar.className = "progress-bar";
      const progressFill = document.createElement("div");
      progressFill.className = "progress-bar-fill";
      progressBar.appendChild(progressFill);
      coverWrap.appendChild(progressBar);

      const readButton = document.createElement("button");
      readButton.className = "btn read-btn";
      readButton.innerHTML = `${ICONS.bookOpen}<span class="btn-label">Read</span>`;
      readButton.addEventListener("click", () => {
        window.location.href = `reader.html?id=${encodeURIComponent(book.id)}`;
      });
      card.appendChild(readButton);

      window.kindle.getReadingPosition(book.id).then((progress) => {
        if (!progress) return;
        readButton.innerHTML = `${ICONS.bookOpen}<span class="btn-label">Continue</span>`;
        if (typeof progress.percentage === "number" && progress.percentage > 0) {
          progressBar.classList.add("visible");
          progressFill.style.width = `${Math.min(100, progress.percentage * 100)}%`;
        }
      });

      libraryListEl.appendChild(card);
    }
  }

  async function renderLibrary(): Promise<void> {
    libraryBooks = await window.kindle.listLibrary();
    importedIds = new Set(libraryBooks.map((b) => b.asin ?? b.id));
    applySearch();
  }

  async function runClippingsImport(): Promise<void> {
    importClippingsButton.setAttribute("disabled", "true");
    setBusy(true);
    setStatus("Reading My Clippings.txt...");

    const prep = await window.kindle.prepareClippingsImport();
    if (prep.error) {
      setStatus(prep.error);
      showToast(prep.error);
      setBusy(false);
      importClippingsButton.removeAttribute("disabled");
      return;
    }
    if (prep.books.length === 0) {
      setStatus("No new highlights to import — everything's already up to date.");
      showToast("No new highlights to import — everything's already up to date.");
      setBusy(false);
      importClippingsButton.removeAttribute("disabled");
      return;
    }

    let addedTotal = 0;
    let booksWithAdditions = 0;
    let unresolvedTotal = 0;
    let unplacedNotesTotal = 0;

    setImportProgress(0);
    for (let i = 0; i < prep.books.length; i++) {
      const book = prep.books[i];
      setStatus(`Importing highlights... book ${i + 1}/${prep.books.length} (${book.title})`);
      setImportProgress(i / prep.books.length);

      const epubBytes = await window.kindle.getLibraryEpub(book.bookId);
      if (!epubBytes) {
        unresolvedTotal += book.highlightCandidates.length;
        continue;
      }

      const cfiBySourceKey = await resolveClippingCfis(epubBytes, book.highlightCandidates);
      const resolvedHighlights: ResolvedClippingHighlight[] = [];
      const unresolvedSourceKeys: string[] = [];
      for (const candidate of book.highlightCandidates) {
        const cfiRange = cfiBySourceKey.get(candidate.sourceKey);
        if (cfiRange) {
          resolvedHighlights.push({ sourceKey: candidate.sourceKey, cfiRange, text: candidate.searchText, locationStart: candidate.locationStart });
        } else {
          unresolvedSourceKeys.push(candidate.sourceKey);
        }
      }

      const result = await window.kindle.commitClippingsForBook(
        book.bookId,
        resolvedHighlights,
        unresolvedSourceKeys,
        book.noteCandidates
      );
      if (result.added > 0) booksWithAdditions++;
      addedTotal += result.added;
      unresolvedTotal += unresolvedSourceKeys.length;
      unplacedNotesTotal += result.unplacedNotes;
    }

    const summary =
      `Imported ${addedTotal} highlight(s) across ${booksWithAdditions} book(s). ` +
      `Skipped ${prep.unmatchedTitleCount} unmatched book(s), ${unresolvedTotal} highlight(s) and ${unplacedNotesTotal} note(s) couldn't be placed.`;
    setStatus(summary);
    showToast(summary, 7000);
    setImportProgress(null);
    setBusy(false);
    importClippingsButton.removeAttribute("disabled");
  }

  searchEl.addEventListener("input", applySearch);

  rescanButton.addEventListener("click", () => scanAndRender(true));
  importClippingsButton.addEventListener("click", runClippingsImport);
  tabKindle.addEventListener("click", () => showTab("kindle"));
  tabLibrary.addEventListener("click", () => showTab("library"));
  window.kindle.onVolumesChanged(() => scanAndRender());

  window.kindle.listLibrary().then((books) => {
    importedIds = new Set(books.map((b) => b.asin ?? b.id));
    scanAndRender();
  });
})();
