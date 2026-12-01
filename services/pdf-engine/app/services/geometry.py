from __future__ import annotations

import pikepdf

from app.services.validator import PdfEngineError


def page_box(page: pikepdf.Page) -> tuple[float, float, float, float]:
    """Visible page rectangle. pdfplumber reports coordinates relative to the CropBox, so drawing must use it too
    (using the MediaBox shifts everything on cropped pages)."""
    x0, y0, x1, y1 = (float(v) for v in page.cropbox)
    return x0, y0, x1, y1


def require_unrotated(page: pikepdf.Page, pno: int) -> None:
    """Overlay drawing assumes an upright page; refuse instead of silently drawing in the wrong place."""
    rot = int(page.obj.get("/Rotate", 0) or 0) % 360
    if rot:
        raise PdfEngineError(
            "ROTATED_PAGE_UNSUPPORTED",
            f"Page {pno} is rotated {rot}°. Rotate it back to 0° in Pages & Versions, edit it, then rotate again.",
            422,
        )
