interface KindleVolume {
  volumePath: string;
  documentsPath: string;
  hasClippingsFile: boolean;
  clippingsPath: string | null;
  confidence: "strong" | "weak";
}

interface ScannedBook {
  asin: string | null;
  title: string | null;
  authors: string[];
  publisher: string | null;
  language: string | null;
  path: string;
  has_drm: boolean;
}

interface LibraryBook {
  id: string;
  asin: string | null;
  title: string;
  authors: string[];
  coverPath: string;
  epubPath: string;
  sourcePath: string;
  importedAt: string;
  // Populated asynchronously once a confident external metadata match is
  // found — prefer these over the raw fields above when present.
  cleanTitle?: string;
  cleanAuthors?: string[];
  publishedYear?: string;
  metadataCheckedAt?: string;
}

interface ReadingProgress {
  cfi: string;
  percentage?: number;
}

interface ImportResult {
  success: boolean;
  book?: LibraryBook;
  error?: string;
}

interface BookHighlight {
  id: string;
  cfiRange: string;
  text: string;
  note: string;
  createdAt: string;
  color: string;
  style: "highlight" | "underline";
  sourceKey?: string;
}

interface ClippingHighlightCandidate {
  sourceKey: string;
  searchText: string;
  locationStart: number;
}

interface ClippingNoteCandidate {
  sourceKey: string;
  locationStart: number;
  text: string;
}

interface ClippingBookCandidates {
  bookId: string;
  title: string;
  highlightCandidates: ClippingHighlightCandidate[];
  noteCandidates: ClippingNoteCandidate[];
}

interface ClippingsPrepareResult {
  books: ClippingBookCandidates[];
  unmatchedTitleCount: number;
  unmatchedEntryCount: number;
  error?: string;
}

interface ResolvedClippingHighlight {
  sourceKey: string;
  cfiRange: string;
  text: string;
  locationStart: number;
}

interface UnresolvedClippingHighlight {
  sourceKey: string;
  text: string;
}

interface ImportFailure {
  sourceKey: string;
  kind: "highlight" | "note";
  text: string;
  reason: string;
}

interface ImportReport {
  addedHighlights: number;
  failures: ImportFailure[];
  lastImportedAt: string;
}

interface KindleApi {
  detectVolume: () => Promise<{ volume: KindleVolume | null; error?: string }>;
  scanBooksStreaming: (
    root: string,
    callbacks: { onBook: (book: ScannedBook) => void; onDone: () => void; onError: (message: string) => void },
    force?: boolean
  ) => void;
  getCover: (kfxPath: string) => Promise<Uint8Array | null>;
  onVolumesChanged: (callback: () => void) => void;
  importBook: (book: ScannedBook) => Promise<ImportResult>;
  listLibrary: () => Promise<LibraryBook[]>;
  deleteBook: (id: string) => Promise<{ success: boolean }>;
  getImportReport: (id: string) => Promise<ImportReport | null>;
  getLibraryCover: (id: string) => Promise<Uint8Array | null>;
  getLibraryEpub: (id: string) => Promise<Uint8Array | null>;
  getHighlights: (id: string) => Promise<BookHighlight[]>;
  saveHighlights: (id: string, highlights: BookHighlight[]) => Promise<{ success: boolean }>;
  getReadingPosition: (id: string) => Promise<ReadingProgress | null>;
  saveReadingPosition: (id: string, cfi: string, percentage?: number) => Promise<{ success: boolean }>;
  prepareClippingsImport: (force?: boolean) => Promise<ClippingsPrepareResult>;
  commitClippingsForBook: (
    id: string,
    resolvedHighlights: ResolvedClippingHighlight[],
    unresolvedHighlights: UnresolvedClippingHighlight[],
    noteCandidates: ClippingNoteCandidate[]
  ) => Promise<{ added: number; unplacedNotes: number }>;
}

interface Window {
  kindle: KindleApi;
}

// Minimal ambient typing for the epub.js UMD global (loaded via <script> in reader.html).
interface EpubThemes {
  default: (rules: Record<string, Record<string, string>>) => void;
  fontSize: (size: string) => void;
  font: (family: string) => void;
}

interface EpubContents {
  window: Window;
  document: Document;
}

interface EpubAnnotations {
  highlight: (
    cfiRange: string,
    data?: Record<string, unknown>,
    cb?: (event: MouseEvent) => void,
    className?: string,
    styles?: Record<string, string>
  ) => void;
  underline: (
    cfiRange: string,
    data?: Record<string, unknown>,
    cb?: (event: MouseEvent) => void,
    className?: string,
    styles?: Record<string, string>
  ) => void;
  remove: (cfiRange: string, type: string) => void;
}

interface EpubRendition {
  display: (target?: string) => Promise<void>;
  prev: () => void;
  next: () => void;
  on: (event: string, cb: (...args: any[]) => void) => void;
  themes: EpubThemes;
  spread: (spread: "none" | "auto") => void;
  annotations: EpubAnnotations;
  hooks: { content: { register: (fn: (contents: EpubContents) => void) => void } };
  // No-arg call re-measures the (percentage-sized) viewer container and
  // re-flows the current page into it — needed after anything resizes
  // #viewer-wrap without the window itself resizing, e.g. toggling the
  // highlights sidebar.
  resize: () => void;
}

// Used by clippingsResolve.ts to walk section content directly, without a
// live Rendition — see Section.load()/cfiFromRange()/unload() in epub.js.
interface EpubSection {
  document: Document | undefined;
  load: (request: (url: string) => Promise<unknown>) => Promise<unknown>;
  cfiFromRange: (range: Range) => string;
  unload: () => void;
}

declare function ePub(data: ArrayBuffer): {
  renderTo: (el: string | HTMLElement, opts: Record<string, unknown>) => EpubRendition;
  loaded: { metadata: Promise<{ title?: string; creator?: string }> };
  locations: { generate: (chars?: number) => Promise<unknown> };
  ready: Promise<unknown>;
  spine: { each: (cb: (section: EpubSection) => void) => void };
  load: (path: string) => Promise<unknown>;
};

declare namespace ePub {
  // -1/0/1 by reading-order position — used to sort highlights by where they
  // appear in the book rather than by creation order.
  const CFI: new () => { compare: (cfiOne: string, cfiTwo: string) => number };
}
