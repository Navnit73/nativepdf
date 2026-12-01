from __future__ import annotations

import io
import re
from typing import Any, Optional

import pdfplumber
import pikepdf

from app.models.schemas import (
    BBox,
    ExtractStructureResponse,
    ImageElement,
    PageStructure,
    TextSpan,
)
from app.services.validator import PdfEngineError, inspect_pdf


def color_tuple_to_hex(color: Any) -> str:
    if color is None:
        return "#000000"
    if isinstance(color, (int, float)):
        v = max(0, min(255, int(round(float(color) * 255))))
        return f"#{v:02X}{v:02X}{v:02X}"
    if isinstance(color, (tuple, list)):
        if len(color) == 1:
            v = max(0, min(255, int(round(float(color[0]) * 255))))
            return f"#{v:02X}{v:02X}{v:02X}"
        if len(color) == 3:
            r, g, b = [max(0, min(255, int(round(float(c) * 255)))) for c in color]
            return f"#{r:02X}{g:02X}{b:02X}"
        if len(color) == 4:
            c, m, y, k = [float(v) for v in color]
            r = max(0, min(255, int(round(255 * (1 - c) * (1 - k)))))
            g = max(0, min(255, int(round(255 * (1 - m) * (1 - k)))))
            b = max(0, min(255, int(round(255 * (1 - y) * (1 - k)))))
            return f"#{r:02X}{g:02X}{b:02X}"
    return "#000000"


_SUBSET_RE = re.compile(r"^[A-Z]{6}\+")


def _clean_font_flags(fontname: str) -> tuple[str, bool, bool, bool]:
    is_subset = bool(_SUBSET_RE.match(fontname or ""))
    clean = _SUBSET_RE.sub("", fontname or "Helvetica")
    lower = clean.lower()
    is_bold = any(tok in lower for tok in ("bold", "black", "heavy", "semibold", "demi"))
    is_italic = any(tok in lower for tok in ("italic", "oblique", "slant"))
    return clean, is_bold, is_italic, is_subset


def _group_chars_into_spans(chars: list[dict[str, Any]], page_num: int) -> list[TextSpan]:
    if not chars:
        return []

    # Cluster chars into lines by vertical proximity (no fixed bands, so a char sitting on a
    # band boundary can no longer jump lines), then order each line left-to-right.
    lines: list[list[dict[str, Any]]] = []
    for ch in sorted(chars, key=lambda c: float(c["top"])):
        tol = max(3.0, float(ch.get("size", 10)) * 0.45)
        for line in reversed(lines[-4:]):
            if abs(float(ch["top"]) - float(line[0]["top"])) <= tol:
                line.append(ch)
                break
        else:
            lines.append([ch])
    sorted_chars = [c for line in lines for c in sorted(line, key=lambda c: float(c["x0"]))]

    groups: list[list[dict[str, Any]]] = []
    current: list[dict[str, Any]] = []

    for ch in sorted_chars:
        if not current:
            current.append(ch)
            continue
        prev = current[-1]
        same_line = abs(float(ch["top"]) - float(prev["top"])) <= max(3.0, float(prev.get("size", 10)) * 0.45)
        gap = float(ch["x0"]) - float(prev["x1"])
        max_gap = max(12.0, float(prev.get("size", 10)) * 1.4)
        same_font = ch.get("fontname") == prev.get("fontname")
        same_size = abs(float(ch.get("size", 10)) - float(prev.get("size", 10))) <= 0.6
        same_color = color_tuple_to_hex(ch.get("non_stroking_color")) == color_tuple_to_hex(
            prev.get("non_stroking_color")
        )

        if same_line and -2.0 <= gap <= max_gap and same_font and same_size and same_color:
            current.append(ch)
        else:
            groups.append(current)
            current = [ch]

    if current:
        groups.append(current)

    spans: list[TextSpan] = []
    for idx, grp in enumerate(groups):
        # Insert spaces where horizontal gap indicates word boundary
        parts: list[str] = []
        for i, ch in enumerate(grp):
            if i > 0:
                prev = grp[i - 1]
                char_gap = float(ch["x0"]) - float(prev["x1"])
                space_threshold = max(1.5, float(prev.get("size", 10)) * 0.18)
                if char_gap > space_threshold and not parts[-1].endswith(" ") and ch.get("text") != " ":
                    parts.append(" ")
            parts.append(ch.get("text", ""))
        text = "".join(parts).strip()
        if not text:
            continue

        x0 = min(float(c["x0"]) for c in grp)
        y0 = min(float(c["top"]) for c in grp)
        x1 = max(float(c["x1"]) for c in grp)
        y1 = max(float(c["bottom"]) for c in grp)

        sample = next((c for c in grp if c.get("text", "").strip()), grp[0])
        raw_font = str(sample.get("fontname") or "Helvetica")
        font_name, is_bold, is_italic, is_subset = _clean_font_flags(raw_font)
        font_size = round(float(sample.get("size") or 11.0), 2)
        color_hex = color_tuple_to_hex(sample.get("non_stroking_color"))

        spans.append(
            TextSpan(
                id=f"p{page_num}_span_{idx}",
                text=text,
                bbox=BBox(x0=round(x0, 2), y0=round(y0, 2), x1=round(x1, 2), y1=round(y1, 2)),
                font_name=font_name,
                font_size=font_size,
                color_hex=color_hex,
                is_bold=is_bold,
                is_italic=is_italic,
                is_subset_font=is_subset,
            )
        )
    return spans


