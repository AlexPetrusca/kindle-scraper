// Best-effort book-metadata enrichment against Open Library's public search
// API — fully keyless/anonymous, no daily quota wall (unlike Google Books'
// keyless endpoint, which was tried first and turned out to return a hard
// "0 daily quota" 429 for unauthenticated requests — see git history).
// Used to recover a clean title/author and publish year for books whose
// on-device filename is a mangled mess — very common for anything sourced
// outside the Kindle store, e.g.
// "_Surely you're joking, Mr_ Feynman!_ ... -- 9780393019216 -- Anna's Archive".
//
// Always best-effort: a network failure, timeout, or low-confidence match
// just means the caller keeps whatever metadata it already had. This must
// never block or fail an import.

export interface BookMetadata {
  title: string;
  authors: string[];
  publishedYear?: string;
}

// Strips common scene/library-archive filename cruft so both the search
// query sent to Open Library and any local-only fallback display read as an
// actual title instead of a raw filename. Handles the dominant patterns seen
// in the wild: "Title -- Author -- Year -- Publisher -- ISBN -- uploader",
// "Title - Author (Year) - libgen.li", and a leading "Author - Title" prefix
// (stripped only when it matches a *known* author, to avoid mangling titles
// that legitimately start with a name).
export function cleanRawTitle(raw: string, authors: string[] = []): string {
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

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function tokenize(s: string): Set<string> {
  return new Set(normalize(s).split(" ").filter((w) => w.length > 2));
}

// Coarse token-overlap similarity: enough to reject the wildly-wrong matches
// that are a common search-API failure mode for noisy/ambiguous queries,
// without pulling in a real string-distance dependency for it. A query that
// degenerates to a single meaningful token (e.g. the "shorter" fallback
// below stripping all the way down to just a name) is never trusted on its
// own — one shared word is not a title match, no matter the ratio.
function titleSimilarity(a: string, b: string): number {
  const tokensA = tokenize(a);
  const tokensB = tokenize(b);
  if (tokensA.size < 2 || tokensB.size === 0) return 0;
  let overlap = 0;
  for (const t of tokensA) if (tokensB.has(t)) overlap++;
  return overlap / Math.min(tokensA.size, tokensB.size);
}

// Open Library's author_name spellings don't always match what's in the
// scanned file's metadata (accents, middle initials/names — "Brian
// Kernighan" vs "Brian W. Kernighan"). Token overlap (first/last name
// present, middle initials free to differ) catches those without needing a
// fuzzy-name library, while still requiring more than a single shared word
// so it can't be satisfied by common-name coincidence alone.
function authorsMatch(knownAuthors: string[], resultAuthors: string[] | undefined): boolean {
  if (!resultAuthors?.length) return false;
  for (const known of knownAuthors) {
    const knownTokens = normalize(known).split(" ").filter(Boolean);
    if (knownTokens.length === 0) continue;
    for (const ra of resultAuthors) {
      const raTokens = new Set(normalize(ra).split(" ").filter(Boolean));
      const overlap = knownTokens.filter((t) => raTokens.has(t)).length;
      if (overlap >= Math.min(2, knownTokens.length)) return true;
    }
  }
  return false;
}

const LOOKUP_TIMEOUT_MS = 6000;

interface OpenLibraryDoc {
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
}

// Open Library's search is a relevance-ranked full-text search (like a
// search engine, not a strict field filter) — it tolerates the noisy,
// glued-together queries built from mangled filenames far better than a
// phrase-exact `title=`/`author=` field search does. That leniency does mean
// a single high title-token-overlap isn't proof enough on its own (OpenLibrary
// has plenty of knockoff/summary-book entries with generic titles) — when we
// have a known author, corroborating it against the result is what actually
// gates a false positive like matching a random unrelated "Cioran" book, or a
// bogus "Courage to Be Disliked" summary credited to a fake author.
async function searchOpenLibrary(query: string, authors: string[]): Promise<BookMetadata | null> {
  const params = new URLSearchParams({ q: query, limit: "5", fields: "title,author_name,first_publish_year" });
  const url = `https://openlibrary.org/search.json?${params.toString()}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
  try {
    // Open Library asks API consumers to identify themselves with a
    // descriptive User-Agent rather than requiring a key.
    const res = await fetch(url, { signal: controller.signal, headers: { "User-Agent": "kindle-scraper-app (personal desktop app)" } });
    if (!res.ok) return null;
    const data = (await res.json()) as { docs?: OpenLibraryDoc[] };

    // Open Library's relevance ranking isn't title-accuracy ranking — a
    // generic/abbreviated catalog entry ("Short stories") can rank above the
    // exact match ("Selected Stories of Philip K. Dick") for the same
    // query. Score every candidate that clears the confidence bar and keep
    // the best-titled one instead of just the first one good enough to pass.
    let best: { doc: OpenLibraryDoc; titleSim: number } | null = null;
    for (const doc of data.docs ?? []) {
      if (!doc.title) continue;
      const titleSim = titleSimilarity(query, doc.title);
      const hasAuthorMatch = authorsMatch(authors, doc.author_name);
      // Known author required to corroborate a merely-decent title match;
      // without one to check against, demand a much stronger title match.
      const confident = authors.length > 0 ? hasAuthorMatch && titleSim >= 0.4 : titleSim >= 0.7;
      if (!confident) continue;
      if (!best || titleSim > best.titleSim) best = { doc, titleSim };
    }
    if (!best) return null;
    return {
      title: best.doc.title!,
      authors: best.doc.author_name?.length ? [...new Set(best.doc.author_name)] : authors,
      publishedYear: best.doc.first_publish_year ? String(best.doc.first_publish_year) : undefined,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupBookMetadata(rawTitle: string, authors: string[]): Promise<BookMetadata | null> {
  const cleanedQuery = cleanRawTitle(rawTitle, authors);
  if (!cleanedQuery) return null;

  // A raw filename's cruft can sit on either side of the real title —
  // "Brave New World-Harper Perennial Modern Classics" (glued onto the end)
  // vs "Dick, Philip Kindred - The Three Stigmata of Palmer Eldritch" (an
  // inverted-name author prefix the cleanRawTitle author-strip didn't catch
  // because the on-device spelling didn't match). Try the full cleaned
  // string first, then the segment before the first hyphen, then the
  // segment after the last one — each still has to clear
  // searchOpenLibrary's title/author confidence gate, so trying more
  // candidates only ever costs a network round trip, never accuracy.
  const candidates = [cleanedQuery];
  const beforeFirst = cleanedQuery.split("-")[0].trim();
  if (beforeFirst && beforeFirst.length > 3 && !candidates.includes(beforeFirst)) candidates.push(beforeFirst);
  const afterLast = cleanedQuery.slice(cleanedQuery.lastIndexOf("-") + 1).trim();
  if (afterLast && afterLast.length > 3 && !candidates.includes(afterLast)) candidates.push(afterLast);

  for (const candidate of candidates) {
    const result = await searchOpenLibrary(candidate, authors);
    if (result) return result;
  }
  return null;
}
