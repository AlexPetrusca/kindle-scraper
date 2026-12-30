# Kindle Scraper

A desktop Kindle library manager and EPUB reader with support for book imports, highlights, and reading progress.

## Features

- Convert KFX → EPUB (including DRM-protected books)
- Scan Kindle device for book library
- Extract covers and metadata
- Position tracking in YJR files

## Installation

```bash
pip install -e .
```

## Usage

### Convert a KFX file to EPUB:
```bash
kindle-scraper convert --input book.kfx --output book.epub
```

### Scan a Kindle device for books:
```bash
kindle-scraper scan --root /path/to/kindle/documents
```

## Architecture

This project uses:
- **kfxlib**: 34 modules from Calibre's KFX Input plugin (ported to Python)
- **dedrm**: DeDRM ion.py module for DRMION decryption
- **pycryptodome**: AES crypto operations

## License

See individual source files for licensing. kfxlib is based on John Howell's Calibre KFX Input plugin.
