from __future__ import annotations

import base64
import hashlib
import io
import math
from collections import Counter
import re
from typing import Any

import pdfplumber
import pikepdf
from PIL import Image, ImageDraw
from reportlab.lib import colors
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfgen import canvas

from app.models.schemas import (
    BBox,
    FidelityWarning,
    NativeEditRequest,
    NativeImageReplaceOp,
    NativeParagraphReplaceOp,
    NativeTextReplaceOp,
    PdfMutationResponse,
    TrueRedactOp,
)
from app.services.extractor import color_tuple_to_hex
from app.services.geometry import page_box, require_unrotated
from app.services.validator import PdfEngineError, validate_upload_bytes

Matrix = tuple[float, float, float, float, float, float]
IDENTITY: Matrix = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
_SUBSET_RE = re.compile(r"^[A-Z]{6}\+")


def _mat_mul(m1: Matrix, m2: Matrix) -> Matrix:
    """PDF row-vector matrix composition: apply m1 first, then m2."""
    a1, b1, c1, d1, e1, f1 = m1
    a2, b2, c2, d2, e2, f2 = m2
    return (
        a1 * a2 + b1 * c2,
        a1 * b2 + b1 * d2,
        c1 * a2 + d1 * c2,
        c1 * b2 + d1 * d2,
        e1 * a2 + f1 * c2 + e2,
        e1 * b2 + f1 * d2 + f2,
    )


def _apply_mat(m: Matrix, x: float, y: float) -> tuple[float, float]:
    a, b, c, d, e, f = m
    return (a * x + c * y + e, b * x + d * y + f)


def _bbox_intersects(a: tuple[float, float, float, float], b: BBox, tol: float = 2.0) -> bool:
    ax0, ay0, ax1, ay1 = a
    return not (
        ax1 < b.x0 - tol
        or ax0 > b.x1 + tol
        or ay1 < b.y0 - tol
        or ay0 > b.y1 + tol
    )


def _hex_to_rgb01(hex_str: str) -> tuple[float, float, float]:
    h = (hex_str or "#000000").lstrip("#")
    if len(h) != 6:
        return (0.0, 0.0, 0.0)
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def _hex_to_rgb255(hex_str: str) -> tuple[int, int, int]:
    h = (hex_str or "#000000").lstrip("#")
    if len(h) != 6:
        return (0, 0, 0)
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def resolve_reportlab_font(
    font_name: str | None,
    is_bold: bool = False,
    is_italic: bool = False,
    is_subset: bool = False,
    page: int = 1,
    warnings: list[FidelityWarning] | None = None,
    descriptor_flags: int | None = None,
) -> str:
    raw = font_name or "Helvetica"
    clean = _SUBSET_RE.sub("", raw)
    lower = clean.lower()

    bold = is_bold or any(k in lower for k in ("bold", "black", "heavy", "semibold", "demi", "cmbx", "lmroman10-bold"))
    italic = is_italic or any(k in lower for k in ("italic", "oblique", "slant", "cmti", "cmsl", "cmbxti"))

    # FontDescriptor /Flags: bit1 = fixed pitch, bit2 = serif. Authoritative when the PDF provides it.
    flag_mono = bool(descriptor_flags and descriptor_flags & 1)
    flag_serif = bool(descriptor_flags and descriptor_flags & 2)
    name_serif = any(
        k in lower
        for k in ("times", "serif", "georgia", "garamond", "palatino", "minion", "cambria", "charter", "book",
                  "cmr", "cmbx", "cmti", "cmsl", "lmroman", "lmr", "latinmodern", "nimbusrom")
    ) and "sans" not in lower

    if "courier" in lower or "mono" in lower or "consolas" in lower or flag_mono:
        base = "Courier"
        resolved = (
            "Courier-BoldOblique" if (bold and italic)
            else "Courier-Bold" if bold
            else "Courier-Oblique" if italic
            else "Courier"
        )
    elif name_serif or flag_serif:
        base = "Times"
        resolved = (
            "Times-BoldItalic" if (bold and italic)
            else "Times-Bold" if bold
            else "Times-Italic" if italic
            else "Times-Roman"
        )
    else:
        base = "Helvetica"
        resolved = (
            "Helvetica-BoldOblique" if (bold and italic)
            else "Helvetica-Bold" if bold
            else "Helvetica-Oblique" if italic
            else "Helvetica"
        )

    base14_exact = clean in {
        "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique",
        "Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic",
        "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique",
    }
    if warnings is not None and (is_subset or (font_name and not base14_exact)):
        warnings.append(
            FidelityWarning(
                code="FONT_SUBSTITUTED",
                message=f"Font '{raw}' could not be reused verbatim (subsetted or custom); substituted metric-compatible '{resolved}'.",
                page=page,
                severity="info",
            )
        )
    return resolved


