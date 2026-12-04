"""
Toolora PDF operations (PyMuPDF + pypdf + Pillow).

Every operation receives a ctx dict:
  inputs     : [{"path": str, "name": str, "role": "pdf"|"image"}]
  options    : dict of tool options
  output_dir : absolute directory where outputs must be written
  job_id     : job identifier (used as output filename prefix)
  progress   : callable(pct:int, stage:str)

Every operation returns a dict with outputPath, outputName, outputMime, summary, metadata.
"""
import base64
import io
import os
import re
import zipfile

try:
    import pymupdf as fitz
except ImportError:  # older PyMuPDF releases
    import fitz  # type: ignore

from PIL import Image, ImageOps, UnidentifiedImageError
from pypdf import PdfReader, PdfWriter
from pypdf.errors import PdfReadError

Image.MAX_IMAGE_PIXELS = 180_000_000  # guard against decompression bombs

PAGE_SIZES = {
    "a4": (595.28, 841.89),
    "letter": (612.0, 792.0),
}


class ToolError(Exception):
    def __init__(self, message, code="PROCESSING_ERROR"):
        super().__init__(message)
        self.code = code


# --------------------------------------------------------------------------- helpers


def _safe_base(name, fallback="document"):
    base = os.path.splitext(os.path.basename(name or ""))[0]
    base = re.sub(r"[^A-Za-z0-9._-]+", "-", base).strip("-._")
    return (base or fallback)[:80]


def _out_path(ctx, filename):
    return os.path.join(ctx["output_dir"], f"{ctx['job_id']}-{filename}")


def _inputs(ctx, role=None):
    items = ctx["inputs"]
    if role:
        items = [i for i in items if i.get("role") == role]
    return items


def _open_pdf(item):
    """Open a PDF with clear errors for corrupted or encrypted files."""
    name = item.get("name", "document.pdf")
    try:
        doc = fitz.open(item["path"])
    except Exception as err:
        raise ToolError(f'"{name}" is corrupted or not a readable PDF ({err}).', "CORRUPTED_PDF")
    if doc.needs_pass:
        doc.close()
        raise ToolError(f'"{name}" is password-protected. Remove the password before processing.', "ENCRYPTED_PDF")
    if doc.page_count == 0:
        doc.close()
        raise ToolError(f'"{name}" contains no pages.', "EMPTY_PDF")
    return doc


def _parse_pages(spec, total, allow_empty_all=True):
    """Parse '1-3, 5, 8-6' style ranges into an ordered, de-duplicated 1-based page list."""
    if spec is None or (isinstance(spec, str) and not spec.strip()):
        if allow_empty_all:
            return list(range(1, total + 1))
        raise ToolError("No pages were selected.", "NO_PAGES")

    if isinstance(spec, list):
        pages = []
        for p in spec:
            try:
                n = int(p)
            except (TypeError, ValueError):
                raise ToolError(f"Invalid page number: {p!r}.", "INVALID_PAGES")
            if n < 1 or n > total:
                raise ToolError(f"Page {n} is out of range (document has {total} pages).", "INVALID_PAGES")
            if n not in pages:
                pages.append(n)
        if not pages:
            raise ToolError("No pages were selected.", "NO_PAGES")
        return pages

    pages = []
    for part in str(spec).split(","):
        part = part.strip()
        if not part:
            continue
        m = re.fullmatch(r"(\d+)\s*-\s*(\d+)", part)
        if m:
            a, b = int(m.group(1)), int(m.group(2))
            for n in (a, b):
                if n < 1 or n > total:
                    raise ToolError(f"Page {n} is out of range (document has {total} pages).", "INVALID_PAGES")
            step = 1 if a <= b else -1
            seq = range(a, b + step, step)
        elif part.isdigit():
            n = int(part)
            if n < 1 or n > total:
                raise ToolError(f"Page {n} is out of range (document has {total} pages).", "INVALID_PAGES")
            seq = [n]
        else:
            raise ToolError(f'Invalid page range "{part}". Use formats like 1-3, 5.', "INVALID_PAGES")
        for n in seq:
            if n not in pages:
                pages.append(n)
    if not pages:
        raise ToolError("No pages were selected.", "NO_PAGES")
    return pages


def _load_image(item):
    """Open an image with Pillow, honour EXIF orientation, and return (PIL.Image, raw_bytes_or_None)."""
    name = item.get("name", "image")
    try:
        with open(item["path"], "rb") as fh:
            raw = fh.read()
        img = Image.open(io.BytesIO(raw))
        img.load()
    except UnidentifiedImageError:
        raise ToolError(f'"{name}" is not a supported or valid image file.', "CORRUPTED_IMAGE")
    except Image.DecompressionBombError:
        raise ToolError(f'"{name}" exceeds the maximum safe image resolution.', "IMAGE_TOO_LARGE")
    except Exception as err:
        raise ToolError(f'"{name}" could not be decoded ({err}).', "CORRUPTED_IMAGE")

    original_format = img.format
    transposed = ImageOps.exif_transpose(img)
    rotated = transposed is not img and transposed.size != img.size or (
        transposed is not img and original_format == "JPEG" and img.getexif().get(0x0112, 1) != 1
    )
    img = transposed
    reusable_raw = raw if (original_format == "JPEG" and not rotated and img.mode in ("RGB", "L")) else None
    return img, reusable_raw


