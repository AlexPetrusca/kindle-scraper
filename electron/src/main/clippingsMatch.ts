import { ClippingEntry } from "./clippingsParser";
import { LibraryBook } from "./library";

export interface BookMatch {
  book: LibraryBook;
  entries: ClippingEntry[];
}

export interface MatchResult {
  matches: BookMatch[];
  unmatchedTitleCount: number;
  unmatchedEntryCount: number;
}

const TITLE_AUTHOR_RE = /^(.*)\s\(([^()]+)\)$/;
const MIN_SCORE = 0.6;
const MIN_SCORE_NO_AUTHOR = 0.7;
const MIN_MARGIN = 0.15;
// Notes and their highlight are normally created moments apart, so they land
// at or very near the same Kindle "Location" — a small window is enough and
// avoids accidentally attaching a note to an unrelated highlight much later
// in the book.
const NOTE_PROXIMITY_WINDOW = 10;

function normalize(s: string): string {
  return s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^a-z0-9']+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function tokenSet(s: string): Set<string> {
  return new Set(normalize(s).split(" ").filter(Boolean));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function splitTitleAuthor(rawTitle: string): { title: string; author: string | null } {
  const m = rawTitle.match(TITLE_AUTHOR_RE);
  return m ? { title: m[1].trim(), author: m[2].trim() } : { title: rawTitle.trim(), author: null };
}

function bestBookMatch(rawTitle: string, books: LibraryBook[]): LibraryBook | null {
  const { title, author } = splitTitleAuthor(rawTitle);
  const clippingTokens = tokenSet(author ? `${title} ${author}` : title);

  let best: LibraryBook | null = null;
  let bestScore = 0;
  let runnerUpScore = 0;

  for (const book of books) {
    const bookTokens = tokenSet(`${book.title} ${book.authors.join(" ")}`);
    const score = jaccard(clippingTokens, bookTokens);
    if (score > bestScore) {
      runnerUpScore = bestScore;
      bestScore = score;
      best = book;
    } else if (score > runnerUpScore) {
      runnerUpScore = score;
    }
  }

  const threshold = author ? MIN_SCORE : MIN_SCORE_NO_AUTHOR;
  if (!best || bestScore < threshold || bestScore - runnerUpScore < MIN_MARGIN) return null;
  return best;
}

export function matchClippingsToBooks(entries: ClippingEntry[], books: LibraryBook[]): MatchResult {
  const byTitle = new Map<string, ClippingEntry[]>();
  for (const entry of entries) {
    const group = byTitle.get(entry.rawTitle);
    if (group) group.push(entry);
    else byTitle.set(entry.rawTitle, [entry]);
  }

  const matches: BookMatch[] = [];
  let unmatchedTitleCount = 0;
  let unmatchedEntryCount = 0;

  for (const [rawTitle, groupEntries] of byTitle) {
    const book = bestBookMatch(rawTitle, books);
    if (book) {
      matches.push({ book, entries: groupEntries });
    } else {
      unmatchedTitleCount++;
      unmatchedEntryCount += groupEntries.length;
    }
  }

  return { matches, unmatchedTitleCount, unmatchedEntryCount };
}

export interface ResolvedHighlight {
  sourceKey: string;
  cfiRange: string;
  text: string;
  locationStart: number;
}

export interface MergedHighlight {
  sourceKey: string;
  cfiRange: string;
  text: string;
  note: string;
}

export interface MergeResult {
  highlights: MergedHighlight[];
  unplacedNoteCount: number;
}

// Kindle's clippings file has no explicit link between a note and the
// highlight it's about — the only signal is that they were made at/near the
// same Location in the same book.
export function mergeNotesIntoHighlights(
  resolved: ResolvedHighlight[],
  notes: Pick<ClippingEntry, "locationStart" | "text">[]
): MergeResult {
  const noteText = new Map<string, string>(); // sourceKey -> merged note text
  let unplacedNoteCount = 0;

  for (const note of notes) {
    let best: ResolvedHighlight | null = null;
    let bestDistance = Infinity;
    for (const h of resolved) {
      const distance = Math.abs(h.locationStart - note.locationStart);
      if (distance <= NOTE_PROXIMITY_WINDOW && distance < bestDistance) {
        bestDistance = distance;
        best = h;
      }
    }
    if (!best) {
      unplacedNoteCount++;
      continue;
    }
    const existing = noteText.get(best.sourceKey);
    noteText.set(best.sourceKey, existing ? `${existing}\n${note.text}` : note.text);
  }

  const highlights = resolved.map((h) => ({
    sourceKey: h.sourceKey,
    cfiRange: h.cfiRange,
    text: h.text,
    note: noteText.get(h.sourceKey) ?? "",
  }));

  return { highlights, unplacedNoteCount };
}
