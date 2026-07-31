#!/usr/bin/env python3
"""Kindle Scraper - Convert Kindle KFX files to EPUB."""

import argparse
import sys
import os

print("Hello from Kindle Scraper!")

# Ensure calibre modules are importable
_this_dir = os.path.dirname(os.path.abspath(__file__))
_plugin_modules = os.path.join(_this_dir, "kfxlib", "calibre-plugin-modules")
if os.path.isdir(_plugin_modules) and _plugin_modules not in sys.path:
    sys.path.insert(0, _plugin_modules)


def main():
     parser = argparse.ArgumentParser(prog="kindle-scraper", 
                                        description="Convert Kindle KFX files to EPUB format")
     subparsers = parser.add_subparsers(dest="command", help="commands")
     
      # convert subcommand - the main feature
     p_convert = subparsers.add_parser("convert", help="Convert a KFX file to EPUB")
     p_convert.add_argument("--input", required=True, help="Input KFX file path")
     p_convert.add_argument("--output", required=True, help="Output EPUB file path")
     
     args = parser.parse_args()
     
     if args.command is None:
          parser.print_help(sys.stderr)
          sys.exit(2)
     
     if args.command == "convert":
          # Use the kfxlib from kindle.koplugin for conversion
          try:
               from kfxlib import YJ_Book
               
               print(f"Converting {args.input} to {args.output}...")
               book = YJ_Book(args.input)
               epub_data = book.convert_to_epub(epub2_desired=False)
               
               os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
               with open(args.output, "wb") as f:
                    f.write(epub_data)
               
               print(f"✓ Conversion complete: {args.output}")
          except Exception as e:
               print(f"✗ Conversion failed: {e}", file=sys.stderr)
               sys.exit(1)


if __name__ == "__main__":
    main()
