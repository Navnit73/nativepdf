from __future__ import annotations

import base64
import hashlib
import io
from functools import lru_cache
from typing import Optional

import cv2
import numpy as np
import pikepdf
import pypdfium2 as pdfium
from PIL import Image
from rapidocr_onnxruntime import RapidOCR
from reportlab.lib import colors
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfgen import canvas

from app.models.schemas import (
    BBox,
    FidelityWarning,
    OcrAnalyzeResponse,
    OcrEditRequest,
    OcrTextBlock,
    PdfMutationResponse,
)
from app.services.validator import PdfEngineError, _detect_scanned_pages, check_render_size, validate_upload_bytes


@lru_cache(maxsize=1)
def _get_ocr_engine() -> RapidOCR:
    return RapidOCR()


def _latin1(text: str) -> str:
    return text.encode("latin-1", "replace").decode("latin-1")


def _rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    return f"#{rgb[0]:02X}{rgb[1]:02X}{rgb[2]:02X}"


def _sample_fg_bg_colors(rgb_img: np.ndarray, px0: int, py0: int, px1: int, py1: int) -> tuple[str, str]:
    h, w = rgb_img.shape[:2]
    x0, y0 = max(0, px0), max(0, py0)
    x1, y1 = min(w, px1), min(h, py1)
    crop = rgb_img[y0:y1, x0:x1]
    if crop.size == 0:
        return "#111827", "#FFFFFF"

    # Estimate background from border ring around bbox
    pad = 6
    bx0, by0 = max(0, x0 - pad), max(0, y0 - pad)
    bx1, by1 = min(w, x1 + pad), min(h, y1 + pad)
    ring = rgb_img[by0:by1, bx0:bx1]
    border_pixels = np.concatenate(
        [
            ring[0:2, :].reshape(-1, 3),
            ring[-2:, :].reshape(-1, 3),
            ring[:, 0:2].reshape(-1, 3),
            ring[:, -2:].reshape(-1, 3),
        ],
        axis=0,
    )
    bg_rgb = tuple(int(v) for v in np.median(border_pixels, axis=0))

    # Foreground: pixels farthest in brightness/distance from background
    flat = crop.reshape(-1, 3).astype(np.float32)
    dist = np.linalg.norm(flat - np.array(bg_rgb, dtype=np.float32), axis=1)
    top_k = flat[dist >= np.percentile(dist, 85)]
    if len(top_k) > 0:
        fg_rgb = tuple(int(v) for v in np.median(top_k, axis=0))
    else:
        fg_rgb = (17, 24, 39)
    return _rgb_to_hex(fg_rgb), _rgb_to_hex(bg_rgb)


def _render_pdf_page_rgb(doc: pdfium.PdfDocument, page_index: int, dpi: int) -> tuple[np.ndarray, float, float]:
    page = doc[page_index]
    width_pt, height_pt = page.get_size()
    scale = dpi / 72.0
    check_render_size(width_pt, height_pt, scale)
    pil_img = page.render(scale=scale).to_pil().convert("RGB")
    return np.array(pil_img), float(width_pt), float(height_pt)


def _run_ocr_on_rgb(rgb_img: np.ndarray, page_num: int, dpi: int) -> list[OcrTextBlock]:
    ocr = _get_ocr_engine()
    # RapidOCR expects BGR or RGB numpy array; BGR matches OpenCV convention
    bgr = cv2.cvtColor(rgb_img, cv2.COLOR_RGB2BGR)
    results, _ = ocr(bgr)
    if not results:
        return []

    pt_per_px = 72.0 / float(dpi)
    blocks: list[OcrTextBlock] = []
    for idx, item in enumerate(results):
        quad, text, score = item
        xs = [float(pt[0]) for pt in quad]
        ys = [float(pt[1]) for pt in quad]
        px0, py0, px1, py1 = int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys))
        bbox = BBox(
            x0=round(px0 * pt_per_px, 2),
            y0=round(py0 * pt_per_px, 2),
            x1=round(px1 * pt_per_px, 2),
            y1=round(py1 * pt_per_px, 2),
        )
        fg_hex, bg_hex = _sample_fg_bg_colors(rgb_img, px0, py0, px1, py1)
        est_fs = round(max(7.0, bbox.height * 0.78), 1)
        blocks.append(
            OcrTextBlock(
                id=f"ocr_p{page_num}_{idx}",
                page=page_num,
                text=str(text).strip(),
                bbox=bbox,
                confidence=round(float(score), 3),
                estimated_font_size=est_fs,
                estimated_color_hex=fg_hex,
                estimated_bg_hex=bg_hex,
            )
        )
    return blocks


