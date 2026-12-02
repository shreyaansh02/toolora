"""
Toolora Document Conversion Operations (pdf2docx + python-docx + openpyxl + PyMuPDF + LibreOffice).
"""
import csv
import html
import io
import json
import os
import re
import shutil
import subprocess
import tempfile
import zipfile

try:
    import pymupdf as fitz
except ImportError:
    import fitz  # type: ignore

from pdf_ops import ToolError, _out_path, _safe_base


def _find_soffice(override_bin=None):
    candidates = [
        override_bin,
        os.environ.get("SOFFICE_BIN"),
        shutil.which("soffice"),
        shutil.which("libreoffice"),
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
    ]
    for c in candidates:
        if c and os.path.exists(c):
            return c
    return None


def _convert_with_libreoffice(input_path, target_ext, out_dir, soffice_bin):
    with tempfile.TemporaryDirectory(prefix="toolora-lo-") as tmp_dir:
        profile_dir = os.path.join(tmp_dir, "profile")
        out_tmp = os.path.join(tmp_dir, "out")
        os.makedirs(out_tmp, exist_ok=True)
        profile_uri = "file:///" + profile_dir.replace("\\", "/")
        cmd = [
            soffice_bin,
            f"-env:UserInstallation={profile_uri}",
            "--headless",
            "--norestore",
            "--convert-to",
            target_ext,
            "--outdir",
            out_tmp,
            input_path,
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if proc.returncode != 0:
            raise ToolError(f"LibreOffice conversion failed: {proc.stderr.strip() or proc.stdout.strip()}", "LIBREOFFICE_ERROR")
        produced = [f for f in os.listdir(out_tmp) if f.lower().endswith(f".{target_ext.lower()}")]
        if not produced:
            raise ToolError("LibreOffice finished without producing an output file.", "LIBREOFFICE_ERROR")
        src = os.path.join(out_tmp, produced[0])
        dest = os.path.join(out_dir, produced[0])
        shutil.copyfile(src, dest)
        return dest


def _render_html_to_pdf(html_body, output_path, title="Document"):
    """Render structured HTML + CSS into a crisp multi-page A4 PDF using PyMuPDF Story."""
    css = """
    body { font-family: sans-serif; font-size: 10.5pt; line-height: 1.5; color: #131b2e; }
    h1 { font-size: 18pt; font-weight: bold; margin: 0 0 10pt 0; color: #0f172a; }
    h2 { font-size: 14pt; font-weight: bold; margin: 14pt 0 6pt 0; color: #0f172a; }
    h3 { font-size: 12pt; font-weight: bold; margin: 10pt 0 4pt 0; color: #1e293b; }
    p { margin: 0 0 7pt 0; }
    pre { font-family: monospace; font-size: 9pt; background-color: #f2f3ff; padding: 8pt; margin: 8pt 0; }
    table { width: 100%; border-collapse: collapse; margin: 10pt 0; font-size: 9pt; }
    th, td { border: 0.5pt solid #cbd5e1; padding: 4pt 6pt; text-align: left; }
    th { background-color: #eaedff; font-weight: bold; }
    ul { margin: 4pt 0 8pt 16pt; }
    li { margin-bottom: 3pt; }
    """
    full_html = f"<!DOCTYPE html><html><head><meta charset='utf-8'><title>{html.escape(title)}</title></head><body>{html_body}</body></html>"
    mediabox = fitz.paper_rect("a4")
    where = mediabox + (48, 48, -48, -48)

    story = fitz.Story(html=full_html, user_css=css)
    writer = fitz.DocumentWriter(output_path)
    more = 1
    page_count = 0
    while more:
        device = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(device)
        writer.end_page()
        page_count += 1
        if page_count > 500:
            break
    writer.close()
    return page_count


# --------------------------------------------------------------------------- operations


def op_pdf_to_word(ctx):
    if not ctx["inputs"]:
        raise ToolError("Select a PDF file to convert to Word (.docx).", "NO_INPUT")
    item = ctx["inputs"][0]
    try:
        from pdf2docx import Converter
    except ImportError as err:
        raise ToolError(f"pdf2docx library is not installed ({err}).", "MISSING_DEPENDENCY")

    # Verify PDF is readable first
    try:
        with fitz.open(item["path"]) as check:
            if check.needs_pass:
                raise ToolError("Password-protected PDFs cannot be converted.", "ENCRYPTED_PDF")
            total_pages = check.page_count
    except ToolError:
        raise
    except Exception as err:
        raise ToolError(f'"{item["name"]}" is not a valid readable PDF ({err}).', "CORRUPTED_PDF")

    name = f"{_safe_base(item['name'])}.docx"
    out_path = _out_path(ctx, name)
    ctx["progress"](20, f"Converting {total_pages} PDF page(s) to DOCX")

    cv = Converter(item["path"])
    try:
        cv.convert(out_path, start=0, end=None)
    finally:
        cv.close()

    ctx["progress"](95, "Verifying DOCX structure")
    if not os.path.exists(out_path) or os.path.getsize(out_path) == 0:
        raise ToolError("PDF-to-Word conversion produced an empty output.", "PROCESSING_ERROR")

    return {
        "outputPath": out_path,
        "outputName": name,
        "outputMime": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "summary": f"Converted {total_pages}-page PDF into editable Word document ({name}).",
        "metadata": {"pageCount": total_pages, "engine": "pdf2docx"},
    }


def op_word_to_pdf(ctx):
    if not ctx["inputs"]:
        raise ToolError("Select a Word (.docx) file to convert to PDF.", "NO_INPUT")
    item = ctx["inputs"][0]
    name = f"{_safe_base(item['name'])}.pdf"
    out_path = _out_path(ctx, name)

    soffice = _find_soffice(ctx["options"].get("sofficeBin"))
    if soffice:
        ctx["progress"](25, "Converting DOCX via LibreOffice headless")
        lo_out = _convert_with_libreoffice(item["path"], "pdf", ctx["output_dir"], soffice)
        shutil.move(lo_out, out_path)
        with fitz.open(out_path) as doc:
            pages = doc.page_count
        return {
            "outputPath": out_path,
            "outputName": name,
            "outputMime": "application/pdf",
            "summary": f"Converted Word document to {pages}-page PDF via LibreOffice.",
            "metadata": {"pageCount": pages, "engine": "libreoffice"},
        }

    # Python fallback: parse DOCX paragraphs, headings & tables with python-docx and render via PyMuPDF Story
    try:
        import docx
    except ImportError as err:
        raise ToolError(f"python-docx library is not installed ({err}).", "MISSING_DEPENDENCY")

    ctx["progress"](25, "Parsing DOCX paragraphs and tables")
    try:
        document = docx.Document(item["path"])
    except Exception as err:
        raise ToolError(f'"{item["name"]}" is corrupted or not a valid .docx file ({err}).', "CORRUPTED_DOCX")

    blocks = []
    # Preserve document order across paragraphs and tables
    from docx.oxml.text.paragraph import CT_P
    from docx.oxml.table import CT_Tbl
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    for child in document.element.body.iterchildren():
        if isinstance(child, CT_P):
            p = Paragraph(child, document)
            txt = p.text.strip()
            if not txt:
                continue
            style_name = (p.style.name or "").lower() if p.style else ""
            escaped = html.escape(txt)
            if "heading 1" in style_name or style_name == "title":
                blocks.append(f"<h1>{escaped}</h1>")
            elif "heading 2" in style_name:
                blocks.append(f"<h2>{escaped}</h2>")
            elif "heading" in style_name:
                blocks.append(f"<h3>{escaped}</h3>")
            else:
                blocks.append(f"<p>{escaped}</p>")
        elif isinstance(child, CT_Tbl):
            tbl = Table(child, document)
            rows_html = []
            for r_idx, row in enumerate(tbl.rows):
                tag = "th" if r_idx == 0 else "td"
                cells = "".join(f"<{tag}>{html.escape(c.text.strip())}</{tag}>" for c in row.cells)
                rows_html.append(f"<tr>{cells}</tr>")
            if rows_html:
                blocks.append(f"<table>{''.join(rows_html)}</table>")

    if not blocks:
        blocks.append("<p>(Empty Word document)</p>")

    ctx["progress"](70, "Rendering paginated A4 PDF")
    pages = _render_html_to_pdf("\n".join(blocks), out_path, title=_safe_base(item["name"]))
    return {
        "outputPath": out_path,
        "outputName": name,
        "outputMime": "application/pdf",
        "summary": f"Converted Word document into a {pages}-page PDF (PyMuPDF engine; install LibreOffice for 1:1 Office themes).",
        "metadata": {"pageCount": pages, "engine": "python-docx+pymupdf"},
    }


def op_excel_to_csv_pdf(ctx):
    if not ctx["inputs"]:
        raise ToolError("Select an Excel (.xlsx) workbook.", "NO_INPUT")
    item = ctx["inputs"][0]
    target = (ctx["options"].get("format") or "csv").lower()
    if target not in ("csv", "pdf"):
        raise ToolError("Output format must be csv or pdf.", "INVALID_OPTION")

    try:
        import openpyxl
    except ImportError as err:
        raise ToolError(f"openpyxl library is not installed ({err}).", "MISSING_DEPENDENCY")

    ctx["progress"](20, "Reading Excel workbook sheets")
    try:
        wb = openpyxl.load_workbook(item["path"], data_only=True, read_only=True)
    except Exception as err:
        raise ToolError(f'"{item["name"]}" is not a valid .xlsx workbook ({err}).', "CORRUPTED_XLSX")

    base = _safe_base(item["name"], "workbook")
    sheet_names = list(wb.sheetnames)
    if not sheet_names:
        wb.close()
        raise ToolError("Workbook contains no worksheets.", "EMPTY_XLSX")

    try:
        if target == "csv":
            sheet_csvs = []
            for idx, sname in enumerate(sheet_names):
                ctx["progress"](25 + 65 * idx / len(sheet_names), f"Exporting sheet '{sname}'")
                ws = wb[sname]
                buf = io.StringIO()
                writer = csv.writer(buf)
                row_count = 0
                for row in ws.iter_rows(values_only=True):
                    if any(v is not None for v in row):
                        writer.writerow(["" if v is None else str(v) for v in row])
                        row_count += 1
                safe_sheet = _safe_base(sname, f"sheet-{idx + 1}")
                sheet_csvs.append((f"{base}-{safe_sheet}.csv", buf.getvalue().encode("utf-8"), row_count))

            if len(sheet_csvs) == 1:
                fname, data, rows = sheet_csvs[0]
                out_path = _out_path(ctx, fname)
                with open(out_path, "wb") as fh:
                    fh.write(data)
                return {
                    "outputPath": out_path,
                    "outputName": fname,
                    "outputMime": "text/csv",
                    "summary": f"Exported worksheet '{sheet_names[0]}' ({rows} rows) to CSV.",
                    "metadata": {"sheetCount": 1, "rows": rows},
                }

            zip_name = f"{base}-sheets-csv.zip"
            out_path = _out_path(ctx, zip_name)
            with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
                for fname, data, _ in sheet_csvs:
                    zf.writestr(fname, data)
            return {
                "outputPath": out_path,
                "outputName": zip_name,
                "outputMime": "application/zip",
                "summary": f"Exported {len(sheet_csvs)} worksheets into CSV ZIP archive.",
                "metadata": {"sheetCount": len(sheet_csvs), "files": [f[0] for f in sheet_csvs]},
            }

        # target == "pdf"
        out_name = f"{base}.pdf"
        out_path = _out_path(ctx, out_name)
        soffice = _find_soffice(ctx["options"].get("sofficeBin"))
        if soffice:
            wb.close()
            ctx["progress"](35, "Converting XLSX to PDF via LibreOffice")
            lo_out = _convert_with_libreoffice(item["path"], "pdf", ctx["output_dir"], soffice)
            shutil.move(lo_out, out_path)
            with fitz.open(out_path) as doc:
                pages = doc.page_count
            return {
                "outputPath": out_path,
                "outputName": out_name,
                "outputMime": "application/pdf",
                "summary": f"Converted Excel workbook to {pages}-page PDF via LibreOffice.",
                "metadata": {"pageCount": pages, "sheetCount": len(sheet_names), "engine": "libreoffice"},
            }

        sections = []
        for idx, sname in enumerate(sheet_names):
            ctx["progress"](25 + 55 * idx / len(sheet_names), f"Rendering sheet '{sname}'")
            ws = wb[sname]
            rows_html = []
            for r_idx, row in enumerate(ws.iter_rows(values_only=True)):
                if not any(v is not None for v in row):
                    continue
                tag = "th" if r_idx == 0 else "td"
                cells = "".join(f"<{tag}>{html.escape('' if v is None else str(v))}</{tag}>" for v in row)
                rows_html.append(f"<tr>{cells}</tr>")
                if len(rows_html) >= 500:
                    break
            sections.append(f"<h2>{html.escape(sname)}</h2>")
            if rows_html:
                sections.append(f"<table>{''.join(rows_html)}</table>")
            else:
                sections.append("<p>(Empty sheet)</p>")

        pages = _render_html_to_pdf("\n".join(sections), out_path, title=base)
        return {
            "outputPath": out_path,
            "outputName": out_name,
            "outputMime": "application/pdf",
            "summary": f"Converted {len(sheet_names)} Excel worksheet(s) into a {pages}-page PDF.",
            "metadata": {"pageCount": pages, "sheetCount": len(sheet_names), "engine": "openpyxl+pymupdf"},
        }
    finally:
        try:
            wb.close()
        except Exception:
            pass


def op_text_to_pdf(ctx):
    opts = ctx["options"]
    raw_text = opts.get("text")
    title = opts.get("title") or "Toolora Document"

    if (raw_text is None or not str(raw_text).strip()) and ctx["inputs"]:
        item = ctx["inputs"][0]
        title = opts.get("title") or _safe_base(item["name"], "Document")
        with open(item["path"], "r", encoding="utf-8", errors="replace") as fh:
            raw_text = fh.read()

    if not raw_text or not str(raw_text).strip():
        raise ToolError("Provide text or upload a .txt / .md file to convert.", "NO_INPUT")

    ctx["progress"](35, "Formatting Markdown/Text layout")
    lines = str(raw_text).replace("\r\n", "\n").split("\n")
    parts = [f"<h1>{html.escape(str(title))}</h1>"]
    in_list = False

    for line in lines:
        stripped = line.strip()
        if stripped.startswith("- ") or stripped.startswith("* "):
            if not in_list:
                parts.append("<ul>")
                in_list = True
            parts.append(f"<li>{html.escape(stripped[2:].strip())}</li>")
            continue
        if in_list:
            parts.append("</ul>")
            in_list = False
        if not stripped:
            continue
        if stripped.startswith("### "):
            parts.append(f"<h3>{html.escape(stripped[4:])}</h3>")
        elif stripped.startswith("## "):
            parts.append(f"<h2>{html.escape(stripped[3:])}</h2>")
        elif stripped.startswith("# "):
            parts.append(f"<h1>{html.escape(stripped[2:])}</h1>")
        else:
            parts.append(f"<p>{html.escape(stripped)}</p>")

    if in_list:
        parts.append("</ul>")

    name = f"{_safe_base(str(title), 'document')}.pdf"
    out_path = _out_path(ctx, name)
    ctx["progress"](75, "Writing A4 PDF")
    pages = _render_html_to_pdf("\n".join(parts), out_path, title=str(title))
    return {
        "outputPath": out_path,
        "outputName": name,
        "outputMime": "application/pdf",
        "summary": f"Generated a {pages}-page A4 PDF from text/Markdown.",
        "metadata": {"pageCount": pages},
    }


def op_csv_json_converter(ctx):
    opts = ctx["options"]
    mode = (opts.get("mode") or "csv-to-json").lower()
    raw_text = opts.get("text")
    base = _safe_base(opts.get("title") or "converted", "converted")

    if (raw_text is None or not str(raw_text).strip()) and ctx["inputs"]:
        item = ctx["inputs"][0]
        base = _safe_base(item["name"], "converted")
        with open(item["path"], "r", encoding="utf-8", errors="replace") as fh:
            raw_text = fh.read()

    if not raw_text or not str(raw_text).strip():
        raise ToolError("Provide CSV or JSON content or upload a file.", "NO_INPUT")

    ctx["progress"](40, f"Running {mode}")

    if mode == "csv-to-json":
        reader = csv.DictReader(io.StringIO(str(raw_text)))
        if not reader.fieldnames:
            raise ToolError("CSV must contain a header row.", "INVALID_CSV")
        rows = []
        for row in reader:
            cleaned = {}
            for k, v in row.items():
                if k is None:
                    continue
                val = (v or "").strip()
                if val != "" and re.fullmatch(r"-?\d+(\.\d+)?", val):
                    cleaned[k.strip()] = float(val) if "." in val else int(val)
                else:
                    cleaned[k.strip()] = val
            rows.append(cleaned)
        output_text = json.dumps(rows, indent=2, ensure_ascii=False)
        name = f"{base}.json"
        out_path = _out_path(ctx, name)
        with open(out_path, "w", encoding="utf-8") as fh:
            fh.write(output_text)
        return {
            "outputPath": out_path,
            "outputName": name,
            "outputMime": "application/json",
            "summary": f"Converted {len(rows)} CSV row(s) to structured JSON.",
            "metadata": {"rowCount": len(rows), "preview": output_text[:2000]},
        }

    if mode == "json-to-csv":
        try:
            parsed = json.loads(str(raw_text))
        except json.JSONDecodeError as err:
            raise ToolError(f"Invalid JSON syntax: {err}", "INVALID_JSON")
        rows = parsed if isinstance(parsed, list) else [parsed]
        if not rows or not isinstance(rows[0], dict):
            raise ToolError("JSON must be an object or array of objects.", "INVALID_JSON")
        headers = []
        for r in rows:
            if isinstance(r, dict):
                for k in r.keys():
                    if k not in headers:
                        headers.append(k)
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=headers, extrasaction="ignore")
        writer.writeheader()
        for r in rows:
            if isinstance(r, dict):
                writer.writerow({k: ("" if r.get(k) is None else r.get(k)) for k in headers})
        output_text = buf.getvalue()
        name = f"{base}.csv"
        out_path = _out_path(ctx, name)
        with open(out_path, "w", encoding="utf-8", newline="") as fh:
            fh.write(output_text)
        return {
            "outputPath": out_path,
            "outputName": name,
            "outputMime": "text/csv",
            "summary": f"Converted {len(rows)} JSON record(s) to CSV.",
            "metadata": {"rowCount": len(rows), "preview": output_text[:2000]},
        }

    raise ToolError("mode must be csv-to-json or json-to-csv.", "INVALID_OPTION")


