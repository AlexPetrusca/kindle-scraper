import { ipcMain } from "electron";
import * as fs from "fs";
import { detectKindleVolume } from "./kindleDetect";
import { pythonRequest, pythonRequestBuffer, pythonRequestStream } from "./pythonServer";
import { parseClippingsFile } from "./clippingsParser";
import { matchClippingsToBooks, mergeNotesIntoHighlights, ResolvedHighlight } from "./clippingsMatch";
import {
  absolutePath,
  addImportedClippingKeys,
  bookId,
  getBookHighlights,
  getImportedClippingKeys,
  getLibraryBook,
  getReadingPosition,
  BookHighlight,
  listLibraryBooks,
  reserveImportPaths,
  saveBookHighlights,
  saveReadingPosition,
  upsertLibraryBook,
} from "./library";

interface ScannedBook {
  asin: string | null;
  title: string | null;
  authors: string[];
  path: string;
  has_drm: boolean;
}

// Keyed by webContents.id — if a new scan starts (double-clicked Rescan, a
// USB reconnect firing mid-scan, etc.) while a previous one is still
// streaming, the old one is aborted so its results can never mix with the
// new scan's and get double-rendered in the same window.
const activeScans = new Map<number, AbortController>();

// Lives in the main process, so it survives the renderer reloading (e.g.
// navigating back to index.html from the reader) — that reload re-runs the
// whole script and would otherwise trigger a full Kindle re-scan every time.
// Cleared on an explicit Rescan or a volume change (see invalidateScanCache).
let scanCache: { root: string; books: ScannedBook[] } | null = null;

export function invalidateScanCache(): void {
  scanCache = null;
}

// Location + timestamp is effectively unique per user action (Kindle's
// "Added on" strings carry second-level precision), so no hashing needed.
function clippingSourceKey(bookIdValue: string, locationStart: number, addedOn: string): string {
  return `${bookIdValue}::${locationStart}::${addedOn}`;
}

