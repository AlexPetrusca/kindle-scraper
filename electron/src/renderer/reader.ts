(() => {
  const titleEl = document.getElementById("title")!;
  const statusEl = document.getElementById("status")!;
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
  const sidebarCloseButton = document.getElementById("sidebar-close")!;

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

  function positionPanel(panel: HTMLElement, clientX: number, clientY: number): void {
    panel.style.left = `${clientX}px`;
    panel.style.top = `${clientY}px`;
  }

  function hidePanels(): void {
    contextMenuEl.classList.remove("visible");
    notePopoverEl.classList.remove("visible");
  }

  function setSidebarOpen(open: boolean): void {
    highlightsSidebarEl.classList.toggle("open", open);
    highlightsToggleButton.classList.toggle("active", open);
  }
  highlightsToggleButton.addEventListener("click", () => setSidebarOpen(!highlightsSidebarEl.classList.contains("open")));
  sidebarCloseButton.addEventListener("click", () => setSidebarOpen(false));

  async function main(): Promise<void> {
    const id = new URLSearchParams(window.location.search).get("id");
    if (!id) {
      statusEl.textContent = "No book specified.";
      return;
    }

    statusEl.textContent = "Loading...";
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

    function renderHighlightsList(): void {
      highlightsListEl.innerHTML = "";
      if (highlights.length === 0) {
        highlightsListEl.innerHTML = "<p class='highlights-empty'>No highlights yet. Select some text and choose Highlight.</p>";
        return;
      }
      // Newest first, so the highlight you just made is easy to find.
      for (const h of [...highlights].reverse()) {
        const item = document.createElement("div");
        item.className = "highlight-item";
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
          badge.textContent = "✎";
          badge.title = "Has a note";
          item.appendChild(badge);

          const note = document.createElement("div");
          note.className = "highlight-note";
          note.textContent = h.note;
          item.appendChild(note);
        }

        const deleteBtn = document.createElement("button");
        deleteBtn.className = "highlight-delete";
        deleteBtn.textContent = "×";
        deleteBtn.title = "Delete highlight";
        deleteBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          deleteHighlight(h.id);
        });
        item.appendChild(deleteBtn);

        highlightsListEl.appendChild(item);
      }
    }

    function deleteHighlight(highlightId: string): void {
      const h = highlights.find((x) => x.id === highlightId);
      if (!h) return;
      rendition.annotations.remove(h.cfiRange, h.style);
      highlights = highlights.filter((x) => x.id !== highlightId);
      persistHighlights();
      renderHighlightsList();
      hidePanels();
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
        const rect = (event.target as Element).getBoundingClientRect();
        activeHighlightId = h.id;
        noteTextarea.value = h.note;
        positionPanel(notePopoverEl, rect.left + rect.width / 2, rect.top);
        contextMenuEl.classList.remove("visible");
        notePopoverEl.classList.add("visible");
        noteTextarea.focus();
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
        notePopoverEl.classList.remove("visible");
        positionPanel(contextMenuEl, iframeRect.left + event.clientX, iframeRect.top + event.clientY);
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
      themeToggleButton.textContent = theme === "dark" ? "Dark" : "Light";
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
      layoutToggleButton.textContent = layout === "double" ? "2 Page" : "1 Page";
      if (lastCfi) rendition.display(lastCfi);
    };
    applyTheme();
    applyLayout();

    let fontIndex = FONT_STEPS.indexOf(Number(localStorage.getItem(FONT_STORAGE_KEY)) || 100);
    if (fontIndex === -1) fontIndex = FONT_STEPS.indexOf(100);
    const applyFontSize = () => rendition.themes.fontSize(`${FONT_STEPS[fontIndex]}%`);
    applyFontSize();

    const savedPosition = await window.kindle.getReadingPosition(id);
    await rendition.display(savedPosition ?? undefined);
    statusEl.textContent = "";

    book.loaded.metadata.then((meta) => {
      titleEl.textContent = meta.title ?? id;
    });

    // Reading progress: percentages need a location index, which epub.js builds
    // in the background. Until it's ready the bar just stays hidden.
    rendition.on("relocated", (location: { start?: { percentage?: number; cfi?: string } }) => {
      hidePanels();
      if (location?.start?.cfi) {
        lastCfi = location.start.cfi;
        window.kindle.saveReadingPosition(id!, lastCfi);
      }
      const pct = location?.start?.percentage;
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
      if (key === "ArrowLeft") rendition.prev();
      if (key === "ArrowRight") rendition.next();
    };
    document.addEventListener("keyup", (e) => handleKey(e.key));
    rendition.on("keyup", (e: KeyboardEvent) => handleKey(e.key));
  }

  main();
})();
