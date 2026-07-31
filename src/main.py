#!/usr/bin/env python3
"""Kindle Scraper - Convert Kindle KFX files to EPUB."""

import argparse
import sys
import os


def convert_kfx_to_epub(input_path: str, output_path: str) -> bool:
     """Convert a KFX file to EPUB format using kfxlib."""
    from kfxlib import YJ_Book
    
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


def main():
     """Main entry point."""
     # Check for GUI mode first
     if "--gui" in sys.argv or "-g" in sys.argv:
          from gui import launch_gui
          launch_gui()
          return
     
     print("Hello from Kindle Scraper!")
     
     parser = argparse.ArgumentParser(prog="kindle-scraper", description="Convert Kindle KFX files to EPUB")
     subparsers = parser.add_subparsers(dest="command", help="commands")
     
     p_convert = subparsers.add_parser("convert", help="Convert a KFX file to EPUB")
     p_convert.add_argument("--input", required=True, help="Input KFX file path")
     p_convert.add_argument("--output", required=True, help="Output EPUB file path")
     
     args = parser.parse_args()
     
     if args.command == "convert":
          success = convert_kfx_to_epub(args.input, args.output)
          print(f"✓ Converted {args.input} -> {args.output}" if success else "")
     elif args.command is None:
          parser.print_help(sys.stderr)


if __name__ == "__main__":
     main()
