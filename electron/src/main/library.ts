import { app } from "electron";
import * as fs from "fs";
import * as path from "path";

export interface LibraryBook {
  id: string;
  asin: string | null;
  title: string;
  authors: string[];
  coverPath: string; // relative to the library dir
  epubPath: string; // relative to the library dir
  sourcePath: string;
  importedAt: string;
  // Populated asynchronously (see metadataLookup.ts) once a confident match
  // is found against an external metadata source — the raw title/authors
  // above are often a mangled filename, especially for non-Kindle-store
  // books. Renderer should prefer these when present and fall back to the
  // raw fields otherwise.
  cleanTitle?: string;
  cleanAuthors?: string[];
  publishedYear?: string;
  // ISO timestamp of the last lookup attempt (successful or not) — gates
  // re-attempts so a permanent no-match isn't retried on every app launch.
  metadataCheckedAt?: string;
}

export interface BookHighlight {
  id: string;
  cfiRange: string;
  text: string;
  note: string;
  createdAt: string;
  color: string;
  style: "highlight" | "underline";
  sourceKey?: string; // present only for highlights created by Clippings.txt import
}

interface LibraryIndex {
  version: 1;
  books: LibraryBook[];
}

function libraryDir(): string {
  return path.join(app.getPath("userData"), "library");
}
function indexPath(): string {
  return path.join(libraryDir(), "index.json");
}
function annotationsDir(): string {
  return path.join(libraryDir(), "annotations");
}
function annotationsPath(id: string): string {
  return path.join(annotationsDir(), `${id}.json`);
}
function progressDir(): string {
  return path.join(libraryDir(), "progress");
}
function progressPath(id: string): string {
  return path.join(progressDir(), `${id}.json`);
}
// Append-only record of every Clippings.txt sourceKey ever imported for a book,
// independent of the live highlights list — this is the actual dedup gate,
// since a highlight the user manually deleted must stay deleted on re-import
// even though it's no longer present in annotations/<id>.json.
function importedClippingsPath(id: string): string {
  return path.join(annotationsDir(), `${id}.imported.json`);
}
// Cumulative record of every clippings-import failure for a book (a Kindle
// highlight whose text couldn't be found in the converted EPUB, or a note
// with no nearby highlight to attach to), surfaced in the library UI's
// per-book import-report popup. Cumulative rather than last-run-only because
// a failed item is also added to importedClippingsPath above (so it's never
// retried) — if we only kept the latest run's failures, a failure from an
// earlier run would silently disappear once a later run adds zero new ones.
function importReportPath(id: string): string {
  return path.join(annotationsDir(), `${id}.import-report.json`);
}

function ensureDirs(): void {
  fs.mkdirSync(path.join(libraryDir(), "epub"), { recursive: true });
  fs.mkdirSync(path.join(libraryDir(), "covers"), { recursive: true });
  fs.mkdirSync(annotationsDir(), { recursive: true });
  fs.mkdirSync(progressDir(), { recursive: true });
}

export function getBookHighlights(id: string): BookHighlight[] {
  ensureDirs();
  if (!fs.existsSync(annotationsPath(id))) return [];
  try {
    return JSON.parse(fs.readFileSync(annotationsPath(id), "utf-8"));
  } catch {
    return [];
  }
}

export function saveBookHighlights(id: string, highlights: BookHighlight[]): void {
  ensureDirs();
  fs.writeFileSync(annotationsPath(id), JSON.stringify(highlights, null, 2));
}

export function getImportedClippingKeys(id: string): Set<string> {
  ensureDirs();
  if (!fs.existsSync(importedClippingsPath(id))) return new Set();
  try {
    return new Set(JSON.parse(fs.readFileSync(importedClippingsPath(id), "utf-8")));
  } catch {
    return new Set();
  }
}

export function addImportedClippingKeys(id: string, keys: string[]): void {
  ensureDirs();
  const existing = getImportedClippingKeys(id);
  for (const key of keys) existing.add(key);
  fs.writeFileSync(importedClippingsPath(id), JSON.stringify([...existing], null, 2));
}