def _image_stream(img, raw_jpeg=None, opacity=1.0):
    """Encode an image into bytes suitable for PyMuPDF insert_image (JPEG when opaque, PNG with alpha)."""
    if opacity < 1.0:
        rgba = img.convert("RGBA")
        alpha = rgba.getchannel("A").point(lambda a: int(a * opacity))
        rgba.putalpha(alpha)
        buf = io.BytesIO()
        rgba.save(buf, format="PNG", optimize=True)
        return buf.getvalue()

    if raw_jpeg is not None:
        return raw_jpeg

    has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
    buf = io.BytesIO()
    if has_alpha:
        img.convert("RGBA").save(buf, format="PNG", optimize=True)
    else:
        img.convert("RGB").save(buf, format="JPEG", quality=95, subsampling=0)
    return buf.getvalue()


def _fit_rect(page_w, page_h, img_w, img_h, margin):
    avail_w = max(1.0, page_w - 2 * margin)
    avail_h = max(1.0, page_h - 2 * margin)
    scale = min(avail_w / img_w, avail_h / img_h)
    w, h = img_w * scale, img_h * scale
    x0 = (page_w - w) / 2
    y0 = (page_h - h) / 2
    return fitz.Rect(x0, y0, x0 + w, y0 + h)


def _page_dims_for_image(img, page_size, margin, reference_rect=None):
    if page_size == "match" and reference_rect is not None:
        return reference_rect.width, reference_rect.height
    if page_size in PAGE_SIZES:
        w, h = PAGE_SIZES[page_size]
        # Auto-orient standard pages to match landscape images
        if img.width > img.height:
            w, h = h, w
        return w, h
    # "fit": page exactly wraps image at 72 dpi (points) plus margin
    return img.width * 0.75 + 2 * margin, img.height * 0.75 + 2 * margin


def _add_image_page(doc, img, raw, page_size, margin, index=-1, reference_rect=None):
    page_w, page_h = _page_dims_for_image(img, page_size, margin, reference_rect)
    page = doc.new_page(pno=index, width=page_w, height=page_h)
    rect = _fit_rect(page_w, page_h, img.width, img.height, margin)
    page.insert_image(rect, stream=_image_stream(img, raw), keep_proportion=True)
    return page


def _save_pdf(doc, path):
    doc.save(path, garbage=4, deflate=True, clean=True)


def _pdf_result(ctx, path, name, summary, extra=None):
    with fitz.open(path) as check:
        page_count = check.page_count
    meta = {"pageCount": page_count}
    if extra:
        meta.update(extra)
    return {
        "outputPath": path,
        "outputName": name,
        "outputMime": "application/pdf",
        "summary": summary,
        "metadata": meta,
    }


def _zip_result(path, name, summary, extra=None):
    return {
        "outputPath": path,
        "outputName": name,
        "outputMime": "application/zip",
        "summary": summary,
        "metadata": extra or {},
    }


# --------------------------------------------------------------------------- operations


def op_pdf_preview(ctx):
    """Return page count, sizes, rotation, and small JPEG thumbnails (used by page-grid UIs)."""
    item = _inputs(ctx)[0]
    max_pages = int(ctx["options"].get("maxPages", 300))
    thumb_width = int(ctx["options"].get("thumbWidth", 180))
    doc = _open_pdf(item)
    try:
        pages = []
        total = doc.page_count
        for i in range(min(total, max_pages)):
            page = doc[i]
            zoom = thumb_width / max(1.0, page.rect.width)
            pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
            img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=72)
            pages.append(
                {
                    "page": i + 1,
                    "width": round(page.rect.width, 2),
                    "height": round(page.rect.height, 2),
                    "rotation": page.rotation,
                    "thumbnail": "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii"),
                }
            )
        return {"pageCount": total, "pages": pages, "truncated": total > max_pages}
    finally:
        doc.close()


def op_jpg_to_pdf(ctx):
    images = _inputs(ctx, "image") or _inputs(ctx)
    if not images:
        raise ToolError("Select at least one image to convert.", "NO_INPUT")
    opts = ctx["options"]
    page_size = opts.get("pageSize", "a4")
    margin = float(opts.get("margin", 24))
    if page_size not in ("a4", "letter", "fit"):
        raise ToolError("pageSize must be a4, letter, or fit.", "INVALID_OPTION")
    if margin < 0 or margin > 144:
        raise ToolError("Margin must be between 0 and 144 points.", "INVALID_OPTION")

    doc = fitz.open()
    try:
        for idx, item in enumerate(images):
            ctx["progress"](10 + 80 * idx / len(images), f"Embedding image {idx + 1} of {len(images)}")
            img, raw = _load_image(item)
            _add_image_page(doc, img, raw, page_size, margin)
        name = f"{_safe_base(images[0]['name'], 'images')}.pdf" if len(images) == 1 else "toolora-images.pdf"
        path = _out_path(ctx, name)
        ctx["progress"](92, "Writing PDF")
        _save_pdf(doc, path)
    finally:
        doc.close()
    return _pdf_result(ctx, path, name, f"Converted {len(images)} image(s) into a {len(images)}-page PDF ({page_size.upper()}).")


