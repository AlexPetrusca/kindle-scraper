// Runs the Kindle clippings-import pipeline for a single book. Shared
// between main.ts (auto-run right after a book is imported) and reader.ts
// (the sidebar's manual reload button) — declared at top level like
// clippingsResolve.ts/util.ts so both pages' <script> tags can call it
// directly, no bundler/module system involved.
interface ClippingsImportResult {
  added: number;
  unresolved: number;
  unplacedNotes: number;
  error?: string;
}

async function importClippingsForBook(bookId: string, force: boolean): Promise<ClippingsImportResult> {
  const prep = await window.kindle.prepareClippingsImport(force);
  if (prep.error) return { added: 0, unresolved: 0, unplacedNotes: 0, error: prep.error };

  const book = prep.books.find((b) => b.bookId === bookId);
  if (!book) return { added: 0, unresolved: 0, unplacedNotes: 0 };

  const epubBytes = await window.kindle.getLibraryEpub(bookId);
  const resolvedHighlights: ResolvedClippingHighlight[] = [];
  const unresolvedHighlights: UnresolvedClippingHighlight[] = [];

  if (!epubBytes) {
    for (const c of book.highlightCandidates) unresolvedHighlights.push({ sourceKey: c.sourceKey, text: c.searchText });
  } else {
    const cfiBySourceKey = await resolveClippingCfis(epubBytes, book.highlightCandidates);
    for (const c of book.highlightCandidates) {
      const cfiRange = cfiBySourceKey.get(c.sourceKey);
      if (cfiRange) {
        resolvedHighlights.push({ sourceKey: c.sourceKey, cfiRange, text: c.searchText, locationStart: c.locationStart });
      } else {
        unresolvedHighlights.push({ sourceKey: c.sourceKey, text: c.searchText });
      }
    }
  }

  const result = await window.kindle.commitClippingsForBook(bookId, resolvedHighlights, unresolvedHighlights, book.noteCandidates);
  return { added: result.added, unresolved: unresolvedHighlights.length, unplacedNotes: result.unplacedNotes };
}
