#!/usr/bin/env python3
"""Kindle Scraper - Convert Kindle KFX files to EPUB."""

import argparse
import sys
import os
import threading
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
import json
from urllib.parse import urlparse, parse_qs

COVER_CONTENT_TYPES = {"jpeg": "image/jpeg", "png": "image/png", "gif": "image/gif"}

# kfxlib was ported from a single-threaded Calibre plugin and wasn't written
# for concurrent use, so actual parsing/conversion is serialized through this
# lock. Everything else (cache lookups, JSON responses) can run concurrently.
_kfx_lock = threading.Lock()

# Cover bytes extracted during /scan, keyed by kfx path, so /cover can skip
# re-parsing the same file a second time right after scan already read it.
_cover_cache: dict[str, object] = {}


def convert_kfx_to_epub(input_path: str, output_path: str) -> bool:
    """Convert a KFX file to EPUB format using kfxlib."""
    from kindle_scraper.kfxlib import YJ_Book

    try:
        with _kfx_lock:
            book = YJ_Book(input_path)
            epub_data = book.convert_to_epub(epub2_desired=False)

        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        with open(output_path, "wb") as f:
            f.write(epub_data)
        return True
    except Exception as e:
        print(f"Conversion failed: {e}", file=sys.stderr)
        raise


def iter_kindle_books(root: str):
    """Walk a directory (e.g. a Kindle's documents/ folder) for KFX books,
    yielding ("book", {...}) or ("error", {...}) as each file is parsed.

    kfxlib's metadata parse is genuine CPU work (~100k pure-Python calls per
    book deserializing the Ion fragment table), so this is a generator rather
    than a build-the-whole-list-then-return function: the caller can stream
    each result to the client as it's found instead of blocking on the whole
    scan before showing anything.
    """
    from kindle_scraper.kfxlib import YJ_Book
    from kindle_scraper.dedrm.drm_init import _find_voucher_for_kfx

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if not d.endswith(".sdr")]
        for filename in filenames:
            if not filename.lower().endswith(".kfx"):
                continue
            path = os.path.join(dirpath, filename)
            try:
                with _kfx_lock:
                    metadata = YJ_Book(path).get_metadata()
                _cover_cache[path] = metadata.cover_image_data
                yield "book", {
                    "asin": metadata.asin,
                    "title": metadata.title,
                    "authors": metadata.authors,
                    "publisher": metadata.publisher,
                    "language": metadata.language,
                    "path": path,
                    "has_drm": _find_voucher_for_kfx(path) is not None,
                }
            except Exception as e:
                yield "error", {"path": path, "message": str(e)}


def get_cover_bytes(input_path: str):
    """Return (format, raw_bytes) for a KFX file's cover, or None if it has no cover."""
    if input_path in _cover_cache:
        return _cover_cache[input_path]

    from kindle_scraper.kfxlib import YJ_Book

    with _kfx_lock:
        cover = YJ_Book(input_path).get_metadata().cover_image_data
    _cover_cache[input_path] = cover
    return cover


class KindleHandler(BaseHTTPRequestHandler):
    """Handle HTTP requests for kindle-scraper API."""

    def log_message(self, format, *args):
        pass    # Suppress default logging

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            self._send_json({"status": "ok", "message": "Kindle Scraper API running"})
        elif parsed.path == "/cover":
            self._handle_cover(parsed)
        else:
            self._send_json({"error": "Not found"}, 404)

    def _handle_cover(self, parsed):
        input_path = parse_qs(parsed.query).get("path", [None])[0]
        if not input_path or not os.path.exists(input_path):
            self._send_json({"error": "Invalid input file"}, 400)
            return

        try:
            cover = get_cover_bytes(input_path)
        except Exception as e:
            self._send_json({"error": str(e)}, 500)
            return

        if not cover:
            self._send_json({"error": "No cover available"}, 404)
            return

        fmt, image_bytes = cover
        self.send_response(200)
        self.send_header("Content-Type", COVER_CONTENT_TYPES.get(fmt, "application/octet-stream"))
        self.end_headers()
        self.wfile.write(image_bytes)

    def _handle_scan_stream(self, root):
        """Stream newline-delimited JSON, one line per book/error as found,
        so the client can render results progressively instead of waiting
        for the whole (CPU-bound, ~100ms/book) scan to finish."""
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.end_headers()

        def write_line(obj):
            self.wfile.write((json.dumps(obj) + "\n").encode())
            self.wfile.flush()

        try:
            for kind, payload in iter_kindle_books(root):
                write_line({"type": kind, "book" if kind == "book" else "error": payload})
            write_line({"type": "done"})
        except (BrokenPipeError, ConnectionResetError):
            pass  # client navigated away or disconnected mid-scan
        except Exception as e:
            try:
                write_line({"type": "fatal", "error": str(e)})
            except (BrokenPipeError, ConnectionResetError):
                pass

    def do_POST(self):
        parsed = urlparse(self.path)

        content_length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(content_length).decode() if content_length > 0 else "{}"

        try:
            data = json.loads(body)
        except:
            data = {}

        if parsed.path == "/convert":
            input_path = data.get("input")
            output_path = data.get("output", "/tmp/output.epub")

            if not input_path or not os.path.exists(input_path):
                self._send_json({"success": False, "error": "Invalid input file"}, 400)
                return

            try:
                convert_kfx_to_epub(input_path, output_path)
                self._send_json({"success": True})
            except Exception as e:
                self._send_json({"success": False, "error": str(e)}, 500)

        elif parsed.path == "/scan":
            root = data.get("root")

            if not root or not os.path.isdir(root):
                self._send_json({"success": False, "error": "Invalid root directory"}, 400)
                return

            self._handle_scan_stream(root)
        else:
            self._send_json({"error": "Not found"}, 404)

    def _send_json(self, data, status=200):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())


def main():
    """Main entry point."""
    print("Hello from Kindle Scraper!")

    parser = argparse.ArgumentParser(prog="kindle-scraper", description="Convert Kindle KFX files to EPUB")
    subparsers = parser.add_subparsers(dest="command", help="commands")

    # Serve subcommand (for Electron integration)
    p_serve = subparsers.add_parser("serve", help="Start HTTP server for IPC")
    p_serve.add_argument("--port", type=int, default=8080)

    # Convert subcommand (CLI mode)
    p_convert = subparsers.add_parser("convert", help="Convert a KFX file to EPUB")
    p_convert.add_argument("--input", required=True, help="Input KFX file path")
    p_convert.add_argument("--output", required=True, help="Output EPUB file path")

    args = parser.parse_args()

    if args.command == "serve":
        port = getattr(args, 'port', 8080) or 8080

        # Threaded so slow requests (e.g. a /convert) don't block concurrent
        # /cover requests behind them; actual kfxlib work is still serialized
        # via _kfx_lock since the library itself isn't thread-safe.
        server = ThreadingHTTPServer(('127.0.0.1', port), KindleHandler)
        server.daemon_threads = True
        server.allow_reuse_address = True
        print(f"Kindle Scraper API running at http://127.0.0.1:{port}")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down...")
            server.shutdown()

    elif args.command == "convert":
        success = convert_kfx_to_epub(args.input, args.output)
        if success:
            print(f"✓ Converted {args.input} -> {args.output}")
        else:
            sys.exit(1)

    else:
        parser.print_help(sys.stderr)


if __name__ == "__main__":
    main()