def extract_structure(
    pdf_bytes: bytes,
    pages_filter: Optional[list[int]] = None,
    password: str = "",
) -> ExtractStructureResponse:
    diagnostics = inspect_pdf(pdf_bytes, password=password)
    if diagnostics.needs_password:
        raise PdfEngineError("ENCRYPTED_PDF", "PDF requires a password before structure extraction.", 422)

    # Decrypt to memory stream if encrypted with valid password
    work_bytes = pdf_bytes
    if diagnostics.is_encrypted and password:
        with pikepdf.open(io.BytesIO(pdf_bytes), password=password) as pdf:
            buf = io.BytesIO()
            pdf.save(buf)
            work_bytes = buf.getvalue()

    pages_out: list[PageStructure] = []
    with pdfplumber.open(io.BytesIO(work_bytes)) as doc:
        total = len(doc.pages)
        target_pages = pages_filter or list(range(1, total + 1))
        for pno in target_pages:
            if pno < 1 or pno > total:
                raise PdfEngineError("PAGE_OUT_OF_RANGE", f"Page {pno} is out of range (1..{total}).", 400)
            page = doc.pages[pno - 1]
            spans = _group_chars_into_spans(page.chars, pno)

            images: list[ImageElement] = []
            for i_idx, img in enumerate(page.images):
                images.append(
                    ImageElement(
                        id=f"p{pno}_img_{i_idx}",
                        name=str(img.get("name") or f"Im{i_idx}"),
                        bbox=BBox(
                            x0=round(float(img.get("x0", 0)), 2),
                            y0=round(float(img.get("top", 0)), 2),
                            x1=round(float(img.get("x1", 0)), 2),
                            y1=round(float(img.get("bottom", 0)), 2),
                        ),
                        width_px=int(img.get("srcsize", (0, 0))[0] or 0) if img.get("srcsize") else 0,
                        height_px=int(img.get("srcsize", (0, 0))[1] or 0) if img.get("srcsize") else 0,
                    )
                )

            page.flush_cache()  # keeps memory flat on large documents
            pages_out.append(
                PageStructure(
                    page=pno,
                    width=round(float(page.width), 2),
                    height=round(float(page.height), 2),
                    rotation=int(page.rotation or 0),
                    is_scanned=(pno in diagnostics.scanned_pages),
                    text_spans=spans,
                    images=images,
                )
            )

    return ExtractStructureResponse(
        page_count=diagnostics.page_count,
        pages=pages_out,
        diagnostics=diagnostics,
    )