def op_pdf_to_jpg(ctx):
    item = _inputs(ctx)[0]
    opts = ctx["options"]
    fmt = (opts.get("format") or "jpg").lower()
    if fmt not in ("jpg", "png"):
        raise ToolError("format must be jpg or png.", "INVALID_OPTION")
    dpi = int(opts.get("dpi", 150))
    if dpi < 36 or dpi > 600:
        raise ToolError("DPI must be between 36 and 600.", "INVALID_OPTION")
    quality = int(opts.get("quality", 90))
    quality = max(30, min(100, quality))

    doc = _open_pdf(item)
    try:
        pages = _parse_pages(opts.get("pages"), doc.page_count)
        base = _safe_base(item["name"])
        rendered = []
        for idx, pno in enumerate(pages):
            ctx["progress"](8 + 85 * idx / len(pages), f"Rendering page {pno} at {dpi} DPI")
            pix = doc[pno - 1].get_pixmap(dpi=dpi, alpha=False)
            img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
            buf = io.BytesIO()
            if fmt == "jpg":
                img.save(buf, format="JPEG", quality=quality, dpi=(dpi, dpi))
            else:
                img.save(buf, format="PNG", optimize=True, dpi=(dpi, dpi))
            rendered.append((f"{base}-page-{pno:03d}.{fmt}", buf.getvalue(), pix.width, pix.height))
    finally:
        doc.close()

    if len(rendered) == 1:
        name, data, w, h = rendered[0]
        path = _out_path(ctx, name)
        with open(path, "wb") as fh:
            fh.write(data)
        return {
            "outputPath": path,
            "outputName": name,
            "outputMime": "image/jpeg" if fmt == "jpg" else "image/png",
            "summary": f"Rendered page {pages[0]} to {fmt.upper()} ({w}×{h}px at {dpi} DPI).",
            "metadata": {"imageCount": 1, "width": w, "height": h, "dpi": dpi},
        }

    name = f"{base}-{fmt}-pages.zip"
    path = _out_path(ctx, name)
    ctx["progress"](95, "Packaging ZIP archive")
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_STORED) as zf:
        for fname, data, _w, _h in rendered:
            zf.writestr(fname, data)
    return _zip_result(
        path,
        name,
        f"Rendered {len(rendered)} pages to {fmt.upper()} at {dpi} DPI (ZIP archive).",
        {"imageCount": len(rendered), "dpi": dpi, "files": [r[0] for r in rendered]},
    )


def op_merge_pdf(ctx):
    pdfs = _inputs(ctx, "pdf") or _inputs(ctx)
    if len(pdfs) < 2:
        raise ToolError("Select at least 2 PDF files to merge.", "NOT_ENOUGH_INPUTS")
    writer = PdfWriter()
    total_pages = 0
    try:
        for idx, item in enumerate(pdfs):
            ctx["progress"](10 + 75 * idx / len(pdfs), f"Appending {item['name']}")
            try:
                reader = PdfReader(item["path"])
            except (PdfReadError, Exception) as err:
                raise ToolError(f'"{item["name"]}" is corrupted or not a readable PDF ({err}).', "CORRUPTED_PDF")
            if reader.is_encrypted:
                raise ToolError(f'"{item["name"]}" is password-protected.', "ENCRYPTED_PDF")
            if len(reader.pages) == 0:
                raise ToolError(f'"{item["name"]}" contains no pages.', "EMPTY_PDF")
            writer.append(reader)
            total_pages += len(reader.pages)

        raw_name = ctx["options"].get("outputName") or "toolora-merged.pdf"
        name = _safe_base(raw_name, "toolora-merged") + ".pdf"
        path = _out_path(ctx, name)
        ctx["progress"](90, "Writing merged PDF")
        with open(path, "wb") as fh:
            writer.write(fh)
    finally:
        writer.close()
    return _pdf_result(ctx, path, name, f"Merged {len(pdfs)} PDFs into one document ({total_pages} pages).",
                       {"sourceCount": len(pdfs)})


def op_split_pdf(ctx):
    item = _inputs(ctx)[0]
    opts = ctx["options"]
    mode = opts.get("mode", "range")
    doc = _open_pdf(item)
    base = _safe_base(item["name"])
    try:
        total = doc.page_count
        if mode == "range":
            pages = _parse_pages(opts.get("ranges"), total, allow_empty_all=False)
            out = fitz.open()
            for idx, pno in enumerate(pages):
                ctx["progress"](10 + 80 * idx / len(pages), f"Extracting page {pno}")
                out.insert_pdf(doc, from_page=pno - 1, to_page=pno - 1)
            name = f"{base}-pages-{pages[0]}-{pages[-1]}.pdf" if len(pages) > 1 else f"{base}-page-{pages[0]}.pdf"
            path = _out_path(ctx, name)
            _save_pdf(out, path)
            out.close()
            return _pdf_result(ctx, path, name, f"Extracted {len(pages)} of {total} pages into a new PDF.",
                               {"pages": pages})

        if mode == "all":
            groups = [[p] for p in range(1, total + 1)]
        elif mode == "groups":
            spec = str(opts.get("ranges") or "").strip()
            if not spec:
                raise ToolError("Enter page groups such as 1-3, 4-6.", "NO_PAGES")
            groups = []
            for part in spec.split(","):
                part = part.strip()
                if part:
                    groups.append(_parse_pages(part, total, allow_empty_all=False))
        elif mode == "every":
            n = int(opts.get("everyN", 1))
            if n < 1:
                raise ToolError("Split interval must be at least 1 page.", "INVALID_OPTION")
            groups = [list(range(s, min(s + n, total + 1))) for s in range(1, total + 1, n)]
        else:
            raise ToolError("mode must be range, all, groups, or every.", "INVALID_OPTION")

        name = f"{base}-split.zip"
        path = _out_path(ctx, name)
        files = []
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for idx, group in enumerate(groups):
                ctx["progress"](10 + 85 * idx / len(groups), f"Writing part {idx + 1} of {len(groups)}")
                part = fitz.open()
                for pno in group:
                    part.insert_pdf(doc, from_page=pno - 1, to_page=pno - 1)
                label = f"{group[0]}" if len(group) == 1 else f"{group[0]}-{group[-1]}"
                fname = f"{base}-part-{idx + 1:03d}-p{label}.pdf"
                zf.writestr(fname, part.tobytes(garbage=3, deflate=True))
                part.close()
                files.append(fname)
        return _zip_result(path, name, f"Split {total} pages into {len(files)} PDF files (ZIP archive).",
                           {"partCount": len(files), "files": files})
    finally:
        doc.close()