export interface ImportFailure {
  sourceKey: string;
  kind: "highlight" | "note";
  text: string;
  reason: string;
}

export interface ImportReport {
  addedHighlights: number;
  failures: ImportFailure[];
  lastImportedAt: string;
}

export function getImportReport(id: string): ImportReport | null {
  ensureDirs();
  if (!fs.existsSync(importReportPath(id))) return null;
  try {
    return JSON.parse(fs.readFileSync(importReportPath(id), "utf-8"));
  } catch {
    return null;
  }
}

export function appendImportReport(id: string, addedCount: number, newFailures: ImportFailure[]): void {
  ensureDirs();
  const existing = getImportReport(id) ?? { addedHighlights: 0, failures: [], lastImportedAt: "" };
  existing.addedHighlights += addedCount;
  existing.failures = [...existing.failures, ...newFailures];
  existing.lastImportedAt = new Date().toISOString();
  fs.writeFileSync(importReportPath(id), JSON.stringify(existing, null, 2));
}

export interface ReadingProgress {
  cfi: string;
  percentage?: number;
}

export function getReadingPosition(id: string): ReadingProgress | null {
  ensureDirs();
  if (!fs.existsSync(progressPath(id))) return null;
  try {
    const data = JSON.parse(fs.readFileSync(progressPath(id), "utf-8"));
    return data.cfi ? { cfi: data.cfi, percentage: data.percentage } : null;
  } catch {
    return null;
  }
}

export function saveReadingPosition(id: string, cfi: string, percentage?: number): void {
  ensureDirs();
  fs.writeFileSync(
    progressPath(id),
    JSON.stringify({ cfi, percentage, updatedAt: new Date().toISOString() }, null, 2)
  );
}

function readIndex(): LibraryIndex {
  ensureDirs();
  if (!fs.existsSync(indexPath())) return { version: 1, books: [] };
  try {
    return JSON.parse(fs.readFileSync(indexPath(), "utf-8"));
  } catch {
    return { version: 1, books: [] };
  }
}

function writeIndex(index: LibraryIndex): void {
  ensureDirs();
  fs.writeFileSync(indexPath(), JSON.stringify(index, null, 2));
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function bookId(asin: string | null, title: string, sourcePath: string): string {
  return asin || slugify(`${title || "untitled"}-${path.basename(sourcePath)}`);
}

export function listLibraryBooks(): LibraryBook[] {
  return readIndex().books;
}

export function getLibraryBook(id: string): LibraryBook | undefined {
  return readIndex().books.find((b) => b.id === id);
}

export function absolutePath(relPath: string): string {
  return path.join(libraryDir(), relPath);
}

export function upsertLibraryBook(book: LibraryBook): void {
  const index = readIndex();
  const existing = index.books.findIndex((b) => b.id === book.id);
  if (existing >= 0) index.books[existing] = book;
  else index.books.push(book);
  writeIndex(index);
}

export function deleteLibraryBook(id: string): void {
  const index = readIndex();
  const book = index.books.find((b) => b.id === id);
  if (!book) return;
  index.books = index.books.filter((b) => b.id !== id);
  writeIndex(index);

  for (const p of [
    absolutePath(book.epubPath),
    absolutePath(book.coverPath),
    annotationsPath(id),
    importedClippingsPath(id),
    importReportPath(id),
    progressPath(id),
  ]) {
    fs.rmSync(p, { force: true });
  }
}

export function reserveImportPaths(id: string) {
  ensureDirs();
  const epubRelPath = path.join("epub", `${id}.epub`);
  const coverRelPath = path.join("covers", `${id}.jpg`);
  return {
    epubAbsPath: absolutePath(epubRelPath),
    epubRelPath,
    coverAbsPath: absolutePath(coverRelPath),
    coverRelPath,
  };
}