def analyze_scanned_pdf(
    pdf_bytes: bytes,
    pages_filter: Optional[list[int]] = None,
    dpi: int = 200,
) -> OcrAnalyzeResponse:
    validate_upload_bytes(pdf_bytes)
    clamped_dpi = max(100, min(300, dpi))
    doc = pdfium.PdfDocument(pdf_bytes)
    try:
        total = len(doc)
        target_pages = pages_filter or list(range(1, total + 1))
        blocks: list[OcrTextBlock] = []
        for pno in target_pages:
            if pno < 1 or pno > total:
                raise PdfEngineError("PAGE_OUT_OF_RANGE", f"Page {pno} out of range (1..{total}).", 400)
            rgb, _, _ = _render_pdf_page_rgb(doc, pno - 1, clamped_dpi)
            blocks.extend(_run_ocr_on_rgb(rgb, pno, clamped_dpi))
        return OcrAnalyzeResponse(pages_analyzed=target_pages, blocks=blocks, fidelity_warnings=[])
    finally:
        doc.close()


def _inpaint_region(bgr_img: np.ndarray, px0: int, py0: int, px1: int, py1: int, mode: str) -> None:
    h, w = bgr_img.shape[:2]
    x0, y0 = max(0, px0 - 2), max(0, py0 - 2)
    x1, y1 = min(w, px1 + 2), min(h, py1 + 2)
    if x1 <= x0 or y1 <= y0:
        return

    if mode == "solid":
        pad = 6
        ring = bgr_img[max(0, y0 - pad) : min(h, y1 + pad), max(0, x0 - pad) : min(w, x1 + pad)]
        bg_bgr = tuple(int(v) for v in np.median(ring.reshape(-1, 3), axis=0))
        bgr_img[y0:y1, x0:x1] = bg_bgr
        return

    # Local crop with context padding for OpenCV Telea background reconstruction
    pad = 16
    cx0, cy0 = max(0, x0 - pad), max(0, y0 - pad)
    cx1, cy1 = min(w, x1 + pad), min(h, y1 + pad)
    patch = bgr_img[cy0:cy1, cx0:cx1]

    mask = np.zeros(patch.shape[:2], dtype=np.uint8)
    mask[(y0 - cy0) : (y1 - cy0), (x0 - cx0) : (x1 - cx0)] = 255
    reconstructed = cv2.inpaint(patch, mask, inpaintRadius=5, flags=cv2.INPAINT_TELEA)
    bgr_img[cy0:cy1, cx0:cx1] = reconstructed


def _bbox_overlaps(a: BBox, b: BBox) -> bool:
    return not (a.x1 < b.x0 or a.x0 > b.x1 or a.y1 < b.y0 or a.y0 > b.y1)