def _page_font_flags(page: pikepdf.Page) -> dict[str, int]:
    """Map base-font name (as pdfplumber reports it) -> FontDescriptor flags for one page."""
    out: dict[str, int] = {}
    try:
        fonts = page.Resources.get("/Font")
        if fonts is None:
            return out
        for _, f in fonts.items():
            base = str(f.get("/BaseFont", "")).lstrip("/")
            desc = f.get("/FontDescriptor")
            if desc is None and "/DescendantFonts" in f:
                desc = f.DescendantFonts[0].get("/FontDescriptor")
            if base and desc is not None and "/Flags" in desc:
                out[base] = int(desc.Flags)
    except Exception:
        pass
    return out


def _free_right_edge(chars: list[dict[str, Any]], bbox: BBox, page_w: float) -> float:
    """x where the next visible character on the same line begins (minus a small gap)."""
    xs = [
        float(c["x0"])
        for c in chars
        if str(c.get("text", "")).strip()
        and float(c["x0"]) >= bbox.x1 - 0.5
        and float(c["top"]) < bbox.y1
        and float(c["bottom"]) > bbox.y0
    ]
    return (min(xs) - 3.0) if xs else page_w - 10.0


def _handle_links(page: pikepdf.Page, ops: list, page_h: float, mx0: float, my0: float, pno: int,
                  warnings: list[FidelityWarning]) -> None:
    """Hyperlinks live outside the content stream. Redaction must drop a link under it (its URL would leak);
    a text replacement keeps the old target, so tell the user."""
    annots = page.obj.get("/Annots")
    if annots is None:
        return
    keep, dropped_for_text = [], 0
    for a in annots:
        try:
            if a.get("/Subtype") != pikepdf.Name("/Link"):
                keep.append(a)
                continue
            r = [float(v) for v in a.Rect]
            box = (min(r[0], r[2]) - mx0, page_h - (max(r[1], r[3]) - my0), max(r[0], r[2]) - mx0, page_h - (min(r[1], r[3]) - my0))
            hit = [op for op in ops if _bbox_intersects(box, op.bbox, tol=0.5)]
            if any(isinstance(op, TrueRedactOp) for op in hit):
                continue  # drop: the link target would otherwise survive the redaction
            if hit:
                dropped_for_text += 1
            keep.append(a)
        except Exception:
            keep.append(a)
    if len(keep) != len(annots):
        page.obj["/Annots"] = pikepdf.Array(keep)
    if dropped_for_text:
        warnings.append(FidelityWarning(
            code="LINK_NOT_UPDATED",
            message="The edited text is a clickable link. The link still points to its original address.",
            page=pno, severity="warning"))


def _verify_edits(raw: bytes, page_chars: dict[int, list[dict[str, Any]]], ops_by_page: dict[int, list],
                  warnings: list[FidelityWarning]) -> None:
    """Re-read the saved file and confirm that text under redactions is really gone and nothing else vanished."""
    with pdfplumber.open(io.BytesIO(raw)) as doc:
        for pno, ops in ops_by_page.items():
            boxes = [op.bbox for op in ops]

            def inside(c: dict[str, Any], tol: float = 1.5) -> bool:
                cx, cy = (float(c["x0"]) + float(c["x1"])) / 2, (float(c["top"]) + float(c["bottom"])) / 2
                return any(b.x0 - tol <= cx <= b.x1 + tol and b.y0 - tol <= cy <= b.y1 + tol for b in boxes)

            out_chars = [c for c in doc.pages[pno - 1].chars if str(c.get("text", "")).strip()]
            allowed = Counter(
                ch for op in ops for ch in (getattr(op, "new_text", "") or getattr(op, "label", "") or "") if ch.strip()
            )
            left = Counter(c["text"] for c in out_chars if inside(c)) - allowed
            if sum(left.values()):
                has_redact = any(isinstance(op, TrueRedactOp) for op in ops)
                warnings.append(FidelityWarning(
                    code="TEXT_STILL_PRESENT" if has_redact else "ORIGINAL_TEXT_REMAINS",
                    message=(
                        f"{sum(left.values())} character(s) under the edited area are still in the file "
                        "(for example text inside an embedded form). Do not rely on this redaction for sensitive data."
                        if has_redact else
                        f"{sum(left.values())} character(s) of the original text may still show under the edit."
                    ),
                    page=pno, severity="error" if has_redact else "warning"))

            before = Counter(c["text"] for c in page_chars.get(pno, []) if str(c.get("text", "")).strip() and not inside(c))
            after = Counter(c["text"] for c in out_chars if not inside(c))
            lost = sum((before - after).values())
            if lost:
                warnings.append(FidelityWarning(
                    code="NEIGHBOUR_TEXT_REMOVED",
                    message=f"{lost} character(s) outside the edited area were removed too, because they share a text run with it. Check this page and undo if needed.",
                    page=pno, severity="warning"))


