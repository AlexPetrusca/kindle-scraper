// Resolves Clippings.txt highlight text to real EPUB CFI ranges, entirely
// off-screen: no Rendition/renderTo() is ever created, so nothing becomes
// visible. epub.js's Section.load()/cfiFromRange() do the real work — this
// file's own job is just the fuzzy text search epub.js doesn't provide
// (Section.search() only does a naive lowercase indexOf with no quote/
// whitespace normalization, over just 5 text nodes at a time).
interface ClippingCandidate {
  sourceKey: string;
  searchText: string;
}

function normalizeForSearch(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

// Builds a normalized version of a section's full text plus a parallel
// index mapping every offset in that normalized string back to the real
// (node, offsetInNode) it came from — necessary because normalization
// (collapsing whitespace, folding quotes) changes string length, so a
// match found in the normalized string can't be mapped back to a DOM
// Range by raw offset without this.
//
// Normalization happens char-by-char (not via normalizeForSearch, whose
// .trim() would reduce any lone whitespace char to "" and silently delete
// every space between words) but must still mirror it: fold to NFKC/quotes
// and collapse whitespace runs (including ones that span across text-node
// boundaries, e.g. around an inline <i> tag) to a single space.
//
// Shared with reader.ts's in-book search (see searchBook there), which
// needs the same cross-node matching — epub.js's own Section.find() only
// searches within one text node at a time, so it misses any match split by
// an inline tag (e.g. "quick <em>fox</em>" searching "quick fox").
function buildSearchIndex(root: Document): { text: string; index: { node: Text; offset: number }[] } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = "";
  const index: { node: Text; offset: number }[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const textNode = node as Text;
    const raw = textNode.data;
    for (let i = 0; i < raw.length; i++) {
      let ch = raw[i].normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
      if (/\s/.test(ch)) ch = " ";
      if (ch === " " && (text.length === 0 || text.endsWith(" "))) continue;
      text += ch;
      // NFKC can expand one source character into several (e.g. "…" -> "...",
      // ligatures like "ﬁ" -> "fi") — push one index entry per character
      // *appended*, not per source character, or text/index drift out of
      // sync for everything after the first such expansion in a section,
      // silently shifting every later match's Range by the accumulated
      // difference.
      for (let k = 0; k < ch.length; k++) index.push({ node: textNode, offset: i });
    }
  }
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    index.pop();
  }
  return { text, index };
}

// Finds every occurrence of `query` in a section, cross-node, returning a
// CFI range plus a short excerpt for each — used by reader.ts's search UI.
function findAllInSection(section: EpubSection, query: string): { cfi: string; excerpt: string }[] {
  if (!section.document) return [];
  const normalizedQuery = normalizeForSearch(query);
  if (!normalizedQuery) return [];
  const { text, index } = buildSearchIndex(section.document);
  const textLower = text.toLowerCase();
  const queryLower = normalizedQuery.toLowerCase();
  const results: { cfi: string; excerpt: string }[] = [];
  let from = 0;
  while (true) {
    const matchStart = textLower.indexOf(queryLower, from);
    if (matchStart === -1) break;
    const matchEnd = matchStart + normalizedQuery.length - 1;
    from = matchStart + 1;
    if (matchEnd >= index.length) continue;

    const start = index[matchStart];
    const end = index[matchEnd];
    const range = section.document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset + 1);

    const excerptStart = Math.max(0, matchStart - 40);
    const excerptEnd = Math.min(text.length, matchEnd + 40);
    const excerpt = (excerptStart > 0 ? "…" : "") + text.slice(excerptStart, excerptEnd) + (excerptEnd < text.length ? "…" : "");

    results.push({ cfi: section.cfiFromRange(range), excerpt });
  }
  return results;
}

const resolveClippingCfis = (() => {
  return async function resolveClippingCfis(
    epubBytes: Uint8Array,
    candidates: ClippingCandidate[]
  ): Promise<Map<string, string>> {
    const resolved = new Map<string, string>();
    const remaining = new Map(candidates.map((c) => [c.sourceKey, normalizeForSearch(c.searchText)]));
    if (remaining.size === 0) return resolved;

    const book = ePub(toArrayBuffer(epubBytes));
    await book.ready;

    const sections: EpubSection[] = [];
    book.spine.each((section: EpubSection) => sections.push(section));

    for (const section of sections) {
      if (remaining.size === 0) break;
      await section.load(book.load.bind(book));
      if (!section.document) {
        section.unload();
        continue;
      }

      const { text: sectionText, index } = buildSearchIndex(section.document);

      for (const [sourceKey, searchText] of [...remaining]) {
        if (!searchText) continue;
        const matchStart = sectionText.indexOf(searchText);
        if (matchStart === -1) continue;
        const matchEnd = matchStart + searchText.length - 1;
        if (matchEnd >= index.length) continue;

        const start = index[matchStart];
        const end = index[matchEnd];
        const range = section.document.createRange();
        range.setStart(start.node, start.offset);
        range.setEnd(end.node, end.offset + 1);

        resolved.set(sourceKey, section.cfiFromRange(range));
        remaining.delete(sourceKey);
      }

      section.unload();
    }

    return resolved;
  };
})();
