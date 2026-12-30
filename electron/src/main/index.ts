import { app, BrowserWindow, webContents } from "electron";
import * as path from "path";
import { spawn, ChildProcess } from "child_process";
import { startPythonServer, stopPythonServer } from "./pythonServer";
import { registerIpcHandlers, invalidateScanCache } from "./ipc";
import { watchForVolumeChanges } from "./kindleDetect";

// NOTE: deliberately not calling app.setName() here. It looked like a safe
// cosmetic fix for the dev-mode Dock/menu-bar label ("Electron" instead of
// "Kindle Scraper"), but macOS's default userData path is derived from
// app.name — calling setName() before app.getPath("userData") is resolved
// silently redirects the whole library (index.json, epubs, covers,
// highlights) to a brand-new "~/Library/Application Support/Kindle Scraper"
// folder, orphaning the real one at ".../kindle-scraper-app". Packaged
// builds already get the right name for free from electron-builder.yml's
// productName, so this isn't worth the risk — verified live, it broke the
// app's view of the real library during testing.

let mainWindow: BrowserWindow | null = null;
let stopWatching: (() => void) | null = null;
let devWatcher: ChildProcess | null = null;

function stopDevProcesses(): void {
  if (stopWatching) stopWatching();
  stopPythonServer();
  devWatcher?.kill();
}

// Dev-only: spawn nodemon ourselves so `npm start` is the only command needed
// to keep changes built — no second terminal to babysit. It watches src/ for
// both .ts and .html changes and re-runs the full build (tsc + copy html/
// vendor assets) on either, unlike a bare `tsc --watch` which only recompiles
// .ts and silently leaves .html edits stale.
// Deliberately does NOT auto-reload/relaunch the app on file changes: that
// was tried and reverted (see git history) because it could race an
// in-flight Kindle scan and duplicate results. Reload manually (Cmd+R) or
// restart the app to pick up changes.
function startDevWatcher(): void {
  const projectRoot = path.join(__dirname, "..", "..");
  const nodemonBin = path.join(projectRoot, "node_modules", ".bin", "nodemon");
  devWatcher = spawn(nodemonBin, ["--watch", "src", "--ext", "ts,html", "--exec", "npm run build"], {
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
  if (!app.isPackaged) startDevWatcher();
  // Packaged builds get the icon from electron-builder.yml (assets/icon.icns)
  // for free; in dev the Dock otherwise shows Electron's generic icon.
  if (!app.isPackaged && process.platform === "darwin") {
    app.dock?.setIcon(path.join(__dirname, "..", "..", "assets", "icon.png"));
  }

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
