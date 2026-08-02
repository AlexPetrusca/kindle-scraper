import { app, BrowserWindow, webContents } from "electron";
import * as path from "path";
import { spawn, ChildProcess } from "child_process";
import { startPythonServer, stopPythonServer } from "./pythonServer";
import { registerIpcHandlers, invalidateScanCache } from "./ipc";
import { watchForVolumeChanges } from "./kindleDetect";

let mainWindow: BrowserWindow | null = null;
let stopWatching: (() => void) | null = null;
let tscWatcher: ChildProcess | null = null;

function stopDevProcesses(): void {
  if (stopWatching) stopWatching();
  stopPythonServer();
  tscWatcher?.kill();
}

// Dev-only: spawn `tsc --watch` ourselves so `npm start` is the only command
// needed to keep .ts changes compiled — no second terminal to babysit.
// Deliberately does NOT auto-reload/relaunch the app on file changes: that
// was tried and reverted (see git history) because it could race an
// in-flight Kindle scan and duplicate results. Reload manually (Cmd+R) or
// restart the app to pick up changes.
function startTypescriptWatcher(): void {
  const projectRoot = path.join(__dirname, "..", "..");
  const tscBin = path.join(projectRoot, "node_modules", ".bin", "tsc");
  tscWatcher = spawn(tscBin, ["-p", "tsconfig.json", "--watch", "--preserveWatchOutput"], {
    cwd: projectRoot,
    stdio: "inherit",
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    minWidth: 640,
    minHeight: 440,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "index.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
}

app.whenReady().then(async () => {
  registerIpcHandlers();
  try {
    await startPythonServer();
  } catch (e) {
    console.error("Failed to start Python backend:", e);
  }

  createWindow();
  if (!app.isPackaged) startTypescriptWatcher();

  stopWatching = watchForVolumeChanges(() => {
    invalidateScanCache();
    for (const wc of webContents.getAllWebContents()) {
      wc.send("kindle:volumes-changed");
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  stopDevProcesses();
});
