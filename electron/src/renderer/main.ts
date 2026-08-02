(() => {
  const statusEl = document.getElementById("status")!;
  const kindleListEl = document.getElementById("book-list")!;
  const libraryListEl = document.getElementById("library-list")!;
  const searchEl = document.getElementById("search") as HTMLInputElement;
  const rescanButton = document.getElementById("rescan")!;
  const importClippingsButton = document.getElementById("import-clippings")!;
  const tabKindle = document.getElementById("tab-kindle")!;
  const tabLibrary = document.getElementById("tab-library")!;
  const kindleView = document.getElementById("kindle-view")!;
  const libraryView = document.getElementById("library-view")!;

  let importedIds = new Set<string>();
  let activeTab: "kindle" | "library" = "kindle";
  let kindleBooks: ScannedBook[] = [];
  let libraryBooks: LibraryBook[] = [];
  let hasClippingsFile = false;

  function setStatus(text: string): void {
    statusEl.textContent = text;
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
    return book.title.toLowerCase().includes(q) || book.authors.some((a) => a.toLowerCase().includes(q));
  }

  function buildKindleBookCard(book: ScannedBook): HTMLElement {
    const id = book.asin ?? book.path;
    const card = document.createElement("div");
    card.className = "book-card";

    const img = document.createElement("img");
    img.className = "cover";
    img.alt = book.title ?? "";
    card.appendChild(img);
    loadCoverInto(img, book.path, () => window.kindle.getCover(book.path));

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = book.title ?? "(untitled)";
    card.appendChild(title);

    const author = document.createElement("div");
    author.className = "author";
    author.textContent = book.authors.join(", ");
    card.appendChild(author);

    if (book.has_drm) {
      const badge = document.createElement("span");
      badge.className = "badge drm";
      badge.textContent = "DRM";
      card.appendChild(badge);
    }

    const importButton = document.createElement("button");
    importButton.className = "import-btn";
    const alreadyImported = importedIds.has(id);
    importButton.textContent = alreadyImported ? "Imported" : book.has_drm ? "DRM (can't import)" : "Import";
    importButton.disabled = alreadyImported || book.has_drm;
    importButton.addEventListener("click", async () => {
      importButton.disabled = true;
      importButton.textContent = "Importing...";
      const result = await window.kindle.importBook(book);
      if (result.success) {
        importedIds.add(id);
        importButton.textContent = "Imported";
      } else {
        importButton.disabled = false;
        importButton.textContent = "Import failed - retry";
        importButton.title = result.error ?? "";
      }
    });
    card.appendChild(importButton);

    return card;
  }

  function renderKindleList(books: ScannedBook[]): void {
    kindleListEl.innerHTML = "";
    if (books.length === 0 && kindleBooks.length > 0) {
      kindleListEl.innerHTML = "<p class='empty'>No books match your search.</p>";
      return;
    }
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
    setStatus("Looking for a connected Kindle...");
    kindleListEl.innerHTML = "";
    kindleBooks = [];

    const { volume, error } = await window.kindle.detectVolume();
    if (error) {
      hasClippingsFile = false;
      updateImportClippingsVisibility();
      setStatus(`Auto-detect unavailable: ${error}`);
      return;
    }
    if (!volume) {
      hasClippingsFile = false;
      updateImportClippingsVisibility();
      setStatus("No Kindle found. Connect one over USB and click Rescan.");
      return;
    }

    hasClippingsFile = volume.hasClippingsFile;
    updateImportClippingsVisibility();
    setStatus(`Found Kindle at ${volume.volumePath}. Scanning books...`);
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
      },
      onError: (message) => {
        if (myGeneration !== scanGeneration) return;
        setStatus(`Scan failed: ${message}`);
      },
    }, force);
  }

  function renderLibraryList(books: LibraryBook[]): void {
    libraryListEl.innerHTML = "";

    if (books.length === 0) {
      libraryListEl.innerHTML = libraryBooks.length === 0
        ? "<p class='empty'>No imported books yet. Import some from the Kindle tab.</p>"
        : "<p class='empty'>No books match your search.</p>";
      return;
    }

    for (const book of [...books].sort(byTitle)) {
      const card = document.createElement("div");
      card.className = "book-card";

      const img = document.createElement("img");
      img.className = "cover";
      img.alt = book.title;
      card.appendChild(img);
      loadCoverInto(img, book.id, () => window.kindle.getLibraryCover(book.id));

      const title = document.createElement("div");
      title.className = "title";
      title.textContent = book.title;
      card.appendChild(title);

      const author = document.createElement("div");
      author.className = "author";
      author.textContent = book.authors.join(", ");
      card.appendChild(author);

      const readButton = document.createElement("button");
      readButton.className = "read-btn";
      readButton.textContent = "Read";
      readButton.addEventListener("click", () => {
        window.location.href = `reader.html?id=${encodeURIComponent(book.id)}`;
      });
      card.appendChild(readButton);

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
    setStatus("Reading My Clippings.txt...");

    const prep = await window.kindle.prepareClippingsImport();
    if (prep.error) {
      setStatus(prep.error);
      importClippingsButton.removeAttribute("disabled");
      return;
    }
    if (prep.books.length === 0) {
      setStatus("No new highlights to import — everything's already up to date.");
      importClippingsButton.removeAttribute("disabled");
      return;
    }

    let addedTotal = 0;
    let booksWithAdditions = 0;
    let unresolvedTotal = 0;
    let unplacedNotesTotal = 0;

    for (let i = 0; i < prep.books.length; i++) {
      const book = prep.books[i];
      setStatus(`Importing highlights... book ${i + 1}/${prep.books.length} (${book.title})`);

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

    setStatus(
      `Imported ${addedTotal} highlight(s) across ${booksWithAdditions} book(s). ` +
        `Skipped ${prep.unmatchedTitleCount} unmatched book(s), ${unresolvedTotal} highlight(s) and ${unplacedNotesTotal} note(s) couldn't be placed.`
    );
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