def op_bibtex_sanitizer(ctx):
    opts = ctx["options"]
    raw_text = opts.get("text")
    base = _safe_base(opts.get("title") or "references", "references")
    if (raw_text is None or not str(raw_text).strip()) and ctx["inputs"]:
        item = ctx["inputs"][0]
        base = _safe_base(item["name"], "references")
        with open(item["path"], "r", encoding="utf-8", errors="replace") as fh:
            raw_text = fh.read()
    if not raw_text or not str(raw_text).strip():
        raise ToolError("Provide BibTeX content or upload a .bib file.", "NO_INPUT")

    ctx["progress"](45, "Deduplicating and normalizing BibTeX entries")
    entries = [e.strip() for e in re.split(r"(?=@\w+\s*\{)", str(raw_text)) if e.strip()]
    seen_keys = set()
    cleaned = []
    duplicates = 0

    for entry in entries:
        m = re.match(r"^@(\w+)\s*\{\s*([^,\s]+)\s*,", entry, flags=re.IGNORECASE)
        if not m:
            cleaned.append(entry)
            continue
        etype, key = m.group(1).lower(), m.group(2).strip()
        if key.lower() in seen_keys:
            duplicates += 1
            continue
        seen_keys.add(key.lower())
        norm = re.sub(r"^@\w+", f"@{etype}", entry)
        norm = re.sub(r"[ \t]+\n", "\n", norm).replace("\t", "  ")
        norm = re.sub(r",\s*\}", "\n}", norm)
        cleaned.append(norm)

    output_text = "\n\n".join(cleaned) + "\n"
    name = f"{base}-sanitized.bib"
    out_path = _out_path(ctx, name)
    with open(out_path, "w", encoding="utf-8") as fh:
        fh.write(output_text)
    return {
        "outputPath": out_path,
        "outputName": name,
        "outputMime": "text/plain",
        "summary": f"Sanitized {len(cleaned)} BibTeX entry(ies) ({duplicates} duplicate key(s) removed).",
        "metadata": {"entryCount": len(cleaned), "duplicatesRemoved": duplicates, "preview": output_text[:2500]},
    }