export function registerIpcHandlers(): void {
  ipcMain.handle("kindle:detect", () => {
    try {
      return { volume: detectKindleVolume() };
    } catch (e) {
      return { volume: null, error: (e as Error).message };
    }
  });

  ipcMain.on("kindle:scan-start", async (event, root: string, force?: boolean) => {
    if (!force && scanCache && scanCache.root === root) {
      for (const book of scanCache.books) event.sender.send("kindle:scan-book", book);
      event.sender.send("kindle:scan-done");
      return;
    }

    activeScans.get(event.sender.id)?.abort();
    const controller = new AbortController();
    activeScans.set(event.sender.id, controller);

    const books: ScannedBook[] = [];
    try {
      await pythonRequestStream(
        "/scan",
        { root },
        (msg) => {
          if (msg.type === "book") {
            books.push(msg.book);
            event.sender.send("kindle:scan-book", msg.book);
          } else if (msg.type === "fatal") event.sender.send("kindle:scan-failed", msg.error);
          // per-file "error" entries are skipped in the UI; a broken book
          // just doesn't appear in the list rather than blocking the scan.
        },
        controller.signal
      );
      if (!controller.signal.aborted) {
        scanCache = { root, books };
        event.sender.send("kindle:scan-done");
      }
    } catch (e) {
      if (!controller.signal.aborted) event.sender.send("kindle:scan-failed", (e as Error).message);
    } finally {
      if (activeScans.get(event.sender.id) === controller) activeScans.delete(event.sender.id);
    }
  });

  ipcMain.handle("kindle:cover", async (_event, kfxPath: string) => {
    return pythonRequestBuffer(`/cover?path=${encodeURIComponent(kfxPath)}`);
  });

  ipcMain.handle("library:list", () => listLibraryBooks());

  ipcMain.handle("library:import", async (_event, book: ScannedBook) => {
    const id = bookId(book.asin, book.title ?? "", book.path);
    const paths = reserveImportPaths(id);

    const convertResult = await pythonRequest<{ success: boolean; error?: string }>("/convert", {
      method: "POST",
      body: { input: book.path, output: paths.epubAbsPath },
    });
    if (!convertResult.success) {
      return { success: false, error: convertResult.error ?? "Conversion failed" };
    }

    const coverBytes = await pythonRequestBuffer(`/cover?path=${encodeURIComponent(book.path)}`);
    if (coverBytes) fs.writeFileSync(paths.coverAbsPath, coverBytes);

    const libraryBook = {
      id,
      asin: book.asin,
      title: book.title ?? "(untitled)",
      authors: book.authors,
      coverPath: paths.coverRelPath,
      epubPath: paths.epubRelPath,
      sourcePath: book.path,
      importedAt: new Date().toISOString(),
    };
    upsertLibraryBook(libraryBook);
    return { success: true, book: libraryBook };
  });

  ipcMain.handle("library:cover", (_event, id: string) => {
    const book = getLibraryBook(id);
    if (!book) return null;
    const coverPath = absolutePath(book.coverPath);
    return fs.existsSync(coverPath) ? fs.readFileSync(coverPath) : null;
  });

  ipcMain.handle("library:epub", (_event, id: string) => {
    const book = getLibraryBook(id);
    if (!book) return null;
    const epubPath = absolutePath(book.epubPath);
    return fs.existsSync(epubPath) ? fs.readFileSync(epubPath) : null;
  });

  ipcMain.handle("highlights:list", (_event, id: string) => getBookHighlights(id));

  ipcMain.handle("highlights:save", (_event, id: string, highlights: BookHighlight[]) => {
    saveBookHighlights(id, highlights);
    return { success: true };
  });

  ipcMain.handle("progress:get", (_event, id: string) => getReadingPosition(id));

  ipcMain.handle("progress:save", (_event, id: string, cfi: string) => {
    saveReadingPosition(id, cfi);
    return { success: true };
  });

  ipcMain.handle("clippings:prepare", () => {
    const volume = detectKindleVolume();
    if (!volume?.clippingsPath) {
      return { books: [], unmatchedTitleCount: 0, unmatchedEntryCount: 0, error: "No My Clippings.txt found" };
    }

    const entries = parseClippingsFile(volume.clippingsPath);
    const { matches, unmatchedTitleCount, unmatchedEntryCount } = matchClippingsToBooks(entries, listLibraryBooks());

    const books = matches
      .map(({ book, entries: bookEntries }) => {
        const importedKeys = getImportedClippingKeys(book.id);
        const isNew = (e: (typeof bookEntries)[number]) =>
          !importedKeys.has(clippingSourceKey(book.id, e.locationStart, e.addedOn));

        const highlightCandidates = bookEntries
          .filter((e) => e.type === "highlight" && e.text && isNew(e))
          .map((e) => ({
            sourceKey: clippingSourceKey(book.id, e.locationStart, e.addedOn),
            searchText: e.text,
            locationStart: e.locationStart,
          }));
        const noteCandidates = bookEntries
          .filter((e) => e.type === "note" && e.text && isNew(e))
          .map((e) => ({
            sourceKey: clippingSourceKey(book.id, e.locationStart, e.addedOn),
            locationStart: e.locationStart,
            text: e.text,
          }));

        return { bookId: book.id, title: book.title, highlightCandidates, noteCandidates };
      })
      .filter((b) => b.highlightCandidates.length > 0 || b.noteCandidates.length > 0);

    return { books, unmatchedTitleCount, unmatchedEntryCount };
  });

  ipcMain.handle(
    "clippings:commit-book",
    (
      _event,
      id: string,
      resolvedHighlights: ResolvedHighlight[],
      unresolvedSourceKeys: string[],
      noteCandidates: { sourceKey: string; locationStart: number; text: string }[]
    ) => {
      const { highlights: merged, unplacedNoteCount } = mergeNotesIntoHighlights(resolvedHighlights, noteCandidates);

      const newHighlights: BookHighlight[] = merged.map((m) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        cfiRange: m.cfiRange,
        text: m.text,
        note: m.note,
        createdAt: new Date().toISOString(),
        color: "#ffd60a",
        style: "highlight",
        sourceKey: m.sourceKey,
      }));

      saveBookHighlights(id, [...getBookHighlights(id), ...newHighlights]);

      // Every attempted candidate (resolved or not) is marked imported, not
      // just successful ones — otherwise an unplaceable highlight would be
      // silently retried (and recounted as "couldn't place") on every future
      // import instead of being reported once.
      const allAttempted = [
        ...resolvedHighlights.map((h) => h.sourceKey),
        ...unresolvedSourceKeys,
        ...noteCandidates.map((n) => n.sourceKey),
      ];
      addImportedClippingKeys(id, allAttempted);

      return { added: newHighlights.length, unplacedNotes: unplacedNoteCount };
    }
  );
}
