#!/usr/bin/env python3
"""Kindle Scraper - Convert Kindle KFX files to EPUB."""

import argparse
import sys
import os
from http.server import HTTPServer, BaseHTTPRequestHandler
import json


def convert_kfx_to_epub(input_path: str, output_path: str) -> bool:
     """Convert a KFX file to EPUB format using kfxlib."""
     from kindle_scraper.kfxlib import YJ_Book
     
     try:
         book = YJ_Book(input_path)
         epub_data = book.convert_to_epub(epub2_desired=False)
         
         os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
         with open(output_path, "wb") as f:
             f.write(epub_data)
         return True
     except Exception as e:
         print(f"Conversion failed: {e}", file=sys.stderr)
         raise


class KindleHandler(BaseHTTPRequestHandler):
     """Handle HTTP requests for kindle-scraper API."""

     def log_message(self, format, *args):
          pass   # Suppress default logging

     def do_GET(self):
          parsed = __import__('urllib.parse').urlparse(self.path)
          if parsed.path == "/health":
               self._send_json({"status": "ok", "message": "Kindle Scraper API running"})
          else:
               self._send_json({"error": "Not found"}, 404)

     def do_POST(self):
          parsed = __import__('urllib.parse').urlparse(self.path)
          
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

              result = {"success": True} if convert_kfx_to_epub(input_path, output_path) else {"success": False}
              self._send_json(result)

          elif parsed.path == "/scan":
              # Placeholder for scan functionality
              self._send_json({"success": True, "books": []})
          else:
              self._send_json({"error": "Not found"}, 404)

     def _send_json(self, data, status=200):
          self.send_response(status)
          self.send_header("Content-Type", "application/json")
          self.end_headers()
          self.wfile.write(json.dumps(data).encode())


def main():
     """Main entry point."""
     
     # Check for GUI mode first (for future use)
     if "--gui" in sys.argv or "-g" in sys.argv:
          from gui import launch_gui   # Will be added later
          launch_gui()
          return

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
          
          server = HTTPServer(('127.0.0.1', port), KindleHandler)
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