def op_delete_pages(ctx):
    item = _inputs(ctx)[0]
    doc = _open_pdf(item)
    try:
        total = doc.page_count
        pages = _parse_pages(ctx["options"].get("pages"), total, allow_empty_all=False)
        if len(pages) >= total:
            raise ToolError("You cannot delete every page. Keep at least one page.", "INVALID_PAGES")
        ctx["progress"](40, f"Removing {len(pages)} page(s)")
        doc.delete_pages([p - 1 for p in sorted(pages)])
        name = f"{_safe_base(item['name'])}-pages-removed.pdf"
        path = _out_path(ctx, name)
        ctx["progress"](85, "Writing PDF")
        _save_pdf(doc, path)
    finally:
        doc.close()
    return _pdf_result(ctx, path, name, f"Deleted {len(pages)} page(s); {total - len(pages)} page(s) remain.",
                       {"deletedPages": sorted(pages)})


def op_reorder_pages(ctx):
    item = _inputs(ctx)[0]
    doc = _open_pdf(item)
    try:
        total = doc.page_count
        pages_plan = ctx["options"].get("pages")
        legacy_order = ctx["options"].get("order")

        normalized = []
        if isinstance(pages_plan, list) and len(pages_plan) > 0:
            for entry in pages_plan:
                if not isinstance(entry, dict):
                    raise ToolError("Each page plan entry must be an object.", "INVALID_OPTION")
                try:
                    pno = int(entry.get("page"))
                    rot = int(entry.get("rotation", 0))
                except (TypeError, ValueError):
                    raise ToolError("Invalid page number or rotation in page plan.", "INVALID_OPTION")
                if pno < 1 or pno > total:
                    raise ToolError(f"Page {pno} is out of range (document has {total} pages).", "INVALID_PAGES")
                if rot % 90 != 0:
                    raise ToolError("Rotation must be a multiple of 90°.", "INVALID_OPTION")
                normalized.append((pno, rot % 360))
        elif isinstance(legacy_order, list) and len(legacy_order) > 0:
            try:
                order = [int(p) for p in legacy_order]
            except (TypeError, ValueError):
                raise ToolError("Page order must contain only page numbers.", "INVALID_OPTION")
            if sorted(order) != list(range(1, total + 1)):
                raise ToolError(f"Page order must list every page 1–{total} exactly once.", "INVALID_PAGES")
            normalized = [(p, 0) for p in order]
        else:
            raise ToolError("Provide at least one page in the new sequence.", "INVALID_OPTION")

        out = fitz.open()
        try:
            rotated_count = 0
            for idx, (pno, rot) in enumerate(normalized):
                ctx["progress"](
                    10 + 75 * idx / len(normalized),
                    f"Building sheet {idx + 1} of {len(normalized)}",
                )
                out.insert_pdf(doc, from_page=pno - 1, to_page=pno - 1)
                if rot:
                    new_page = out[-1]
                    new_page.set_rotation((new_page.rotation + rot) % 360)
                    rotated_count += 1
            name = f"{_safe_base(item['name'])}-reordered.pdf"
            path = _out_path(ctx, name)
            ctx["progress"](88, "Writing reordered PDF")
            _save_pdf(out, path)
        finally:
            out.close()
    finally:
        doc.close()

    details = [f"{len(normalized)} page(s)"]
    if rotated_count:
        details.append(f"{rotated_count} rotated")
    return _pdf_result(
        ctx,
        path,
        name,
        f"Built reordered PDF ({', '.join(details)}).",
        {"order": [p for p, _ in normalized], "rotatedCount": rotated_count},
    )


def op_rotate_pages(ctx):
    item = _inputs(ctx)[0]
    opts = ctx["options"]
    doc = _open_pdf(item)
    try:
        total = doc.page_count
        rotations = {}
        if isinstance(opts.get("rotations"), dict) and opts["rotations"]:
            for key, angle in opts["rotations"].items():
                pno = int(key)
                if pno < 1 or pno > total:
                    raise ToolError(f"Page {pno} is out of range.", "INVALID_PAGES")
                rotations[pno] = int(angle)
        else:
            angle = int(opts.get("angle", 90))
            for pno in _parse_pages(opts.get("pages"), total):
                rotations[pno] = angle
        for pno, angle in rotations.items():
            if angle % 90 != 0:
                raise ToolError("Rotation angle must be a multiple of 90°.", "INVALID_OPTION")
        changed = 0
        for idx, (pno, angle) in enumerate(sorted(rotations.items())):
            if angle % 360 == 0:
                continue
            page = doc[pno - 1]
            page.set_rotation((page.rotation + angle) % 360)
            changed += 1
            ctx["progress"](10 + 70 * idx / max(1, len(rotations)), f"Rotating page {pno}")
        if changed == 0:
            raise ToolError("No page rotation was requested.", "NO_PAGES")
        name = f"{_safe_base(item['name'])}-rotated.pdf"
        path = _out_path(ctx, name)
        ctx["progress"](88, "Writing PDF")
        _save_pdf(doc, path)
    finally:
        doc.close()
    return _pdf_result(ctx, path, name, f"Rotated {changed} page(s).",
                       {"rotations": {str(k): v for k, v in rotations.items() if v % 360}})


