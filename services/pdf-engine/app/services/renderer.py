from __future__ import annotations

import io
import pypdfium2 as pdfium

from app.services.validator import PdfEngineError, check_render_size, validate_upload_bytes


def render_page_png(pdf_bytes: bytes, page: int = 1, dpi: int = 150, password: str = "") -> bytes:
    validate_upload_bytes(pdf_bytes)
    clamped_dpi = max(36, min(300, dpi))
    scale = clamped_dpi / 72.0

    try:
        doc = pdfium.PdfDocument(pdf_bytes, password=password or None)
    except Exception as exc:
        raise PdfEngineError("RENDER_FAILED", f"Failed to open PDF for rendering: {exc}", 400) from exc

    try:
        if page < 1 or page > len(doc):
            raise PdfEngineError("PAGE_OUT_OF_RANGE", f"Page {page} out of range (1..{len(doc)}).", 400)
        pdf_page = doc[page - 1]
        check_render_size(*pdf_page.get_size(), scale)
        bitmap = pdf_page.render(scale=scale)
        pil_img = bitmap.to_pil()
        out = io.BytesIO()
        pil_img.save(out, format="PNG")
        return out.getvalue()
    finally:
        doc.close()
