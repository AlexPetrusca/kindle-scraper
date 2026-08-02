import { app } from "electron";
import { ChildProcess, spawn } from "child_process";
import * as net from "net";
import * as path from "path";

let child: ChildProcess | null = null;
let baseUrl: string | null = null;

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") {
        const port = address.port;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error("Could not determine free port")));
      }
    });
  });
}

function resolveCommand(): { command: string; args: string[] } {
  if (app.isPackaged) {
    const binName = process.platform === "win32" ? "kindle-scraper.exe" : "kindle-scraper";
    const binPath = path.join(process.resourcesPath, "kindle-scraper-bin", binName);
    return { command: binPath, args: [] };
  }
  // Dev mode: use the pip-installed console script (`pip install -e .` in the repo root).
  return { command: "kindle-scraper", args: [] };
}

async function waitForHealth(url: string, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Python backend did not become healthy in time");
}

export async function startPythonServer(): Promise<void> {
  const port = await getFreePort();
  const { command, args } = resolveCommand();

  child = spawn(command, [...args, "serve", "--port", String(port)], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (d) => process.stdout.write(`[kindle-scraper] ${d}`));
  child.stderr?.on("data", (d) => process.stderr.write(`[kindle-scraper] ${d}`));
  child.on("exit", (code) => {
    console.error(`kindle-scraper backend exited with code ${code}`);
    child = null;
  });

  baseUrl = `http://127.0.0.1:${port}`;
  await waitForHealth(baseUrl);
}

export function stopPythonServer(): void {
  if (!child) return;
  const proc = child;
  child = null;
  const killTimer = setTimeout(() => proc.kill("SIGKILL"), 3000);
  proc.once("exit", () => clearTimeout(killTimer));
  proc.kill("SIGTERM");
}

export async function pythonRequest<T = any>(
  endpoint: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  if (!baseUrl) throw new Error("Python backend is not running");
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: options.method ?? "GET",
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return res.json() as Promise<T>;
}

export async function pythonRequestBuffer(endpoint: string): Promise<Buffer | null> {
  if (!baseUrl) throw new Error("Python backend is not running");
  const res = await fetch(`${baseUrl}${endpoint}`);
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

// Reads a newline-delimited-JSON response body and invokes onLine as each
// complete line arrives, instead of buffering the whole response first.
export async function pythonRequestStream(
  endpoint: string,
  body: unknown,
  onLine: (obj: any) => void,
  signal?: AbortSignal
): Promise<void> {
  if (!baseUrl) throw new Error("Python backend is not running");
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.body) return;

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newlineIndex;
    while ((newlineIndex = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      if (line.trim()) onLine(JSON.parse(line));
    }
  }
  if (buffer.trim()) onLine(JSON.parse(buffer));
}