def op_add_images_to_pdf(ctx):
    """Insert images as NEW pages into an existing PDF (start, end, or after page N)."""
    pdf_item = (_inputs(ctx, "pdf") or [None])[0]
    images = _inputs(ctx, "image")
    if pdf_item is None:
        raise ToolError("Select a base PDF file.", "NO_INPUT")
    if not images:
        raise ToolError("Select at least one image to add.", "NO_INPUT")
    opts = ctx["options"]
    position = opts.get("position", "end")
    page_size = opts.get("pageSize", "match")
    margin = float(opts.get("margin", 0))
    if page_size not in ("match", "a4", "letter", "fit"):
        raise ToolError("pageSize must be match, a4, letter, or fit.", "INVALID_OPTION")

    doc = _open_pdf(pdf_item)
    try:
        total = doc.page_count
        if position == "start":
            insert_at = 0
        elif position == "end":
            insert_at = total
        elif position == "after":
            after = int(opts.get("afterPage", total))
            if after < 0 or after > total:
                raise ToolError(f"afterPage must be between 0 and {total}.", "INVALID_OPTION")
            insert_at = after
        else:
            raise ToolError("position must be start, end, or after.", "INVALID_OPTION")

        ref_rect = doc[min(max(insert_at - 1, 0), total - 1)].rect
        for idx, item in enumerate(images):
            ctx["progress"](10 + 75 * idx / len(images), f"Adding image page {idx + 1} of {len(images)}")
            img, raw = _load_image(item)
            _add_image_page(doc, img, raw, page_size, margin, index=insert_at + idx, reference_rect=ref_rect)
        name = f"{_safe_base(pdf_item['name'])}-with-images.pdf"
        path = _out_path(ctx, name)
        ctx["progress"](90, "Writing PDF")
        _save_pdf(doc, path)
    finally:
        doc.close()
    return _pdf_result(ctx, path, name,
                       f"Added {len(images)} image page(s) at position {insert_at + 1}; document now has {total + len(images)} pages.",
                       {"insertedAt": insert_at + 1, "imagesAdded": len(images)})


def op_insert_images_into_pages(ctx):
    """Overlay an image (logo, signature, stamp) onto existing PDF pages or a base image."""
    pdf_item = (_inputs(ctx, "pdf") or [None])[0]
    images = _inputs(ctx, "image")
    if pdf_item is None and len(images) < 2:
        raise ToolError("Select a base PDF or image and an overlay image (logo, signature, or stamp).", "NO_INPUT")
    if pdf_item is not None and not images:
        raise ToolError("Select an image (logo, signature, or stamp) to insert.", "NO_INPUT")
    opts = ctx["options"]
    position = opts.get("position", "bottom-right")
    scale_pct = float(opts.get("scalePercent", 25))
    opacity = float(opts.get("opacity", 100)) / 100.0
    margin = float(opts.get("margin", 36))
    if not (1 <= scale_pct <= 100):
        raise ToolError("scalePercent must be between 1 and 100.", "INVALID_OPTION")
    if not (0.05 <= opacity <= 1.0):
        raise ToolError("Opacity must be between 5 and 100.", "INVALID_OPTION")
    valid_positions = {
        "top-left",
        "top-center",
        "top-right",
        "center",
        "bottom-left",
        "bottom-center",
        "bottom-right",
        "custom",
    }
    if position not in valid_positions:
        raise ToolError(f"position must be one of {sorted(valid_positions)}.", "INVALID_OPTION")

    def compute_xy(canvas_w, canvas_h, w, h, m):
        if position == "custom":
            x_pct = float(opts.get("xPercent", 65))
            y_pct = float(opts.get("yPercent", 70))
            x0 = max(0.0, min(canvas_w - w, canvas_w * x_pct / 100.0))
            y0 = max(0.0, min(canvas_h - h, canvas_h * y_pct / 100.0))
            return x0, y0
        vert, _, horiz = position.partition("-") if "-" in position else ("center", "", "center")
        if position == "center":
            vert, horiz = "center", "center"
        x0 = {"left": m, "center": (canvas_w - w) / 2.0, "right": canvas_w - w - m}[horiz]
        y0 = {"top": m, "center": (canvas_h - h) / 2.0, "bottom": canvas_h - h - m}[vert]
        return max(0.0, x0), max(0.0, y0)

    # Case A: Base file is an Image (images[0] = base photo/doc, images[1] = overlay stamp/signature)
    if pdf_item is None:
        ctx["progress"](20, "Loading base image and overlay")
        base_img, _ = _load_image(images[0])
        overlay_img, _ = _load_image(images[1])
        base_rgba = base_img.convert("RGBA")
        ov_rgba = overlay_img.convert("RGBA")

        w = max(1, int(round(base_rgba.width * scale_pct / 100.0)))
        h = max(1, int(round(w * ov_rgba.height / max(1, ov_rgba.width))))
        if h > base_rgba.height:
            h = base_rgba.height
            w = max(1, int(round(h * ov_rgba.width / max(1, ov_rgba.height))))

        ov_resized = ov_rgba.resize((w, h), Image.Resampling.LANCZOS)
        if opacity < 0.999:
            alpha = ov_resized.getchannel("A").point(lambda v: int(round(v * opacity)))
            ov_resized.putalpha(alpha)

        m = min(margin, base_rgba.width * 0.05, base_rgba.height * 0.05)
        x0, y0 = compute_xy(base_rgba.width, base_rgba.height, w, h, m)

        ctx["progress"](65, "Compositing overlay onto image")
        composed = base_rgba.copy()
        composed.alpha_composite(ov_resized, (int(round(x0)), int(round(y0))))

        out_ext = "png" if images[0]["name"].lower().endswith(".png") else "jpg"
        name = f"{_safe_base(images[0]['name'])}-signed.{out_ext}"
        path = _out_path(ctx, name)
        ctx["progress"](90, "Saving output image")
        if out_ext == "png":
            composed.save(path, format="PNG", optimize=True)
            mime = "image/png"
        else:
            composed.convert("RGB").save(path, format="JPEG", quality=92, optimize=True)
            mime = "image/jpeg"
        return {
            "outputPath": path,
            "outputName": name,
            "outputMime": mime,
            "summary": f'Placed "{images[1]["name"]}" onto "{images[0]["name"]}" ({position}, {scale_pct:g}% width, {round(opacity * 100)}% opacity).',
            "metadata": {"width": composed.width, "height": composed.height, "position": position},
        }

    # Case B: Base file is a PDF (pdf_item + images[0] = overlay stamp/signature)
    img, raw = _load_image(images[0])
    stream = _image_stream(img, raw, opacity=opacity)

    doc = _open_pdf(pdf_item)
    try:
        pages = _parse_pages(opts.get("pages"), doc.page_count)
        for idx, pno in enumerate(pages):
            ctx["progress"](10 + 75 * idx / len(pages), f"Stamping page {pno}")
            page = doc[pno - 1]
            # Work in the visible (rotated) coordinate space so placement matches what users see
            vis = page.rect
            w = vis.width * scale_pct / 100.0
            h = w * img.height / img.width
            if h > vis.height - 2 * margin and position != "custom":
                h = max(1.0, vis.height - 2 * margin)
                w = h * img.width / img.height
            elif h > vis.height:
                h = max(1.0, vis.height)
                w = h * img.width / img.height
            x0, y0 = compute_xy(vis.width, vis.height, w, h, margin)
            rect = fitz.Rect(x0, y0, x0 + w, y0 + h)
            if page.rotation:
                rect = rect * page.derotation_matrix
            page.insert_image(rect, stream=stream, keep_proportion=True, overlay=True, rotate=0)
        name = f"{_safe_base(pdf_item['name'])}-stamped.pdf"
        path = _out_path(ctx, name)
        ctx["progress"](90, "Writing PDF")
        _save_pdf(doc, path)
    finally:
        doc.close()
    return _pdf_result(
        ctx,
        path,
        name,
        f'Inserted "{images[0]["name"]}" onto {len(pages)} page(s) ({position}, {scale_pct:g}% width, {round(opacity * 100)}% opacity).',
        {"stampedPages": pages, "position": position},
    )


