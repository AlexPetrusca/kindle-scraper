(() => {
  const toolbarEl = document.getElementById("toolbar")!;
  const progressEl = document.getElementById("progress")!;
  const pageEl = document.getElementById("page")!;
  const titleEl = document.getElementById("title")!;
  const statusEl = document.getElementById("status")!;
  const toastEl = document.getElementById("toast")!;

  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  function showToast(message: string, durationMs = 5000): void {
    toastEl.textContent = message;
    toastEl.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("visible"), durationMs);
  }
  const prevButton = document.getElementById("prev") as HTMLButtonElement;
  const nextButton = document.getElementById("next") as HTMLButtonElement;
  const fontSmallerButton = document.getElementById("font-smaller")!;
  const fontLargerButton = document.getElementById("font-larger")!;
  const themeToggleButton = document.getElementById("theme-toggle")!;
  const layoutToggleButton = document.getElementById("layout-toggle")!;
  const progressFillEl = document.getElementById("progress-fill")!;
  const progressLabelEl = document.getElementById("progress-label")!;
  const contextMenuEl = document.getElementById("context-menu")!;
  const colorSwatchButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".color-swatch"));
  const underlineButton = document.getElementById("underline-btn")!;
  const notePopoverEl = document.getElementById("note-popover")!;
  const noteTextarea = document.getElementById("note-textarea") as HTMLTextAreaElement;
  const noteSaveButton = document.getElementById("note-save")!;
  const noteDeleteButton = document.getElementById("note-delete")!;
  const noteCloseButton = document.getElementById("note-close")!;
  const highlightsToggleButton = document.getElementById("highlights-toggle")!;
  const highlightsSidebarEl = document.getElementById("highlights-sidebar")!;
  const highlightsListEl = document.getElementById("highlights-list")!;
  const highlightsCountEl = document.getElementById("highlights-count")!;
  const sidebarCloseButton = document.getElementById("sidebar-close")!;
  const exportHighlightsButton = document.getElementById("export-highlights") as HTMLButtonElement;
  const reloadHighlightsButton = document.getElementById("reload-highlights") as HTMLButtonElement;
  const searchToggleButton = document.getElementById("search-toggle")!;
  const searchSidebarEl = document.getElementById("search-sidebar")!;
  const searchSidebarCloseButton = document.getElementById("search-sidebar-close")!;
  const searchQueryInput = document.getElementById("search-query") as HTMLInputElement;
  const searchResultsListEl = document.getElementById("search-results-list")!;
  const searchResultCountEl = document.getElementById("search-result-count")!;

  // Small hand-rolled icon set (inline SVG, no icon-font/library dependency)
  // for the pieces of UI that swap their icon based on state.
  const ICONS = {
    sun: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
    moon: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/></svg>`,
    layoutSingle: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3" width="10" height="18" rx="1.5"/></svg>`,
    layoutDouble: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="9" height="16" rx="1.2"/><rect x="13" y="4" width="9" height="16" rx="1.2"/></svg>`,
    pencil: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:12px;height:12px"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
    bookmarkLg: `<svg class="icon icon-xl" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/></svg>`,
  };

  const FONT_STEPS = [80, 90, 100, 110, 120, 130, 150, 170];
  const FONT_STORAGE_KEY = "kindle-scraper-font-size";
  const THEME_STORAGE_KEY = "kindle-scraper-theme";
  const LAYOUT_STORAGE_KEY = "kindle-scraper-layout";

  type Theme = "dark" | "light";
  type Layout = "single" | "double";

  // Applied to every section regardless of theme, so oversized images or
  // long unbroken words/URLs in the book's own content can never force the
  // page wider than the column and create horizontal overflow.
  const RESPONSIVE_CONTENT_RULES = {
    body: { "overflow-wrap": "break-word !important", "word-wrap": "break-word !important" },
    "img, svg": { "max-width": "100% !important", height: "auto !important" },
    pre: { "white-space": "pre-wrap !important", "overflow-wrap": "break-word !important" },
  };

  const READING_THEMES: Record<Theme, Record<string, Record<string, string>>> = {
    light: {
      ...RESPONSIVE_CONTENT_RULES,
      html: { background: "#efece4 !important" },
      body: {
        ...RESPONSIVE_CONTENT_RULES.body,
        background: "#efece4 !important",
        color: "#2b2620 !important",
        "font-family": "Georgia, 'Iowan Old Style', 'Palatino Linotype', Palatino, serif !important",
        "line-height": "1.65 !important",
        padding: "0 5% !important",
      },
      p: { color: "#2b2620 !important" },
      a: { color: "#3a6ea5 !important" },
    },
    dark: {
      ...RESPONSIVE_CONTENT_RULES,
      html: { background: "#121214 !important" },
      body: {
        ...RESPONSIVE_CONTENT_RULES.body,
        background: "#121214 !important",
        color: "#e8e8ea !important",
        "font-family": "Georgia, 'Iowan Old Style', 'Palatino Linotype', Palatino, serif !important",
        "line-height": "1.65 !important",
        padding: "0 5% !important",
      },
      p: { color: "#e8e8ea !important" },
      a: { color: "#7aa2f7 !important" },
    },
  };

  const UNDERLINE_COLOR = "#5b8def";

  const PANEL_EDGE_MARGIN = 8;

  interface AnchorRect {
    left: number;
    right: number;
    top: number;
    bottom: number;
  }

  // Horizontal center of whichever page the anchor is on — the left or right
  // column in 2-page (spread) layout, or the single page in 1-page layout —
  // rather than the anchor's own (often off-center) horizontal position.
  // Centering on the anchor directly reads as "misplaced" for a short
  // highlight or one near a column edge, and doesn't match how popovers in
  // other apps generally behave (anchored to the content region, not the
  // exact click point).
  function pageCenterXFor(anchor: AnchorRect): number {
    const page = pageEl.getBoundingClientRect();
    if (!isSpreadActive) {
      return (page.left + page.right) / 2;
    }
    const mid = (page.left + page.right) / 2;
    const anchorCenter = (anchor.left + anchor.right) / 2;
    return anchorCenter < mid ? (page.left + mid) / 2 : (mid + page.right) / 2;
  }

  // Positions a floating panel next to an anchor (a highlight mark's rect, or
  // a click point treated as a zero-height rect). Prefers sitting above the
  // anchor — reads naturally as "attached to what you just clicked" — but
  // flips below when there isn't room above (a highlight near the top of the
  // page) so it doesn't get clamped into overlapping the anchor itself or,
  // worse, jump somewhere else on the page entirely. Horizontal position is
  // still clamped to the window edges either way.
  function positionPanel(panel: HTMLElement, anchor: AnchorRect): void {
    const centerX = pageCenterXFor(anchor);
    panel.classList.remove("below");
    panel.style.left = `${centerX}px`;
    panel.style.top = `${anchor.top}px`;

    // The panel's real size (the note popover's height especially, which
    // depends on note length) isn't known until it's actually rendered,
    // which only happens once the caller adds "visible" right after this
    // call, so wait a frame for that to land before measuring/deciding.
    requestAnimationFrame(() => {
      const minTop = toolbarEl.getBoundingClientRect().bottom + PANEL_EDGE_MARGIN;
      const maxBottom = progressEl.getBoundingClientRect().top - PANEL_EDGE_MARGIN;
      const panelHeight = panel.getBoundingClientRect().height;

      const roomAbove = anchor.top - minTop;
      const roomBelow = maxBottom - anchor.bottom;
      const showBelow = panelHeight > roomAbove && roomBelow > roomAbove;

      panel.classList.toggle("below", showBelow);
      const baseTop = showBelow ? anchor.bottom : anchor.top;
      panel.style.top = `${baseTop}px`;

      // Safety net for extreme cases (e.g. a tiny window) where the panel
      // still doesn't fully fit even on its preferred side.
      const rect = panel.getBoundingClientRect();
      let dx = 0;
      let dy = 0;
      if (rect.left < PANEL_EDGE_MARGIN) dx = PANEL_EDGE_MARGIN - rect.left;
      else if (rect.right > window.innerWidth - PANEL_EDGE_MARGIN) dx = window.innerWidth - PANEL_EDGE_MARGIN - rect.right;
      if (rect.top < minTop) dy = minTop - rect.top;
      else if (rect.bottom > maxBottom) dy = maxBottom - rect.bottom;
      if (dx || dy) {
        panel.style.left = `${centerX + dx}px`;
        panel.style.top = `${baseTop + dy}px`;
      }
    });
  }

  function hidePanels(): void {
    contextMenuEl.classList.remove("visible");
    notePopoverEl.classList.remove("visible");
  }

  // Standard popover convention: clicking anywhere outside it dismisses it.
  // (Clicks inside the book content are covered separately by
  // rendition.on("mousedown", ...) below, since that content lives in an
  // iframe outside this document's reach.)
  document.addEventListener("mousedown", (event) => {
    const target = event.target as Node;
    if (notePopoverEl.contains(target) || contextMenuEl.contains(target)) return;
    hidePanels();
  });

  // Set once the rendition exists (inside main()) — the sidebar toggle is
  // wired up before that, since it doesn't otherwise depend on the book
  // being loaded.
  let activeRendition: EpubRendition | null = null;
  // Tracks epub.js's *actual* rendered spread (divisor > 1 means two visible
  // columns), which can differ from the "two-page" layout preference: with
  // spread:"auto", epub.js drops to a single column on its own once the
  // viewer gets too narrow (e.g. the highlights sidebar eating width), but
  // body still carries the "two-page" class since that reflects the user's
  // chosen preference, not what's actually on screen right now.
  let isSpreadActive = false;

  // Highlights and Search share one right-hand slot — opening one closes
  // the other, same "conserve space" reasoning as the header fix earlier.
  type SidebarMode = "highlights" | "search" | null;
  let openSidebar: SidebarMode = null;

  function setOpenSidebar(mode: SidebarMode): void {
    openSidebar = mode;
    highlightsSidebarEl.classList.toggle("open", mode === "highlights");
    highlightsToggleButton.classList.toggle("active", mode === "highlights");
    searchSidebarEl.classList.toggle("open", mode === "search");
    searchToggleButton.classList.toggle("active", mode === "search");
    // #viewer-wrap's width changes with the sidebar (flexbox), but epub.js
    // only re-measures on its own on a window resize — without this the
    // already-rendered page keeps its old (wider) size and overlaps the
    // sidebar instead of reflowing into the narrower space.
    requestAnimationFrame(() => activeRendition?.resize());
    if (mode === "search") requestAnimationFrame(() => searchQueryInput.focus());
  }
  highlightsToggleButton.addEventListener("click", () => setOpenSidebar(openSidebar === "highlights" ? null : "highlights"));
  sidebarCloseButton.addEventListener("click", () => setOpenSidebar(null));
  searchToggleButton.addEventListener("click", () => setOpenSidebar(openSidebar === "search" ? null : "search"));
  searchSidebarCloseButton.addEventListener("click", () => setOpenSidebar(null));

  async function main(): Promise<void> {
    const id = new URLSearchParams(window.location.search).get("id");
    if (!id) {
      statusEl.textContent = "No book specified.";
      return;
    }

    statusEl.innerHTML = `<div class="spinner"></div>Loading...`;
    const bytes = await window.kindle.getLibraryEpub(id);
    if (!bytes) {
      statusEl.textContent = "Could not find this book in your library.";
      return;
    }

    let theme: Theme = (localStorage.getItem(THEME_STORAGE_KEY) as Theme) || "dark";
    let layout: Layout = (localStorage.getItem(LAYOUT_STORAGE_KEY) as Layout) || "single";

    const book = ePub(toArrayBuffer(bytes));
    const rendition = book.renderTo("viewer", {
      width: "100%",
      height: "100%",
      spread: layout === "double" ? "auto" : "none",
    });
    activeRendition = rendition;
    rendition.on("layout", (props: { divisor?: number }) => {
      isSpreadActive = (props?.divisor ?? 1) > 1;
    });

    // Migrate highlights saved before color/underline support existed.
    const rawHighlights = (await window.kindle.getHighlights(id)) as Partial<BookHighlight>[];
    let highlights: BookHighlight[] = rawHighlights.map(
      (h) => ({ color: "#ffd60a", style: "highlight", ...h } as BookHighlight)
    );
    let pendingSelection: { cfiRange: string; text: string } | null = null;
    let activeHighlightId: string | null = null;

    function persistHighlights(): void {
      window.kindle.saveHighlights(id!, highlights);
    }

    // Compares two CFIs by reading-order position (spine index, then position
    // within that section) — not a general string sort, so highlights end up
    // ordered the way they'd be encountered while reading the book.
    const cfiComparator = new ePub.CFI();

    function renderHighlightsList(): void {
      highlightsListEl.innerHTML = "";
      highlightsCountEl.textContent = highlights.length > 0 ? ` (${highlights.length})` : "";
      exportHighlightsButton.toggleAttribute("disabled", highlights.length === 0);
      if (highlights.length === 0) {
        highlightsListEl.innerHTML = `<div class="empty-state"><div class="empty-icon">${ICONS.bookmarkLg}</div><h3>No highlights yet</h3><p>Select some text in the book, then choose a color or underline to save it here.</p></div>`;
        return;
      }
      const sorted = [...highlights].sort((a, b) => cfiComparator.compare(a.cfiRange, b.cfiRange));
      for (const h of sorted) {
        const item = document.createElement("div");
        item.className = "highlight-item";
        item.dataset.highlightId = h.id;
        item.style.borderLeftColor = h.color;
        item.addEventListener("click", () => rendition.display(h.cfiRange));

        const quote = document.createElement("div");
        quote.className = "highlight-quote";
        quote.textContent = h.text;
        if (h.style === "underline") {
          quote.style.textDecoration = "underline";
          quote.style.textDecorationColor = h.color;
        }
        item.appendChild(quote);

        if (h.note) {
          const badge = document.createElement("span");
          badge.className = "highlight-note-badge";
          badge.innerHTML = ICONS.pencil;
          badge.title = "Has a note";
          item.appendChild(badge);

          const note = document.createElement("div");
          note.className = "highlight-note";
          note.textContent = h.note;
          item.appendChild(note);
        }

        const deleteBtn = document.createElement("button");
        deleteBtn.className = "highlight-delete";
        deleteBtn.innerHTML = ICONS.close;
        deleteBtn.title = "Delete highlight";
        deleteBtn.setAttribute("aria-label", "Delete highlight");
        deleteBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          deleteHighlight(h.id);
        });
        item.appendChild(deleteBtn);

        highlightsListEl.appendChild(item);
      }
    }

    exportHighlightsButton.addEventListener("click", () => {
      if (highlights.length === 0) return;
      const sorted = [...highlights].sort((a, b) => cfiComparator.compare(a.cfiRange, b.cfiRange));
      const title = titleEl.textContent || id;
      const lines = [`# ${title}`, ""];
      for (const h of sorted) {
        lines.push(`> ${h.text}`);
        if (h.note) lines.push("", `**Note:** ${h.note}`);
        lines.push("", "---", "");
      }
      const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title.replace(/[\\/:*?"<>|]/g, "").trim() || "highlights"}.md`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // Forces a fresh check of this one book's highlights/notes against My
    // Clippings.txt — bypasses the "already attempted" ledger (force: true)
    // so it also picks up anything that failed before (e.g. a highlight that
    // couldn't be matched until a later, better EPUB conversion). Books are
    // now imported with this running automatically once; this is for
    // re-checking afterward; e.g. after reading further on the Kindle.
    reloadHighlightsButton.addEventListener("click", async () => {
      reloadHighlightsButton.disabled = true;
      const prevIcon = reloadHighlightsButton.innerHTML;
      reloadHighlightsButton.innerHTML = `<div class="spinner"></div>`;
      try {
        const result = await importClippingsForBook(id!, true);
        if (result.error) {
          showToast(result.error, 7000);
        } else {
          const rawFresh = (await window.kindle.getHighlights(id!)) as Partial<BookHighlight>[];
          const fresh: BookHighlight[] = rawFresh.map((h) => ({ color: "#ffd60a", style: "highlight", ...h } as BookHighlight));
          for (const h of highlights) rendition.annotations.remove(h.cfiRange, h.style);
          highlights = fresh;
          for (const h of highlights) addHighlightAnnotation(h);
          renderHighlightsList();

          const skipped = result.unresolved + result.unplacedNotes;
          const summary =
            result.added === 0 && skipped === 0
              ? "Already up to date — no new highlights or notes found."
              : `Added ${result.added} new highlight(s)/note(s).` + (skipped > 0 ? ` ${skipped} couldn't be placed.` : "");
          showToast(summary, 6000);
        }
      } finally {
        reloadHighlightsButton.disabled = false;
        reloadHighlightsButton.innerHTML = prevIcon;
      }
    });

    // Full-book text search. Uses findAllInSection (clippingsResolve.ts) —
    // the same cross-node-aware search built for clippings import — instead
    // of epub.js's own Section.find(), which only matches within a single
    // text node and misses queries split by inline markup (e.g. "the
    // <em>quick</em> fox").
    async function searchBook(query: string): Promise<{ cfi: string; excerpt: string }[]> {
      const results: { cfi: string; excerpt: string }[] = [];
      const sections: EpubSection[] = [];
      book.spine.each((section: EpubSection) => sections.push(section));
      for (const section of sections) {
        await section.load(book.load.bind(book));
        results.push(...findAllInSection(section, query));
        section.unload();
      }
      return results;
    }

    function renderSearchResults(results: { cfi: string; excerpt: string }[], query: string): void {
      searchResultCountEl.textContent = results.length > 0 ? ` (${results.length})` : "";
      searchResultsListEl.innerHTML = "";
      if (results.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        const heading = document.createElement("h3");
        heading.textContent = "No matches";
        const message = document.createElement("p");
        message.textContent = `No results for "${query}".`;
        empty.append(heading, message);
        searchResultsListEl.appendChild(empty);
        return;
      }
      const queryLower = query.toLowerCase();
      for (const r of results) {
        const item = document.createElement("div");
        item.className = "search-result-item";
        const excerpt = r.excerpt.trim();
        const matchStart = excerpt.toLowerCase().indexOf(queryLower);
        if (matchStart === -1) {
          item.textContent = excerpt;
        } else {
          item.append(
            document.createTextNode(excerpt.slice(0, matchStart)),
            Object.assign(document.createElement("mark"), { textContent: excerpt.slice(matchStart, matchStart + query.length) }),
            document.createTextNode(excerpt.slice(matchStart + query.length))
          );
        }
        item.addEventListener("click", () => rendition.display(r.cfi));
        searchResultsListEl.appendChild(item);
      }
    }

    let searchGeneration = 0;
    async function runSearch(query: string): Promise<void> {
      const q = query.trim();
      const myGeneration = ++searchGeneration;
      if (!q) {
        searchResultCountEl.textContent = "";
        searchResultsListEl.innerHTML = "";
        return;
      }
      searchResultsListEl.innerHTML = `<div class="empty-state"><div class="spinner"></div></div>`;
      const results = await searchBook(q);
      if (myGeneration !== searchGeneration) return; // superseded by a newer search
      renderSearchResults(results, q);
    }

    let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    searchQueryInput.addEventListener("input", () => {
      if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => runSearch(searchQueryInput.value), 400);
    });
    searchQueryInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
        runSearch(searchQueryInput.value);
      } else if (event.key === "Escape") {
        setOpenSidebar(null);
      }
    });

    function deleteHighlight(highlightId: string): void {
      const h = highlights.find((x) => x.id === highlightId);
      if (!h) return;
      rendition.annotations.remove(h.cfiRange, h.style);
      highlights = highlights.filter((x) => x.id !== highlightId);
      persistHighlights();
      renderHighlightsList();
      hidePanels();
    }

    // Scrolls the matching sidebar entry into view when its highlight is
    // clicked in the reader — only meaningful while the sidebar is open.
    function scrollToHighlightInSidebar(highlightId: string): void {
      if (!highlightsSidebarEl.classList.contains("open")) return;
      const item = highlightsListEl.querySelector<HTMLElement>(`[data-highlight-id="${highlightId}"]`);
      if (!item) return;
      item.scrollIntoView({ block: "center", behavior: "smooth" });
      item.classList.add("flash");
      setTimeout(() => item.classList.remove("flash"), 900);
    }

    // epub.js re-attaches every added annotation automatically whenever a
    // section renders (including on page turns and layout changes), so this
    // only needs to run once per highlight — not on every render.
    function addHighlightAnnotation(h: BookHighlight): void {
      const onClick = (event: MouseEvent) => {
        // epub.js proxies this click from inside the section's iframe by
        // cloning the original DOM event, which carries the iframe's own
        // (not the window's) clientX/clientY — using those directly points
        // the popover at the wrong spot, often off-screen. event.target,
        // though, is the mark's own SVG element, which lives in the parent
        // document (marks-pane draws marks as an overlay outside the
        // iframe), so its rect is already in window coordinates.
        //
        // Anchor to the highlight's *last visible* line rather than whichever
        // line was actually clicked: marks-pane draws one <rect> per line
        // under a shared <g class="epub-highlight/underline">, and in 2-page
        // (spread) layout a highlight can straddle both visible pages —
        // anchoring to an arbitrary clicked line could open the popover
        // relative to either page. The last line is a single consistent
        // anchor no matter where in the highlight you click. "Visible" is
        // the key part: a highlight that continues onto the *next* page-turn
        // still has rects for that overflow (epub.js's column pagination
        // renders it just past the clipped edge, not literally removed from
        // the DOM), so the unfiltered last rect can be off-screen entirely.
        const group = (event.target as Element).closest(".epub-highlight, .epub-underline");
        const allLines = group ? Array.from(group.querySelectorAll("rect")) : [];
        const visibleLines = allLines.filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight;
        });
        const lines = visibleLines.length > 0 ? visibleLines : allLines;
        const anchorEl = lines[lines.length - 1] ?? (event.target as Element);
        const rect = anchorEl.getBoundingClientRect();
        activeHighlightId = h.id;
        noteTextarea.value = h.note;
        positionPanel(notePopoverEl, rect);
        contextMenuEl.classList.remove("visible");
        notePopoverEl.classList.add("visible");
        noteTextarea.focus();
        scrollToHighlightInSidebar(h.id);
      };

      // Highlights/underlines with a note get a solid outline (rendered
      // around each line of a multi-line mark, since the stroke is set on
      // the shared <g> and inherited by every <rect> in it) so you can spot
      // which ones have notes at a glance, without opening each one.
      const hasNote = !!h.note;

      if (h.style === "underline") {
        rendition.annotations.underline(h.cfiRange, {}, onClick, "epub-underline", {
          stroke: h.color,
          "stroke-opacity": "0.9",
          "stroke-width": hasNote ? "3" : "1.5",
        });
      } else {
        rendition.annotations.highlight(h.cfiRange, {}, onClick, "epub-highlight", {
          fill: h.color,
          "fill-opacity": "0.35",
          "mix-blend-mode": "multiply",
          ...(hasNote ? { stroke: h.color, "stroke-width": "1.5", "stroke-opacity": "0.9" } : {}),
        });
      }
    }

    // epub.js has no "update annotation" API — redraw by removing then
    // re-adding, so the note indicator (see above) reflects the change.
    function refreshHighlightAnnotation(h: BookHighlight): void {
      rendition.annotations.remove(h.cfiRange, h.style);
      addHighlightAnnotation(h);
    }

    function createHighlight(style: "highlight" | "underline", color: string): void {
      if (!pendingSelection) return;
      const h: BookHighlight = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        cfiRange: pendingSelection.cfiRange,
        text: pendingSelection.text,
        note: "",
        createdAt: new Date().toISOString(),
        color,
        style,
      };
      highlights.push(h);
      addHighlightAnnotation(h);
      persistHighlights();
      renderHighlightsList();
      pendingSelection = null;
      hidePanels();
    }

    for (const h of highlights) addHighlightAnnotation(h);
    renderHighlightsList();

    // "selected" only tracks the current selection; the highlight/underline
    // context menu is triggered separately, by right-clicking the selection.
    rendition.on("selected", (cfiRange: string, contents: EpubContents) => {
      const text = contents.window.getSelection()?.toString() ?? "";
      pendingSelection = text.trim() ? { cfiRange, text } : null;
    });

    // epub.js doesn't forward "contextmenu" the way it does click/mouseup/etc,
    // so each section's document needs its own listener, attached as sections render.
    rendition.hooks.content.register((contents: EpubContents) => {
      contents.document.addEventListener("contextmenu", (event: MouseEvent) => {
        if (!pendingSelection) return;
        event.preventDefault();
        const iframeEl = (contents.window as Window & { frameElement: HTMLElement | null }).frameElement;
        const iframeRect = iframeEl ? iframeEl.getBoundingClientRect() : { left: 0, top: 0 };
        const x = iframeRect.left + event.clientX;
        const y = iframeRect.top + event.clientY;
        notePopoverEl.classList.remove("visible");
        positionPanel(contextMenuEl, { left: x, right: x, top: y, bottom: y });
        contextMenuEl.classList.add("visible");
      });
    });

    // A fresh mousedown means either a new selection is starting or the user
    // is just clicking to deselect — either way any stale panel should go;
    // the context menu / note popover reappear on their own as appropriate.
    rendition.on("mousedown", () => hidePanels());

    for (const button of colorSwatchButtons) {
      button.addEventListener("click", () => createHighlight("highlight", button.dataset.color!));
    }
    underlineButton.addEventListener("click", () => createHighlight("underline", UNDERLINE_COLOR));

    noteSaveButton.addEventListener("click", () => {
      const h = highlights.find((x) => x.id === activeHighlightId);
      if (h) {
        h.note = noteTextarea.value;
        refreshHighlightAnnotation(h);
        persistHighlights();
        renderHighlightsList();
      }
      hidePanels();
    });

    noteDeleteButton.addEventListener("click", () => {
      if (activeHighlightId) deleteHighlight(activeHighlightId);
    });

    noteCloseButton.addEventListener("click", () => hidePanels());

    const applyTheme = () => {
      rendition.themes.default(READING_THEMES[theme]);
      document.body.classList.toggle("theme-dark", theme === "dark");
      document.body.classList.toggle("theme-light", theme === "light");
      themeToggleButton.innerHTML = theme === "dark" ? ICONS.moon : ICONS.sun;
      themeToggleButton.title = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
    };
    let lastCfi: string | undefined;
    const applyLayout = () => {
      // The two-page class changes #page's max-width; it must be applied
      // *before* rendition.spread() measures the container, otherwise the
      // column math runs against the old (narrower) width and the browser's
      // CSS multi-column layout keeps stuffing extra, wrongly-sized columns
      // into the now-wider box — the page looks cut off / misaligned.
      document.body.classList.toggle("two-page", layout === "double");
      rendition.spread(layout === "double" ? "auto" : "none");
      layoutToggleButton.innerHTML = layout === "double" ? ICONS.layoutDouble : ICONS.layoutSingle;
      layoutToggleButton.title = layout === "double" ? "Switch to single page" : "Switch to two-page spread";
      if (lastCfi) rendition.display(lastCfi);
    };
    applyTheme();
    applyLayout();

    let fontIndex = FONT_STEPS.indexOf(Number(localStorage.getItem(FONT_STORAGE_KEY)) || 100);
    if (fontIndex === -1) fontIndex = FONT_STEPS.indexOf(100);
    const applyFontSize = () => {
      rendition.themes.fontSize(`${FONT_STEPS[fontIndex]}%`);
      const pct = FONT_STEPS[fontIndex];
      fontSmallerButton.title = `Smaller text (currently ${pct}%)`;
      fontLargerButton.title = `Larger text (currently ${pct}%)`;
    };
    applyFontSize();

    const savedPosition = await window.kindle.getReadingPosition(id);
    await rendition.display(savedPosition?.cfi ?? undefined);
    statusEl.textContent = "";

    book.loaded.metadata.then((meta) => {
      titleEl.textContent = meta.title ?? id;
    });

    // Reading progress: percentages need a location index, which epub.js builds
    // in the background. Until it's ready the bar just stays hidden.
    rendition.on("relocated", (location: { start?: { percentage?: number; cfi?: string } }) => {
      hidePanels();
      const pct = location?.start?.percentage;
      if (location?.start?.cfi) {
        lastCfi = location.start.cfi;
        window.kindle.saveReadingPosition(id!, lastCfi, pct);
      }
      if (typeof pct !== "number" || pct <= 0) return;
      progressFillEl.style.width = `${pct * 100}%`;
      progressLabelEl.textContent = `${Math.round(pct * 100)}%`;
    });
    book.locations.generate(1600);

    fontSmallerButton.addEventListener("click", () => {
      fontIndex = Math.max(0, fontIndex - 1);
      applyFontSize();
      localStorage.setItem(FONT_STORAGE_KEY, String(FONT_STEPS[fontIndex]));
    });
    fontLargerButton.addEventListener("click", () => {
      fontIndex = Math.min(FONT_STEPS.length - 1, fontIndex + 1);
      applyFontSize();
      localStorage.setItem(FONT_STORAGE_KEY, String(FONT_STEPS[fontIndex]));
    });
    themeToggleButton.addEventListener("click", () => {
      theme = theme === "dark" ? "light" : "dark";
      applyTheme();
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    });
    layoutToggleButton.addEventListener("click", () => {
      layout = layout === "single" ? "double" : "single";
      applyLayout();
      localStorage.setItem(LAYOUT_STORAGE_KEY, layout);
    });

    prevButton.addEventListener("click", () => rendition.prev());
    nextButton.addEventListener("click", () => rendition.next());

    const handleKey = (key: string) => {
      if (key === "Escape") hidePanels();
      if (key === "ArrowLeft") rendition.prev();
      if (key === "ArrowRight") rendition.next();
    };
    document.addEventListener("keyup", (e) => handleKey(e.key));
    rendition.on("keyup", (e: KeyboardEvent) => handleKey(e.key));
  }

  main();
})();
