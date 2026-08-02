import * as fs from "fs";
import * as path from "path";

export interface KindleVolume {
  volumePath: string;
  documentsPath: string;
  hasClippingsFile: boolean;
  clippingsPath: string | null;
  confidence: "strong" | "weak";
}

function detectMac(): KindleVolume | null {
  const volumesDir = "/Volumes";
  if (!fs.existsSync(volumesDir)) return null;

  let weakMatch: KindleVolume | null = null;

  for (const entry of fs.readdirSync(volumesDir)) {
    const volumePath = path.join(volumesDir, entry);
    const documentsPath = path.join(volumePath, "documents");
    if (!fs.existsSync(documentsPath) || !fs.statSync(documentsPath).isDirectory()) continue;

    const hasSystemDir = fs.existsSync(path.join(volumePath, "system"));
    const clippingsPath = path.join(documentsPath, "My Clippings.txt");
    const hasClippingsFile = fs.existsSync(clippingsPath);

    const volume: KindleVolume = {
      volumePath,
      documentsPath,
      hasClippingsFile,
      clippingsPath: hasClippingsFile ? clippingsPath : null,
      confidence: hasSystemDir ? "strong" : "weak",
    };

    if (hasSystemDir) return volume;
    if (!weakMatch) weakMatch = volume;
  }

  return weakMatch;
}

export function detectKindleVolume(): KindleVolume | null {
  if (process.platform === "darwin") return detectMac();
  throw new Error(`Kindle auto-detect is not yet implemented for platform "${process.platform}"`);
}

export function watchForVolumeChanges(onChange: () => void): () => void {
  if (process.platform !== "darwin" || !fs.existsSync("/Volumes")) {
    return () => {};
  }

  let timer: NodeJS.Timeout | null = null;
  const watcher = fs.watch("/Volumes", () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(onChange, 500);
  });

  return () => {
    if (timer) clearTimeout(timer);
    watcher.close();
  };
}