def op_replace_pages_with_images(ctx):
    pdf_item = (_inputs(ctx, "pdf") or [None])[0]
    images = _inputs(ctx, "image")
    if pdf_item is None:
        raise ToolError("Select a base PDF file.", "NO_INPUT")
    if not images:
        raise ToolError("Select at least one replacement image.", "NO_INPUT")
    opts = ctx["options"]
    page_size = opts.get("pageSize", "match")
    margin = float(opts.get("margin", 0))

    doc = _open_pdf(pdf_item)
    try:
        total = doc.page_count
        pages = _parse_pages(opts.get("pages"), total, allow_empty_all=False)
        if len(images) == 1 and len(pages) > 1:
            assignments = [(p, images[0]) for p in pages]
        elif len(images) == len(pages):
            assignments = list(zip(pages, images))
        else:
            raise ToolError(
                f"Selected {len(pages)} page(s) but provided {len(images)} image(s). Provide one image per page, or a single image for all pages.",
                "MISMATCHED_INPUTS",
            )
        cache = {}
        # Replace from the last page backwards so earlier indices stay valid
        for idx, (pno, item) in enumerate(sorted(assignments, key=lambda a: a[0], reverse=True)):
            ctx["progress"](10 + 75 * idx / len(assignments), f"Replacing page {pno}")
            if item["path"] not in cache:
                cache[item["path"]] = _load_image(item)
            img, raw = cache[item["path"]]
            ref_rect = doc[pno - 1].rect
            _add_image_page(doc, img, raw, page_size, margin, index=pno - 1, reference_rect=ref_rect)
            doc.delete_page(pno)  # original page shifted one position forward
        name = f"{_safe_base(pdf_item['name'])}-pages-replaced.pdf"
        path = _out_path(ctx, name)
        ctx["progress"](90, "Writing PDF")
        _save_pdf(doc, path)
    finally:
        doc.close()
    return _pdf_result(ctx, path, name, f"Replaced {len(assignments)} page(s) with images.",
                       {"replacedPages": sorted(pages)})