def edit_scanned_pdf(pdf_bytes: bytes, req: OcrEditRequest) -> PdfMutationResponse:
    validate_upload_bytes(pdf_bytes)
    warnings: list[FidelityWarning] = []
    dpi = max(100, min(300, req.dpi))
    scale = dpi / 72.0

    repls_by_page: dict[int, list] = {}
    for rep in req.replacements:
        repls_by_page.setdefault(rep.page, []).append(rep)

    pdfium_doc = pdfium.PdfDocument(pdf_bytes)
    try:
        total_pages = len(pdfium_doc)
        # Only rebuild edited pages and scanned pages: re-rasterizing native text pages would
        # turn their real fonts, vectors and links into a lossy JPEG.
        scanned = set(_detect_scanned_pages(pdf_bytes)) if req.embed_searchable_layer else set()
        target_pages = sorted(set(repls_by_page.keys()) | scanned)
        for pno in target_pages:
            if pno < 1 or pno > total_pages:
                raise PdfEngineError("PAGE_OUT_OF_RANGE", f"Page {pno} out of range (1..{total_pages}).", 400)

        with pikepdf.open(io.BytesIO(pdf_bytes)) as out_pdf:
            for pno in target_pages:
                rgb, page_w, page_h = _render_pdf_page_rgb(pdfium_doc, pno - 1, dpi)
                ocr_blocks = _run_ocr_on_rgb(rgb, pno, dpi) if req.embed_searchable_layer else []
                page_repls = repls_by_page.get(pno, [])

                bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
                sampled_colors: list[tuple[str, float]] = []

                for rep in page_repls:
                    px0 = int(round(rep.bbox.x0 * scale))
                    py0 = int(round(rep.bbox.y0 * scale))
                    px1 = int(round(rep.bbox.x1 * scale))
                    py1 = int(round(rep.bbox.y1 * scale))
                    fg_hex, _ = _sample_fg_bg_colors(rgb, px0, py0, px1, py1)
                    est_fs = rep.font_size or max(8.0, round(rep.bbox.height * 0.78, 1))
                    sampled_colors.append((rep.color_hex or fg_hex, est_fs))
                    _inpaint_region(bgr, px0, py0, px1, py1, rep.background_mode)

                rebuilt_rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
                img_buf = io.BytesIO()
                Image.fromarray(rebuilt_rgb).save(img_buf, format="JPEG", quality=92)
                img_buf.seek(0)

                page_pdf_buf = io.BytesIO()
                c = canvas.Canvas(page_pdf_buf, pagesize=(page_w, page_h))
                # 1. Draw inpainted background raster
                c.drawImage(ImageReader(img_buf), 0, 0, width=page_w, height=page_h)

                # 2. Write invisible searchable PDF text layer (textRenderMode=3) for untouched OCR blocks
                if req.embed_searchable_layer:
                    for blk in ocr_blocks:
                        if any(_bbox_overlaps(blk.bbox, rep.bbox) for rep in page_repls):
                            continue
                        t = c.beginText()
                        t.setTextRenderMode(3)  # Invisible but selectable & searchable
                        fs = max(6.0, blk.estimated_font_size)
                        t.setFont("Helvetica", fs)
                        t.setTextOrigin(blk.bbox.x0, (page_h - blk.bbox.y1) + fs * 0.2)
                        t.textOut(_latin1(blk.text))
                        c.drawText(t)

                # 3. Draw sharp vector replacement text over reconstructed background
                for rep, (fg_hex, fs) in zip(page_repls, sampled_colors):
                    text = _latin1(rep.new_text)
                    # Shrink (down to 60%) so the new text fits the original box instead of spilling over neighbours.
                    if not rep.font_size:
                        w = pdfmetrics.stringWidth(text, "Helvetica", fs)
                        if w > rep.bbox.width > 0:
                            fs = max(fs * 0.6, fs * rep.bbox.width / w)
                    c.setFont("Helvetica", fs)
                    c.setFillColor(colors.HexColor(fg_hex))
                    baseline_y = (page_h - rep.bbox.y1) + fs * 0.22
                    c.drawString(rep.bbox.x0, baseline_y, text)

                c.showPage()
                c.save()

                with pikepdf.open(io.BytesIO(page_pdf_buf.getvalue())) as new_page_pdf:
                    out_pdf.pages[pno - 1] = new_page_pdf.pages[0]

            out_buf = io.BytesIO()
            out_pdf.save(out_buf)
            raw = out_buf.getvalue()

        warnings.append(
            FidelityWarning(
                code="OCR_RASTER_RECONSTRUCTED",
                message=(
                    f"Reconstructed {len(target_pages)} scanned page(s) with OpenCV Telea background inpainting "
                    "and embedded an invisible searchable text layer."
                ),
                severity="info",
            )
        )
        return PdfMutationResponse(
            pdf_base64=base64.b64encode(raw).decode("ascii"),
            sha256=hashlib.sha256(raw).hexdigest(),
            size_bytes=len(raw),
            page_count=total_pages,
            applied_operations=len(req.replacements) or len(target_pages),
            fidelity_warnings=warnings,
        )
    finally:
        pdfium_doc.close()
