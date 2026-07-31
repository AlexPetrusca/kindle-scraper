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


def launch_gui():
     """Launch the GUI application."""
     import tkinter as tk
     from tkinter import ttk, filedialog, messagebox
     
     class KindleScraperApp(tk.Tk):
          def __init__(self):
              super().__init__()
              self.title("Kindle Scraper")
              self.geometry("700x500")
              self._build_ui()
              
          def _build_ui(self):
              ttk.Label(self, text="Kindle Scraper", font=("Arial", 16)).pack(pady=10)
              ttk.Label(self, text="Convert KFX files to EPUB format").pack(pady=(0, 20))
              
              # File selection
              file_frame = ttk.Frame(self)
              file_frame.pack(fill="x", padx=20, pady=10)
              
              self.file_var = tk.StringVar()
              entry = ttk.Entry(file_frame, textvariable=self.file_var, width=50)
              entry.pack(side="left", fill="x", expand=True)
              ttk.Button(file_frame, text="Browse...", command=self._browse).pack(side="left", padx=5)
              
              # Convert button
              ttk.Button(self, text="Convert to EPUB", command=self._convert).pack(pady=10)
              
          def _browse(self):
              filepath = filedialog.askopenfilename(
                  title="Select KFX File", 
                  filetypes=[("Kindle Files", "*.kfx"), ("All Files", "*.*")]
              )
              if filepath:
                  self.file_var.set(filepath)
                  
          def _convert(self):
              input_path = self.file_var.get()
              if not input_path or not os.path.exists(input_path):
                  messagebox.showerror("Error", "Please select a valid KFX file")
                  return
              
              # Get output path
              base = os.path.splitext(os.path.basename(input_path))[0]
              output_dir = os.path.dirname(input_path) or "."
              output_path = filedialog.asksaveasfilename(
                  title="Save as EPUB", 
                  defaultextension=".epub",
                  initialfile=base + ".epub",
                  initialdir=output_dir,
                  filetypes=[("EPUB Files", "*.epub")]
              )
              
              if not output_path:
                  return
              
              # Disable UI during conversion
              self.config(state="disabled")
              try:
                  success = convert_kfx_to_epub(input_path, output_path)
                  messagebox.showinfo("Success", f"Converted to:\n{output_path}")
              except Exception as e:
                  messagebox.showerror("Error", str(e))
              finally:
                  self.config(state="normal")
     
     app = KindleScraperApp()
     app.mainloop()


def main():
     """Main entry point."""
     
     # Check for GUI mode first
     if "--gui" in sys.argv or "-g" in sys.argv:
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