def _fit_replacement(
    text: str, font: str, size: float, avail: float, bbox: BBox, chars: list[dict[str, Any]],
    page_h: float, pno: int, warnings: list[FidelityWarning],
) -> tuple[list[str], float]:
    """Pick the largest font size (down to 55%) at which the text fits without touching other text:
    one line if it fits the free width, extra lines only where the space below is empty."""
    if avail <= 0 or pdfmetrics.stringWidth(text, font, size) <= avail:
        return [text], size
    below = [
        float(c["top"]) for c in chars
        if str(c.get("text", "")).strip()
        and float(c["top"]) > bbox.y1 - bbox.height * 0.4
        and float(c["x1"]) > bbox.x0 and float(c["x0"]) < bbox.x0 + avail
        and float(c["top"]) > bbox.y0 + bbox.height * 0.6
    ]
    room = (min(below) if below else page_h - 8.0) - bbox.y1  # empty height under this line
    for step in range(0, 10):  # 100% .. 55%
        s = round(size * (1.0 - 0.05 * step), 2)
        lines = _wrap_paragraph(text, font, s, avail)
        if len(lines) <= 1 + int(max(0.0, room) // (s * 1.2)):
            if len(lines) > 1:
                warnings.append(FidelityWarning(
                    code="TEXT_WRAPPED", message="The new text is longer than the line, so it continues on the empty space below.",
                    page=pno, severity="info"))
            return lines, s
    raise PdfEngineError(
        "TEXT_TOO_LONG",
        "That text is too long to fit here without covering other text. Shorten it, or select the whole paragraph and use Paragraph mode.",
        422,
    )


def _extract_op_text(operands: list[Any], op_name: str) -> str:
    try:
        if op_name in ("Tj", "'"):
            return bytes(operands[0]).decode("latin-1", errors="ignore")
        if op_name == '"':
            return bytes(operands[2]).decode("latin-1", errors="ignore")
        if op_name == "TJ":
            chunks: list[str] = []
            for item in operands[0]:
                if isinstance(item, (pikepdf.String, bytes)):
                    chunks.append(bytes(item).decode("latin-1", errors="ignore"))
            return "".join(chunks)
    except Exception:
        return ""
    return ""


def _strip_content_stream_regions(
    pdf: pikepdf.Pdf,
    page: pikepdf.Page,
    removal_boxes: list[tuple[BBox, bool]],  # (box, generous) — generous=True for redactions
    page_w: float,
    page_h: float,
    mx0: float,
    my0: float,
    source: Any = None,
    ctm0: Matrix = IDENTITY,
    depth: int = 0,
) -> int:
    """Parse PDF content stream with real CTM + Text Matrix tracking and excise intersecting text operators.
    Recurses into Form XObjects (an earlier edit's overlay lives in one), on a private copy of each form."""
    if not removal_boxes:
        return 0

    source = page if source is None else source
    instructions = list(pikepdf.parse_content_stream(source))
    new_instructions: list[tuple[list[Any], pikepdf.Operator]] = []

    ctm: Matrix = ctm0
    ctm_stack: list[Matrix] = []
    tm: Matrix = IDENTITY
    tlm: Matrix = IDENTITY
    font_size: float = 12.0
    leading: float = 0.0
    removed_count = 0

    for operands, operator in instructions:
        op_name = str(operator)

        if op_name == "q":
            ctm_stack.append(ctm)
            new_instructions.append((operands, operator))
            continue
        if op_name == "Q":
            ctm = ctm_stack.pop() if ctm_stack else ctm0
            new_instructions.append((operands, operator))
            continue
        if op_name == "cm" and len(operands) == 6:
            m = tuple(float(v) for v in operands)
            ctm = _mat_mul(m, ctm)
            new_instructions.append((operands, operator))
            continue
        if op_name == "Do" and len(operands) == 1 and depth < 4:
            try:
                res = source.get("/Resources", page.get("/Resources"))
                xobjs = res["/XObject"]
                form = xobjs[str(operands[0])]
                if form.get("/Subtype") == pikepdf.Name("/Form"):
                    clone = pdf.make_stream(form.read_bytes())
                    for k, v in form.items():
                        if k not in ("/Length", "/Filter", "/DecodeParms"):
                            clone[k] = v
                    fm = tuple(float(v) for v in form.get("/Matrix", [1, 0, 0, 1, 0, 0]))
                    n = _strip_content_stream_regions(
                        pdf, page, removal_boxes, page_w, page_h, mx0, my0,
                        source=clone, ctm0=_mat_mul(fm, ctm), depth=depth + 1,
                    )
                    if n:
                        xobjs[str(operands[0])] = clone
                        removed_count += n
            except Exception:
                pass  # unreadable form: leave it; the post-edit check reports anything that survives
            new_instructions.append((operands, operator))
            continue
        if op_name == "BT":
            tm = IDENTITY
            tlm = IDENTITY
            new_instructions.append((operands, operator))
            continue
        if op_name == "ET":
            new_instructions.append((operands, operator))
            continue
        if op_name == "Tf" and len(operands) >= 2:
            font_size = abs(float(operands[1])) or 12.0
            new_instructions.append((operands, operator))
            continue
        if op_name == "TL" and len(operands) >= 1:
            leading = float(operands[0])
            new_instructions.append((operands, operator))
            continue
        if op_name == "Tm" and len(operands) == 6:
            tm = tuple(float(v) for v in operands)
            tlm = tm
            new_instructions.append((operands, operator))
            continue
        if op_name in ("Td", "TD") and len(operands) == 2:
            tx, ty = float(operands[0]), float(operands[1])
            if op_name == "TD":
                leading = -ty
            tlm = _mat_mul((1.0, 0.0, 0.0, 1.0, tx, ty), tlm)
            tm = tlm
            new_instructions.append((operands, operator))
            continue
        if op_name == "T*":
            tlm = _mat_mul((1.0, 0.0, 0.0, 1.0, 0.0, -leading), tlm)
            tm = tlm
            new_instructions.append((operands, operator))
            continue

        if op_name in ("Tj", "TJ", "'", '"'):
            if op_name in ("'", '"'):
                tlm = _mat_mul((1.0, 0.0, 0.0, 1.0, 0.0, -leading), tlm)
                tm = tlm

            combined = _mat_mul(tm, ctm)
            ux, uy = _apply_mat(combined, 0.0, 0.0)
            scale_y = math.hypot(combined[2], combined[3]) or 1.0
            scale_x = math.hypot(combined[0], combined[1]) or 1.0
            eff_size = max(4.0, font_size * scale_y)

            text_str = _extract_op_text(operands, op_name)
            # Helvetica metrics are a much closer proxy than a flat per-char constant (wide caps, narrow "i").
            est_w = max(
                eff_size * 0.5,
                pdfmetrics.stringWidth(text_str, "Helvetica", eff_size) * (scale_x / max(scale_y, 0.01)),
            )

            # Convert PDF user-space bottom-left -> top-left page coords
            run_x0 = ux - mx0
            run_x1 = run_x0 + est_w
            baseline_top = page_h - (uy - my0)
            run_y0 = baseline_top - eff_size * 0.90
            run_y1 = baseline_top + eff_size * 0.25

            line_cy = baseline_top - eff_size * 0.3

            def _hits(box: BBox, generous: bool) -> bool:
                if generous:
                    return _bbox_intersects((run_x0, run_y0, run_x1, run_y1), box, tol=2.5)
                return _bbox_intersects((run_x0, line_cy, run_x1, line_cy), box, tol=2.5) and (
                    box.y0 - 1.5 <= line_cy <= box.y1 + 1.5
                )

            hit = any(_hits(box, generous) for box, generous in removal_boxes)
            advance = est_w / max(scale_x, 0.01)
            if hit:
                removed_count += 1
                if op_name in ("'", '"'):
                    # Preserve line movement without rendering text
                    new_instructions.append(([], pikepdf.Operator("T*")))
                else:
                    # Replace the run with a pure kerning move so later runs keep their position.
                    # shortcut: width is estimated (no font metrics), upgrade to real glyph widths.
                    shift = -advance / max(font_size, 0.01) * 1000.0
                    new_instructions.append(([pikepdf.Array([shift])], pikepdf.Operator("TJ")))
                tm = _mat_mul((1.0, 0.0, 0.0, 1.0, advance, 0.0), tm)
                continue

            # Advance text matrix horizontally for subsequent Tj in the same BT block
            tm = _mat_mul((1.0, 0.0, 0.0, 1.0, advance, 0.0), tm)
            new_instructions.append((operands, operator))
            continue

        new_instructions.append((operands, operator))

    if removed_count > 0:
        data = pikepdf.unparse_content_stream(new_instructions)
        if source is page:
            page.Contents = pdf.make_stream(data)
        else:
            source.write(data)
    return removed_count


def _scrub_redacted_images(
    pdf: pikepdf.Pdf,
    page: pikepdf.Page,
    page_images_meta: list[dict[str, Any]],
    redactions: list[TrueRedactOp],
) -> None:
    """Permanently destroy intersecting raster pixels inside Image XObjects under a redaction box."""
    if not redactions or not page_images_meta:
        return
    resources = page.get("/Resources")
    if resources is None or "/XObject" not in resources:
        return
    xobjects = resources["/XObject"]

    for img_meta in page_images_meta:
        img_box = BBox(
            x0=float(img_meta.get("x0", 0)),
            y0=float(img_meta.get("top", 0)),
            x1=float(img_meta.get("x1", 0)),
            y1=float(img_meta.get("bottom", 0)),
        )
        hitting = [r for r in redactions if _bbox_intersects((img_box.x0, img_box.y0, img_box.x1, img_box.y1), r.bbox, tol=0.5)]
        if not hitting:
            continue

        name = img_meta.get("name")
        xobj_key = f"/{name}" if name and not str(name).startswith("/") else name
        if not xobj_key or xobj_key not in xobjects:
            continue
        raw_xobj = xobjects[xobj_key]
        if raw_xobj.get("/Subtype") != pikepdf.Name("/Image"):
            continue
        try:
            pdf_img = pikepdf.PdfImage(raw_xobj)
            pil_img = pdf_img.as_pil_image().convert("RGB")
            iw, ih = pil_img.size
            draw = ImageDraw.Draw(pil_img)
            bw = max(1e-3, img_box.width)
            bh = max(1e-3, img_box.height)
            for red in hitting:
                ix0 = max(0, int(((red.bbox.x0 - img_box.x0) / bw) * iw))
                iy0 = max(0, int(((red.bbox.y0 - img_box.y0) / bh) * ih))
                ix1 = min(iw, int(((red.bbox.x1 - img_box.x0) / bw) * iw))
                iy1 = min(ih, int(((red.bbox.y1 - img_box.y0) / bh) * ih))
                if ix1 > ix0 and iy1 > iy0:
                    draw.rectangle([ix0, iy0, ix1, iy1], fill=_hex_to_rgb255(red.fill_color_hex))

            jpeg_buf = io.BytesIO()
            pil_img.save(jpeg_buf, format="JPEG", quality=92)
            new_stream = pdf.make_stream(
                jpeg_buf.getvalue(),
                Type=pikepdf.Name("/XObject"),
                Subtype=pikepdf.Name("/Image"),
                Width=iw,
                Height=ih,
                ColorSpace=pikepdf.Name("/DeviceRGB"),
                BitsPerComponent=8,
                Filter=pikepdf.Name("/DCTDecode"),
            )
            xobjects[xobj_key] = new_stream
        except Exception:
            continue


def _wrap_paragraph(text: str, font_name: str, font_size: float, max_width: float) -> list[str]:
    lines: list[str] = []
    for raw_para in text.splitlines() or [""]:
        words = raw_para.split()
        if not words:
            lines.append("")
            continue
        limit = max(24.0, max_width)

        def break_long(word: str) -> list[str]:
            parts, cur_part = [], ""
            for ch in word:
                if cur_part and pdfmetrics.stringWidth(cur_part + ch, font_name, font_size) > limit:
                    parts.append(cur_part)
                    cur_part = ch
                else:
                    cur_part += ch
            return parts + [cur_part]

        pieces = [w for word in words for w in break_long(word)] if any(
            pdfmetrics.stringWidth(w, font_name, font_size) > limit for w in words
        ) else words
        cur = pieces[0]
        for word in pieces[1:]:
            candidate = f"{cur} {word}"
            if pdfmetrics.stringWidth(candidate, font_name, font_size) <= limit:
                cur = candidate
            else:
                lines.append(cur)
                cur = word
        lines.append(cur)
    return lines


def _sample_style_from_chars(chars: list[dict[str, Any]], bbox: BBox) -> tuple[str | None, float, str, bool]:
    matched = [
        c for c in chars
        if _bbox_intersects((float(c["x0"]), float(c["top"]), float(c["x1"]), float(c["bottom"])), bbox, tol=2.0)
        and str(c.get("text", "")).strip()
    ]
    if not matched:
        return None, 11.0, "#111827", False
    sample = matched[0]
    raw_font = str(sample.get("fontname") or "Helvetica")
    is_subset = bool(_SUBSET_RE.match(raw_font))
    size = float(sample.get("size") or 11.0)
    color = color_tuple_to_hex(sample.get("non_stroking_color"))
    return raw_font, size, color, is_subset


def apply_native_edits(pdf_bytes: bytes, req: NativeEditRequest) -> PdfMutationResponse:
    validate_upload_bytes(pdf_bytes)
    warnings: list[FidelityWarning] = []

    # Pre-read original styles and image coordinates via pdfplumber
    page_chars: dict[int, list[dict[str, Any]]] = {}
    page_images: dict[int, list[dict[str, Any]]] = {}
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as plumber_doc:
        total_pages = len(plumber_doc.pages)
        ops_pages = {op.page for op in req.operations}
        for pno in ops_pages:
            if pno < 1 or pno > total_pages:
                raise PdfEngineError("PAGE_OUT_OF_RANGE", f"Page {pno} out of range (1..{total_pages}).", 400)
            p = plumber_doc.pages[pno - 1]
            page_chars[pno] = list(p.chars)
            page_images[pno] = list(p.images)

    ops_by_page: dict[int, list] = {}
    for op in req.operations:
        ops_by_page.setdefault(op.page, []).append(op)
        new_text = getattr(op, "new_text", "") or ""
        if any(ord(ch) > 255 for ch in new_text):
            warnings.append(
                FidelityWarning(
                    code="UNSUPPORTED_GLYPHS",
                    message="Replacement text contains characters outside Latin-1 that the built-in PDF fonts cannot draw; they may render as blanks.",
                    page=op.page,
                    severity="warning",
                )
            )

    with pikepdf.open(io.BytesIO(pdf_bytes)) as pdf:
        for pno, page_ops in ops_by_page.items():
            page = pdf.pages[pno - 1]
            mx0, my0, mx1, my1 = page_box(page)
            require_unrotated(page, pno)
            page_w, page_h = mx1 - mx0, my1 - my0

            # 1. Strip text operators from PDF content stream for text/paragraph/redaction ops
            removal_boxes: list[tuple[BBox, bool]] = [
                (op.bbox, isinstance(op, TrueRedactOp))
                for op in page_ops
                if isinstance(op, (NativeTextReplaceOp, NativeParagraphReplaceOp, TrueRedactOp))
            ]
            _strip_content_stream_regions(pdf, page, removal_boxes, page_w, page_h, mx0, my0)
            _handle_links(page, page_ops, page_h, mx0, my0, pno, warnings)

            # 2. Permanently scrub raster pixels under redactions
            redactions = [op for op in page_ops if isinstance(op, TrueRedactOp)]
            _scrub_redacted_images(pdf, page, page_images.get(pno, []), redactions)

            # 3. Synthesize clean vector reconstruction stream via ReportLab and merge into page
            overlay_buf = io.BytesIO()
            c = canvas.Canvas(overlay_buf, pagesize=(page_w, page_h))
            drew_anything = False

            font_flags = _page_font_flags(page)
            for op in page_ops:
                if isinstance(op, NativeTextReplaceOp):
                    orig_font, orig_size, orig_color, is_subset = _sample_style_from_chars(
                        page_chars.get(pno, []), op.bbox
                    )
                    font_src = op.font_name or (orig_font if op.preserve_style else "Helvetica")
                    font_sz = op.font_size or (orig_size if op.preserve_style else 11.0)
                    color_hex = op.color_hex or (orig_color if op.preserve_style else "#111827")
                    rl_font = resolve_reportlab_font(
                        font_src,
                        is_subset=is_subset,
                        page=pno,
                        warnings=warnings,
                        descriptor_flags=font_flags.get(font_src or ""),
                    )
                    # Fit the new text into the free space before the next item on the line,
                    # so a longer replacement can't collide with its neighbours.
                    chars = page_chars.get(pno, [])
                    avail = _free_right_edge(chars, op.bbox, page_w) - op.bbox.x0
                    lines, font_sz = _fit_replacement(
                        op.new_text, rl_font, font_sz, avail, op.bbox, chars, page_h, pno, warnings
                    )
                    c.setFont(rl_font, font_sz)
                    c.setFillColor(colors.HexColor(color_hex))
                    baseline_y = (page_h - op.bbox.y1) + font_sz * 0.22
                    for i, line in enumerate(lines):
                        c.drawString(op.bbox.x0, baseline_y - i * font_sz * 1.2, line)
                    drew_anything = True

                elif isinstance(op, NativeParagraphReplaceOp):
                    orig_font, orig_size, orig_color, is_subset = _sample_style_from_chars(
                        page_chars.get(pno, []), op.bbox
                    )
                    rl_font = resolve_reportlab_font(
                        op.font_name or orig_font, is_subset=is_subset, page=pno, warnings=warnings
                    )
                    font_sz = op.font_size or orig_size
                    color_hex = op.color_hex or orig_color
                    c.setFont(rl_font, font_sz)
                    c.setFillColor(colors.HexColor(color_hex))

                    wrapped = _wrap_paragraph(op.new_text, rl_font, font_sz, op.bbox.width)
                    step = font_sz * op.line_height
                    cur_y = (page_h - op.bbox.y0) - font_sz * 0.88
                    for line in wrapped:
                        if op.align == "center":
                            c.drawCentredString(op.bbox.x0 + op.bbox.width / 2.0, cur_y, line)
                        elif op.align == "right":
                            c.drawRightString(op.bbox.x1, cur_y, line)
                        else:
                            c.drawString(op.bbox.x0, cur_y, line)
                        cur_y -= step
                    drew_anything = True

                elif isinstance(op, TrueRedactOp):
                    c.setFillColor(colors.HexColor(op.fill_color_hex))
                    c.setStrokeColor(colors.HexColor(op.fill_color_hex))
                    rx = op.bbox.x0
                    ry = page_h - op.bbox.y1
                    rw = max(1.0, op.bbox.width)
                    rh = max(1.0, op.bbox.height)
                    c.rect(rx, ry, rw, rh, stroke=0, fill=1)
                    if op.label:
                        c.setFillColor(colors.white)
                        lbl_size = max(6.0, min(10.0, rh * 0.65))
                        c.setFont("Helvetica-Bold", lbl_size)
                        c.drawCentredString(rx + rw / 2.0, ry + (rh - lbl_size) / 2.0 + 1.5, op.label)
                    drew_anything = True

                elif isinstance(op, NativeImageReplaceOp):
                    raw_img = base64.b64decode(op.image_base64)
                    # Paint clean white backdrop over original image slot then draw new image XObject
                    rx = op.bbox.x0
                    ry = page_h - op.bbox.y1
                    rw = max(1.0, op.bbox.width)
                    rh = max(1.0, op.bbox.height)
                    c.setFillColor(colors.white)
                    c.rect(rx, ry, rw, rh, stroke=0, fill=1)
                    c.drawImage(ImageReader(io.BytesIO(raw_img)), rx, ry, width=rw, height=rh, mask="auto")
                    drew_anything = True

            if drew_anything:
                c.showPage()
                c.save()
                with pikepdf.open(io.BytesIO(overlay_buf.getvalue())) as overlay_pdf:
                    page.add_overlay(overlay_pdf.pages[0], pikepdf.Rectangle(mx0, my0, mx1, my1))

        out_buf = io.BytesIO()
        pdf.save(out_buf)
        raw = out_buf.getvalue()

    _verify_edits(raw, page_chars, ops_by_page, warnings)
    return PdfMutationResponse(
        pdf_base64=base64.b64encode(raw).decode("ascii"),
        sha256=hashlib.sha256(raw).hexdigest(),
        size_bytes=len(raw),
        page_count=total_pages,
        applied_operations=len(req.operations),
        fidelity_warnings=warnings,
    )
