#!/usr/bin/env python3
"""GUI interface for Kindle Scraper using Tkinter."""

import tkinter as tk
from tkinter import ttk, filedialog, messagebox


class KindleScraperApp(tk.Tk):
     """Main application window."""
     
    def __init__(self):
         super().__init__()
         self.title("Kindle Scraper")
         self.geometry("700x500")
         self._build_ui()
         
    def _build_ui(self):
         """Build the user interface."""
         # Title
         ttk.Label(self, text="Kindle Scraper", font=("Arial", 16)).pack(pady=10)
         ttk.Label(self, text="Convert KFX files to EPUB format").pack(pady=(0, 20))
         
         # File selection
         file_frame = ttk.Frame(self)
         file_frame.pack(fill="x", padx=20, pady=10)
         
         self.file_var = tk.StringVar()
         ttk.Entry(file_frame, textvariable=self.file_var, width=50).pack(side="left", fill="x", expand=True)
         ttk.Button(file_frame, text="Browse...", command=self._browse).pack(side="left", padx=5)
         
         # Action button
         ttk.Button(self, text="Convert to EPUB", command=self._convert).pack(pady=10)


def launch_gui():
     """Launch the GUI application."""
     app = KindleScraperApp()
     app.mainloop()
