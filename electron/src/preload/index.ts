import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("kindle", {
  detectVolume: () => ipcRenderer.invoke("kindle:detect"),
  scanBooksStreaming: (
    root: string,
    callbacks: { onBook: (book: unknown) => void; onDone: () => void; onError: (message: string) => void },
    force?: boolean
  ) => {
    const onBook = (_event: unknown, book: unknown) => callbacks.onBook(book);
    const onDone = () => {
      cleanup();
      callbacks.onDone();
    };
    const onFailed = (_event: unknown, message: string) => {
      cleanup();
      callbacks.onError(message);
    };
    function cleanup() {
      ipcRenderer.removeListener("kindle:scan-book", onBook);
      ipcRenderer.removeListener("kindle:scan-done", onDone);
      ipcRenderer.removeListener("kindle:scan-failed", onFailed);
    }
    ipcRenderer.on("kindle:scan-book", onBook);
    ipcRenderer.on("kindle:scan-done", onDone);
    ipcRenderer.on("kindle:scan-failed", onFailed);
    ipcRenderer.send("kindle:scan-start", root, force);
  },
  getCover: (kfxPath: string) => ipcRenderer.invoke("kindle:cover", kfxPath),
  onVolumesChanged: (callback: () => void) => {
    ipcRenderer.on("kindle:volumes-changed", callback);
  },
  importBook: (book: unknown) => ipcRenderer.invoke("library:import", book),
  listLibrary: () => ipcRenderer.invoke("library:list"),
  deleteBook: (id: string) => ipcRenderer.invoke("library:delete", id),
  getImportReport: (id: string) => ipcRenderer.invoke("library:import-report", id),
  getLibraryCover: (id: string) => ipcRenderer.invoke("library:cover", id),
  getLibraryEpub: (id: string) => ipcRenderer.invoke("library:epub", id),
  getHighlights: (id: string) => ipcRenderer.invoke("highlights:list", id),
  saveHighlights: (id: string, highlights: unknown[]) => ipcRenderer.invoke("highlights:save", id, highlights),
  getReadingPosition: (id: string) => ipcRenderer.invoke("progress:get", id),
  saveReadingPosition: (id: string, cfi: string, percentage?: number) =>
    ipcRenderer.invoke("progress:save", id, cfi, percentage),
  prepareClippingsImport: (force?: boolean) => ipcRenderer.invoke("clippings:prepare", force),
  commitClippingsForBook: (
    id: string,
    resolvedHighlights: unknown[],
    unresolvedHighlights: unknown[],
    noteCandidates: unknown[]
  ) => ipcRenderer.invoke("clippings:commit-book", id, resolvedHighlights, unresolvedHighlights, noteCandidates),
});
