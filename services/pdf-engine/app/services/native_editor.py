from __future__ import annotations

import base64
import hashlib
import io
import math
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
) -> str:
    raw = font_name or "Helvetica"
    clean = _SUBSET_RE.sub("", raw)
    lower = clean.lower()

    bold = is_bold or any(k in lower for k in ("bold", "black", "heavy", "semibold", "demi"))
    italic = is_italic or any(k in lower for k in ("italic", "oblique", "slant"))

    if "courier" in lower or "mono" in lower or "consolas" in lower:
        base = "Courier"
        resolved = (
            "Courier-BoldOblique" if (bold and italic)
            else "Courier-Bold" if bold
            else "Courier-Oblique" if italic
            else "Courier"
        )
    elif "times" in lower or "serif" in lower or "georgia" in lower or "garamond" in lower:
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
    removal_boxes: list[BBox],
    page_w: float,
    page_h: float,
    mx0: float,
    my0: float,
) -> int:
    """Parse PDF content stream with real CTM + Text Matrix tracking and excise intersecting text operators."""
    if not removal_boxes:
        return 0

    instructions = list(pikepdf.parse_content_stream(page))
    new_instructions: list[tuple[list[Any], pikepdf.Operator]] = []

    ctm: Matrix = IDENTITY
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
            ctm = ctm_stack.pop() if ctm_stack else IDENTITY
            new_instructions.append((operands, operator))
            continue
        if op_name == "cm" and len(operands) == 6:
            m = tuple(float(v) for v in operands)
            ctm = _mat_mul(m, ctm)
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
            est_w = max(eff_size * 0.5, len(text_str) * eff_size * 0.52 * (scale_x / max(scale_y, 0.01)))

            # Convert PDF user-space bottom-left -> top-left page coords
            run_x0 = ux - mx0
            run_x1 = run_x0 + est_w
            baseline_top = page_h - (uy - my0)
            run_y0 = baseline_top - eff_size * 0.90
            run_y1 = baseline_top + eff_size * 0.25

            hit = any(_bbox_intersects((run_x0, run_y0, run_x1, run_y1), box, tol=2.5) for box in removal_boxes)
            if hit:
                removed_count += 1
                if op_name in ("'", '"'):
                    # Preserve line movement without rendering text
                    new_instructions.append(([], pikepdf.Operator("T*")))
                continue

            # Advance text matrix horizontally for subsequent Tj in the same BT block
            tm = _mat_mul((1.0, 0.0, 0.0, 1.0, est_w / max(scale_x, 0.01), 0.0), tm)
            new_instructions.append((operands, operator))
            continue

        new_instructions.append((operands, operator))

    if removed_count > 0:
        page.Contents = pdf.make_stream(pikepdf.unparse_content_stream(new_instructions))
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
        cur = words[0]
        for word in words[1:]:
            candidate = f"{cur} {word}"
            if pdfmetrics.stringWidth(candidate, font_name, font_size) <= max(24.0, max_width):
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

    with pikepdf.open(io.BytesIO(pdf_bytes)) as pdf:
        for pno, page_ops in ops_by_page.items():
            page = pdf.pages[pno - 1]
            mb = [float(v) for v in page.mediabox]
            mx0, my0, mx1, my1 = mb[0], mb[1], mb[2], mb[3]
            page_w, page_h = mx1 - mx0, my1 - my0

            # 1. Strip text operators from PDF content stream for text/paragraph/redaction ops
            removal_boxes: list[BBox] = [
                op.bbox for op in page_ops
                if isinstance(op, (NativeTextReplaceOp, NativeParagraphReplaceOp, TrueRedactOp))
            ]
            _strip_content_stream_regions(pdf, page, removal_boxes, page_w, page_h, mx0, my0)

            # 2. Permanently scrub raster pixels under redactions
            redactions = [op for op in page_ops if isinstance(op, TrueRedactOp)]
            _scrub_redacted_images(pdf, page, page_images.get(pno, []), redactions)

            # 3. Synthesize clean vector reconstruction stream via ReportLab and merge into page
            overlay_buf = io.BytesIO()
            c = canvas.Canvas(overlay_buf, pagesize=(page_w, page_h))
            drew_anything = False

            for op in page_ops:
                if isinstance(op, NativeTextReplaceOp):
                    orig_font, orig_size, orig_color, is_subset = _sample_style_from_chars(
                        page_chars.get(pno, []), op.bbox
                    )
                    font_src = op.font_name or (orig_font if op.preserve_style else "Helvetica")
                    font_sz = op.font_size or (orig_size if op.preserve_style else 11.0)
                    color_hex = op.color_hex or (orig_color if op.preserve_style else "#111827")
                    rl_font = resolve_reportlab_font(
                        font_src, is_subset=is_subset, page=pno, warnings=warnings
                    )
                    c.setFont(rl_font, font_sz)
                    c.setFillColor(colors.HexColor(color_hex))
                    baseline_y = (page_h - op.bbox.y1) + font_sz * 0.22
                    c.drawString(op.bbox.x0, baseline_y, op.new_text)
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

    return PdfMutationResponse(
        pdf_base64=base64.b64encode(raw).decode("ascii"),
        sha256=hashlib.sha256(raw).hexdigest(),
        size_bytes=len(raw),
        page_count=len(pikepdf.open(io.BytesIO(raw)).pages),
        applied_operations=len(req.operations),
        fidelity_warnings=warnings,
    )
