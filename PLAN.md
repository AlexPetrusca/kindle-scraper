# Kindle Scraper - Lazy Plan

## Goal
A desktop app to read/convert Kindle KFX files using kfxlib.

## Architecture (Lazy)
- **Language**: Python 3.13 (you have it, plus uv)
- **GUI Framework**: Tkinter (stdlib - no deps needed)
- **kfxlib Source**: Clone from kindle.koplugin python/kfxlib/
- **DRM**: Skip for MVP (DeDRM is complex, requires device-specific hooks)

## Phases

### Phase 1: CLI Prototype (Today)
Build `kindle_scraper.py` that converts KFX → EPUB using kfxlib.
- Just the conversion logic
- No DRM handling initially
- Command line interface

### Phase 2: Tkinter GUI (Tomorrow)  
Add simple file browser and convert button.
- Drag-and-drop or file picker
- Progress indicator
- Error messages

## Technical Notes
- kfxlib needs: `pypdf`, `typing_extensions` (from calibre)
- Will use uv to manage these deps
