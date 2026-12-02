# TOOLORA — Everything You Need. Made Simple.

A full-stack, free file utility platform built with React, Vite, Tailwind CSS, Node.js, Express, Python (`PyMuPDF`, `pypdf`, `Pillow`, `pdf2docx`, `python-docx`, `openpyxl`), `Sharp`, and `FFmpeg` / `FFprobe`.

## Features

- **PDF Suite (12 tools):** Merge PDF, Split PDF, Compress PDF (manual target size in KB/MB), Delete PDF Pages, Drag-and-Drop Reorder PDF Pages (with rotate, duplicate, undo, reverse & reset), Rotate PDF Pages, JPG to PDF, PDF to JPG, Add Images to PDF, Insert Images into PDF Pages, Replace PDF Pages with Images, PDF Metadata Stripper.
- **Image Studio (4 tools):** Image Compressor (MozJPEG / PNG / WebP / AVIF), Image Resizer (Lanczos3), WebP / AVIF Format Converter, EXIF Metadata Stripper.
- **Document & Academic Suite (7 tools):** PDF to Word, Word to PDF (LibreOffice auto-detect + PyMuPDF fallback), Excel to CSV & PDF, Text & Markdown to PDF, CSV ↔ JSON Converter, BibTeX Sanitizer, Multi-Column Article De-hyphenator.
- **Audio & Video Suite (9 tools):** Video to Audio, Audio to Video (Image or Solid Colour), Audio Converter, Audio Compressor (manual target size), Audio Cutter (interactive draggable waveform + Web Audio preview), Audio Merger (drag-and-drop), Video Compressor (manual target size), Video to GIF, Video Merger (normalizes mixed formats/resolutions).
- **Security & Cleanup:** Disk-streamed uploads, magic-byte validation, SHA-256 verification, shell-free subprocess execution, manual Delete Now, and automatic 60-minute TTL temp-file cleanup.

## Local Setup

### 1. Frontend
```bash
npm install
npm run dev
```

### 2. Backend
```bash
cd server
npm install
python -m venv .venv
# Windows:
.venv\Scripts\python.exe -m pip install -r requirements.txt
# macOS / Linux:
# .venv/bin/python -m pip install -r requirements.txt

cp .env.example .env
npm start
```

- Frontend runs on `http://localhost:5173` (proxies `/api/*` → `http://localhost:4000`).
- Backend runs on `http://localhost:4000`.
- Optional PostgreSQL (`DATABASE_URL`) and Redis/BullMQ (`REDIS_URL`) can be configured in `server/.env`.

### 3. Run Integration Tests
```bash
npm --prefix server run test:all
```