def op_article_dehyphenator(ctx):
    opts = ctx["options"]
    raw_text = opts.get("text")
    base = _safe_base(opts.get("title") or "article", "article")
    if (raw_text is None or not str(raw_text).strip()) and ctx["inputs"]:
        item = ctx["inputs"][0]
        base = _safe_base(item["name"], "article")
        if item["path"].lower().endswith(".pdf"):
            with fitz.open(item["path"]) as doc:
                raw_text = "\n\n".join(page.get_text("text") for page in doc)
        else:
            with open(item["path"], "r", encoding="utf-8", errors="replace") as fh:
                raw_text = fh.read()
    if not raw_text or not str(raw_text).strip():
        raise ToolError("Provide text or upload a .txt / .pdf article.", "NO_INPUT")

    ctx["progress"](50, "Rejoining hyphenated line breaks")
    text = str(raw_text).replace("\r\n", "\n")
    text = re.sub(r"([A-Za-z])-\s*\n\s*([a-z])", r"\1\2", text)
    text = re.sub(r"(?<!\n)\n(?!\n)", " ", text)
    text = re.sub(r"[ \t]{2,}", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip() + "\n"

    name = f"{base}-clean.txt"
    out_path = _out_path(ctx, name)
    with open(out_path, "w", encoding="utf-8") as fh:
        fh.write(text)
    return {
        "outputPath": out_path,
        "outputName": name,
        "outputMime": "text/plain",
        "summary": "Rejoined hyphenated line breaks and normalized paragraph spacing.",
        "metadata": {"charCount": len(text), "preview": text[:2500]},
    }


OPERATIONS = {
    "pdf-to-word": op_pdf_to_word,
    "word-to-pdf": op_word_to_pdf,
    "excel-to-csv-pdf": op_excel_to_csv_pdf,
    "text-to-pdf": op_text_to_pdf,
    "csv-json-converter": op_csv_json_converter,
    "bibtex-sanitizer": op_bibtex_sanitizer,
    "article-dehyphenator": op_article_dehyphenator,
}
