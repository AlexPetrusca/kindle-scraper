import { ipcMain } from "electron";
import * as fs from "fs";
import { detectKindleVolume } from "./kindleDetect";
import { pythonRequest, pythonRequestBuffer, pythonRequestStream } from "./pythonServer";
import { parseClippingsFile, ClippingEntry } from "./clippingsParser";
import { matchClippingsToBooks, mergeNotesIntoHighlights, ResolvedHighlight } from "./clippingsMatch";
import { lookupBookMetadata } from "./metadataLookup";
import {
  absolutePath,
  addImportedClippingKeys,
  appendImportReport,
  bookId,
  deleteLibraryBook,
  getBookHighlights,
  getImportedClippingKeys,
  getImportReport,
  getLibraryBook,
  getReadingPosition,
  BookHighlight,
  ImportFailure,
  LibraryBook,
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

// Extending or re-saving a highlight/note on the Kindle device doesn't edit
// the original My Clippings.txt entry — it appends a new one at the same
// Location. Left alone, that shows up as duplicate overlapping highlights
// (the extended version drawn on top of the original), or for notes (which
// get merged onto their nearest highlight) as the draft and the revision
// concatenated together. Keep only the latest revision per (type, Location).
function dedupeByLocation(entries: ClippingEntry[]): ClippingEntry[] {
  const latest = new Map<string, ClippingEntry>();
  for (const e of entries) {
    const key = `${e.type}::${e.locationStart}`;
    const existing = latest.get(key);
    if (!existing || new Date(e.addedOn).getTime() > new Date(existing.addedOn).getTime()) {
      latest.set(key, e);
    }
  }
  return [...latest.values()];
}

// Fire-and-forget: looks up richer metadata for a book and persists it once
// it resolves, without making the caller (import, or the library list)
// wait on a network round trip. `metadataInFlight` guards against kicking
// off a second lookup for a book that's already mid-lookup (e.g. two
// `library:list` calls arriving close together).
const metadataInFlight = new Set<string>();

function enrichBookMetadataInBackground(book: LibraryBook): void {
  if (metadataInFlight.has(book.id)) return;
  metadataInFlight.add(book.id);
  lookupBookMetadata(book.title, book.authors)
    .then((meta) => {
      upsertLibraryBook({
        ...book,
        metadataCheckedAt: new Date().toISOString(),
        ...(meta ? { cleanTitle: meta.title, cleanAuthors: meta.authors, publishedYear: meta.publishedYear } : {}),
      });
    })
    .catch(() => {
      // Best-effort — still record the attempt so a permanent no-match
      // (or a one-off network error) doesn't get retried every launch.
      upsertLibraryBook({ ...book, metadataCheckedAt: new Date().toISOString() });
    })
    .finally(() => metadataInFlight.delete(book.id));
}

// Gradually backfills metadata for books imported before this feature
// existed (or where a previous attempt never completed). Capped per call so
// a large library doesn't fire a burst of requests at once — it catches up
// over a few `library:list` calls (tab switches / app launches) instead.
function backfillLibraryMetadata(books: LibraryBook[]): void {
  const candidates = books.filter((b) => !b.metadataCheckedAt && !metadataInFlight.has(b.id)).slice(0, 3);
  for (const book of candidates) enrichBookMetadataInBackground(book);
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

  ipcMain.handle("library:list", () => {
    const books = listLibraryBooks();
    backfillLibraryMetadata(books);
    return books;
  });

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

    const libraryBook: LibraryBook = {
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
    // Don't make the user wait on a network round trip to see "Imported" —
    // richer metadata (clean title/author, year, description) fills in a
    // moment later and is picked up next time the library list is fetched.
    enrichBookMetadataInBackground(libraryBook);
    return { success: true, book: libraryBook };
  });

  ipcMain.handle("library:delete", (_event, id: string) => {
    deleteLibraryBook(id);
    return { success: true };
  });

  ipcMain.handle("library:import-report", (_event, id: string) => getImportReport(id));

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

  ipcMain.handle("progress:save", (_event, id: string, cfi: string, percentage?: number) => {
    saveReadingPosition(id, cfi, percentage);
    return { success: true };
  });

  ipcMain.handle("clippings:prepare", (_event, force?: boolean) => {
    const volume = detectKindleVolume();
    if (!volume?.clippingsPath) {
      return { books: [], unmatchedTitleCount: 0, unmatchedEntryCount: 0, error: "No My Clippings.txt found" };
    }

    const entries = parseClippingsFile(volume.clippingsPath);
    const { matches, unmatchedTitleCount, unmatchedEntryCount } = matchClippingsToBooks(entries, listLibraryBooks());

    const books = matches
      .map(({ book, entries: rawBookEntries }) => {
        const bookEntries = dedupeByLocation(rawBookEntries);
        const importedKeys = getImportedClippingKeys(book.id);
        // Forcing bypasses the "already attempted" filter so previously
        // -attempted candidates (including ones that failed before the
        // import-report feature existed to record why) get resolved again
        // and show up in the report. commit-book still won't duplicate a
        // highlight that's already saved — see the existingSourceKeys check
        // there — this only re-surfaces genuine failures.
        const isNew = (e: (typeof bookEntries)[number]) =>
          force || !importedKeys.has(clippingSourceKey(book.id, e.locationStart, e.addedOn));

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
      unresolvedHighlights: { sourceKey: string; text: string }[],
      noteCandidates: { sourceKey: string; locationStart: number; text: string }[]
    ) => {
      const { highlights: merged, unplacedNotes } = mergeNotesIntoHighlights(resolvedHighlights, noteCandidates);

      // A force-re-import (see clippings:prepare) resolves candidates that
      // were already successfully imported before, so they show up here in
      // `merged` again — guard against re-adding them as duplicates. Notes
      // still merge normally above since that only depends on `resolved`,
      // not on this filter.
      const existingSourceKeys = new Set(getBookHighlights(id).map((h) => h.sourceKey).filter(Boolean));
      const newHighlights: BookHighlight[] = merged
        .filter((m) => !existingSourceKeys.has(m.sourceKey))
        .map((m) => ({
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
        ...unresolvedHighlights.map((h) => h.sourceKey),
        ...noteCandidates.map((n) => n.sourceKey),
      ];
      addImportedClippingKeys(id, allAttempted);

      const failures: ImportFailure[] = [
        ...unresolvedHighlights.map((h) => ({
          sourceKey: h.sourceKey,
          kind: "highlight" as const,
          text: h.text,
          reason: "Couldn't find this text in the converted book",
        })),
        ...unplacedNotes.map((n) => ({
          sourceKey: n.sourceKey,
          kind: "note" as const,
          text: n.text,
          reason: "No nearby highlight to attach this note to",
        })),
      ];
      appendImportReport(id, newHighlights.length, failures);

      return { added: newHighlights.length, unplacedNotes: unplacedNotes.length };
    }
  );
}