def _recompress_embedded_images(src_path, tmp_path, max_dpi, quality, grayscale=False):
    """Rebuild PDF with embedded images downsampled to max_dpi and JPEG-encoded at quality."""
    doc = fitz.open(src_path)
    images_recompressed = 0
    try:
        seen = set()
        for pidx in range(doc.page_count):
            page = doc[pidx]
            for info in page.get_images(full=True):
                xref, smask = info[0], info[1]
                if xref in seen:
                    continue
                seen.add(xref)
                if smask:
                    continue
                try:
                    pix = fitz.Pixmap(doc, xref)
                except Exception:
                    continue
                if pix.width * pix.height < 10_000:
                    continue
                if pix.alpha:
                    continue
                if pix.n - pix.alpha >= 4:
                    pix = fitz.Pixmap(fitz.csRGB, pix)
                if pix.n not in (1, 3):
                    continue
                mode = "L" if (pix.n == 1 or grayscale) else "RGB"
                img = Image.frombytes("L" if pix.n == 1 else "RGB", (pix.width, pix.height), pix.samples)
                if grayscale and img.mode != "L":
                    img = img.convert("L")

                rects = page.get_image_rects(xref)
                if rects:
                    disp_w_in = max(r.width for r in rects) / 72.0
                    eff_dpi = img.width / max(disp_w_in, 0.01)
                    if eff_dpi > max_dpi:
                        scale = max_dpi / eff_dpi
                        new_size = (max(1, int(img.width * scale)), max(1, int(img.height * scale)))
                        img = img.resize(new_size, Image.LANCZOS)
                elif img.width > max_dpi * 8:
                    scale = (max_dpi * 8) / img.width
                    img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))), Image.LANCZOS)

                buf = io.BytesIO()
                img.save(buf, format="JPEG", quality=quality, optimize=True)
                new_bytes = buf.getvalue()
                try:
                    old_len = len(doc.xref_stream_raw(xref) or b"")
                except Exception:
                    old_len = 0
                if old_len and len(new_bytes) >= old_len:
                    continue
                page.replace_image(xref, stream=new_bytes)
                images_recompressed += 1

        doc.set_metadata({})
        try:
            doc.del_xml_metadata()
        except Exception:
            pass
        doc.save(
            tmp_path,
            garbage=4,
            deflate=True,
            deflate_images=True,
            deflate_fonts=True,
            clean=True,
            use_objstms=1,
        )
    finally:
        doc.close()
    return os.path.getsize(tmp_path), images_recompressed


def _rasterize_pdf_to_size(src_path, tmp_path, dpi, quality, grayscale=False):
    """Fallback for heavy vector/inline-stream PDFs when embedded image pass alone exceeds target."""
    src = fitz.open(src_path)
    out = fitz.open()
    try:
        for pidx in range(src.page_count):
            page = src[pidx]
            rect = page.rect
            pix = page.get_pixmap(dpi=dpi, alpha=False, colorspace=fitz.csGRAY if grayscale else fitz.csRGB)
            img = Image.frombytes("L" if grayscale else "RGB", (pix.width, pix.height), pix.samples)
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=quality, optimize=True)
            new_page = out.new_page(width=rect.width, height=rect.height)
            new_page.insert_image(new_page.rect, stream=buf.getvalue())
        out.save(tmp_path, garbage=4, deflate=True, clean=True, use_objstms=1)
    finally:
        out.close()
        src.close()
    return os.path.getsize(tmp_path)


