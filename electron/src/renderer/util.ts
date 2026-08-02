// Shared helper for renderer scripts loaded via plain <script> tags (no
// bundler) — declared at top level, not wrapped in an IIFE, so it's a real
// global other scripts (reader.ts, clippingsResolve.ts) can call directly.
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