def op_compress_pdf(ctx):
    item = _inputs(ctx)[0]
    opts = ctx["options"]

    raw_target = opts.get("targetSize")
    unit = str(opts.get("targetUnit") or "KB").upper()
    if unit not in ("KB", "MB"):
        raise ToolError('targetUnit must be "KB" or "MB".', "INVALID_OPTION")
    try:
        target_val = float(raw_target)
    except (TypeError, ValueError):
        raise ToolError("Enter a valid positive target file size.", "INVALID_OPTION")
    if not (target_val > 0) or target_val != target_val or target_val == float("inf"):
        raise ToolError("Target file size must be a positive number greater than 0.", "INVALID_OPTION")

    multiplier = 1024 if unit == "KB" else 1024 * 1024
    target_bytes = int(round(target_val * multiplier))
    requested_label = f"{target_val:g} {unit}"
    original_size = os.path.getsize(item["path"])

    # Validate readable PDF upfront
    check_doc = _open_pdf(item)
    page_count = check_doc.page_count
    check_doc.close()

    name = f"{_safe_base(item['name'])}-compressed.pdf"
    out_path = _out_path(ctx, name)
    cand_path = out_path + ".cand.pdf"
    best_path = out_path + ".best.pdf"

    best_size = original_size
    best_strategy = "original"
    best_images = 0

    def _keep_if_better(path_to_check, size_bytes, strategy, img_count=0):
        nonlocal best_size, best_strategy, best_images
        if size_bytes < best_size:
            best_size = size_bytes
            best_strategy = strategy
            best_images = img_count
            with open(path_to_check, "rb") as s, open(best_path, "wb") as d:
                d.write(s.read())

    try:
        # Start with original as baseline
        with open(item["path"], "rb") as s, open(best_path, "wb") as d:
            d.write(s.read())

        # Pass 1: Lossless structural & stream compaction
        ctx["progress"](15, "Running lossless object-stream compaction")
        doc = fitz.open(item["path"])
        try:
            doc.save(
                cand_path,
                garbage=4,
                deflate=True,
                deflate_images=True,
                deflate_fonts=True,
                clean=True,
                use_objstms=1,
            )
        finally:
            doc.close()
        lossless_size = os.path.getsize(cand_path)
        _keep_if_better(cand_path, lossless_size, "lossless-streams", 0)

        if original_size <= target_bytes:
            strategy = "already-under-target"
            final_size = best_size
            target_met = True
            note = f"Original file was already under the requested {requested_label}."
        elif best_size <= target_bytes:
            strategy = best_strategy
            final_size = best_size
            target_met = True
            note = "Reached target size using lossless stream compression."
        else:
            # Pass 2: Adaptive embedded-image recompression ladder (highest quality -> strongest)
            # Ordered from highest fidelity (index 0) to strongest compression (last index)
            image_ladder = [
                (220, 86, False),
                (170, 76, False),
                (135, 66, False),
                (110, 56, False),
                (90, 46, False),
                (72, 36, False),
                (56, 28, False),
                (42, 20, True),
            ]

            # Binary search for the highest-quality ladder step that fits <= target_bytes
            ctx["progress"](30, f"Optimizing embedded images toward {requested_label}")
            lo, hi = 0, len(image_ladder) - 1
            hit_idx = None
            hit_bytes = None
            hit_imgs = 0
            hit_data = None

            step_num = 0
            while lo <= hi:
                mid = (lo + hi) // 2
                step_num += 1
                dpi, qual, gray = image_ladder[mid]
                ctx["progress"](
                    min(72, 30 + step_num * 10),
                    f"Testing adaptive pass ({dpi} DPI, quality {qual}%)",
                )
                sz, img_cnt = _recompress_embedded_images(item["path"], cand_path, dpi, qual, grayscale=gray)
                _keep_if_better(cand_path, sz, f"adaptive-images-{dpi}dpi-q{qual}", img_cnt)
                if sz <= target_bytes:
                    hit_idx = mid
                    hit_bytes = sz
                    hit_imgs = img_cnt
                    with open(cand_path, "rb") as fh:
                        hit_data = fh.read()
                    # Try higher quality (lower index) to stay as close to target without over-degrading
                    hi = mid - 1
                else:
                    lo = mid + 1

            if hit_idx is not None and hit_data is not None:
                with open(best_path, "wb") as fh:
                    fh.write(hit_data)
                best_size = hit_bytes
                best_strategy = f"adaptive-images-{image_ladder[hit_idx][0]}dpi-q{image_ladder[hit_idx][1]}"
                best_images = hit_imgs

            # Pass 3: If still above target, try adaptive page rasterization for vector-heavy PDFs
            if best_size > target_bytes and page_count <= 40:
                raster_ladder = [
                    (110, 58, False),
                    (85, 44, False),
                    (65, 32, False),
                    (48, 22, True),
                    (36, 16, True),
                ]
                for r_idx, (dpi, qual, gray) in enumerate(raster_ladder):
                    ctx["progress"](
                        75 + int(20 * (r_idx + 1) / len(raster_ladder)),
                        f"Deep compression pass ({dpi} DPI, q{qual}%)",
                    )
                    sz = _rasterize_pdf_to_size(item["path"], cand_path, dpi, qual, grayscale=gray)
                    _keep_if_better(cand_path, sz, f"adaptive-raster-{dpi}dpi-q{qual}", page_count)
                    if sz <= target_bytes:
                        break

            final_size = best_size
            strategy = best_strategy
            target_met = final_size <= target_bytes
            if target_met:
                note = f"Compressed to meet requested target of {requested_label}."
            else:
                achieved_kb = final_size / 1024.0
                note = (
                    f"Requested {requested_label} is below the minimum readable size for this PDF. "
                    f"Delivered the smallest valid output achievable ({achieved_kb:.1f} KB)."
                )

        with open(best_path, "rb") as s, open(out_path, "wb") as d:
            d.write(s.read())
    finally:
        for tmp in (cand_path, best_path):
            try:
                if os.path.exists(tmp):
                    os.remove(tmp)
            except OSError:
                pass

    reduction_pct = round(((original_size - final_size) / original_size) * 100.0, 1) if original_size > 0 else 0.0
    summary = (
        f"Reduced by {reduction_pct}% toward {requested_label} target."
        if target_met and reduction_pct > 0
        else note
    )

    return _pdf_result(
        ctx,
        out_path,
        name,
        summary,
        {
            "originalSize": original_size,
            "requestedSize": target_bytes,
            "requestedLabel": requested_label,
            "compressedSize": final_size,
            "reductionPercent": max(0.0, reduction_pct),
            "targetMet": target_met,
            "strategy": strategy,
            "imagesRecompressed": best_images,
            "note": note,
        },
    )


def op_strip_pdf_metadata(ctx):
    item = _inputs(ctx)[0]
    doc = _open_pdf(item)
    try:
        before = dict(doc.metadata or {})
        ctx["progress"](40, "Clearing document & XMP metadata")
        doc.set_metadata({})
        try:
            doc.del_xml_metadata()
        except Exception:
            pass
        name = f"{_safe_base(item['name'])}-sanitized.pdf"
        path = _out_path(ctx, name)
        ctx["progress"](85, "Writing sanitized PDF")
        _save_pdf(doc, path)
    finally:
        doc.close()
    cleared_fields = [k for k, v in before.items() if v]
    return _pdf_result(
        ctx,
        path,
        name,
        f"Stripped {len(cleared_fields)} metadata field(s) and XMP streams.",
        {"clearedFields": cleared_fields},
    )


OPERATIONS = {
    "pdf-preview": op_pdf_preview,
    "jpg-to-pdf": op_jpg_to_pdf,
    "pdf-to-jpg": op_pdf_to_jpg,
    "merge-pdf": op_merge_pdf,
    "split-pdf": op_split_pdf,
    "remove-pdf-pages": op_delete_pages,
    "reorder-pdf-pages": op_reorder_pages,
    "rotate-pdf-pages": op_rotate_pages,
    "add-images-to-pdf": op_add_images_to_pdf,
    "insert-images-into-pdf": op_insert_images_into_pages,
    "replace-pages-with-images": op_replace_pages_with_images,
    "compress-pdf": op_compress_pdf,
    "pdf-metadata-inspector": op_strip_pdf_metadata,
}
