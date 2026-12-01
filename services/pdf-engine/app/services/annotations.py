from __future__ import annotations

import base64
import hashlib
import io

import pikepdf
from reportlab.lib import colors
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from app.models.schemas import AnnotateRequest, PdfMutationResponse
from app.services.geometry import page_box, require_unrotated
from app.services.validator import PdfEngineError, validate_upload_bytes


def apply_annotations(pdf_bytes: bytes, req: AnnotateRequest) -> PdfMutationResponse:
    validate_upload_bytes(pdf_bytes)

    by_page: dict[int, list] = {}
    for ann in req.annotations:
        by_page.setdefault(ann.page, []).append(ann)

    with pikepdf.open(io.BytesIO(pdf_bytes)) as pdf:
        total_pages = len(pdf.pages)
        for pno in by_page:
            if pno < 1 or pno > total_pages:
                raise PdfEngineError("PAGE_OUT_OF_RANGE", f"Page {pno} out of range (1..{total_pages}).", 400)

        for pno, anns in by_page.items():
            page = pdf.pages[pno - 1]
            mx0, my0, mx1, my1 = page_box(page)
            require_unrotated(page, pno)
            page_w, page_h = mx1 - mx0, my1 - my0

            buf = io.BytesIO()
            c = canvas.Canvas(buf, pagesize=(page_w, page_h))
            drew_vector = False

            for ann in anns:
                rx = ann.bbox.x0
                ry = page_h - ann.bbox.y1
                rw = max(2.0, ann.bbox.width)
                rh = max(2.0, ann.bbox.height)

                if ann.type == "highlight":
                    c.saveState()
                    c.setFillColor(colors.HexColor(ann.color_hex))
                    c.setFillAlpha(ann.opacity)
                    c.rect(rx, ry, rw, rh, stroke=0, fill=1)
                    c.restoreState()
                    drew_vector = True

                elif ann.type == "underline":
                    c.saveState()
                    c.setStrokeColor(colors.HexColor(ann.color_hex))
                    c.setLineWidth(1.5)
                    c.line(rx, ry + 1.5, rx + rw, ry + 1.5)
                    c.restoreState()
                    drew_vector = True

                elif ann.type == "rectangle":
                    c.saveState()
                    c.setStrokeColor(colors.HexColor(ann.color_hex))
                    c.setLineWidth(1.5)
                    c.rect(rx, ry, rw, rh, stroke=1, fill=0)
                    c.restoreState()
                    drew_vector = True

                elif ann.type == "freehand_ink" and len(ann.points) >= 2:
                    c.saveState()
                    c.setStrokeColor(colors.HexColor(ann.color_hex))
                    c.setLineWidth(2.0)
                    c.setLineCap(1)
                    c.setLineJoin(1)
                    path = c.beginPath()
                    p0 = ann.points[0]
                    path.moveTo(p0[0], page_h - p0[1])
                    for pt in ann.points[1:]:
                        path.lineTo(pt[0], page_h - pt[1])
                    c.drawPath(path, stroke=1, fill=0)
                    c.restoreState()
                    drew_vector = True

                elif ann.type == "text_callout":
                    c.saveState()
                    c.setFillColor(colors.HexColor("#FEF9C3"))
                    c.setStrokeColor(colors.HexColor(ann.color_hex))
                    c.roundRect(rx, ry, rw, rh, 4, stroke=1, fill=1)
                    c.setFillColor(colors.HexColor("#111827"))
                    c.setFont("Helvetica", ann.font_size)
                    c.drawString(rx + 6, ry + rh - ann.font_size - 5, ann.text or "")
                    c.restoreState()
                    drew_vector = True

                elif ann.type == "signature":
                    if ann.image_base64:
                        raw_b64 = ann.image_base64.split(",", 1)[1] if "," in ann.image_base64 else ann.image_base64
                        raw_img = base64.b64decode(raw_b64)
                        c.drawImage(
                            ImageReader(io.BytesIO(raw_img)),
                            rx,
                            ry,
                            width=rw,
                            height=rh,
                            preserveAspectRatio=True,
                            anchor="c",
                            mask="auto",
                        )
                        drew_vector = True
                    elif ann.text:
                        c.saveState()
                        c.setFillColor(colors.HexColor("#1E3A8A"))
                        fs = max(14.0, min(28.0, rh * 0.6))
                        c.setFont("Times-BoldItalic", fs)
                        c.drawString(rx + 4, ry + (rh - fs) / 2.0 + 2, ann.text)
                        c.restoreState()
                        drew_vector = True

                elif ann.type == "sticky_note":
                    # Native PDF /Text annotation dictionary
                    pdf_annot = pikepdf.Dictionary(
                        Type=pikepdf.Name("/Annot"),
                        Subtype=pikepdf.Name("/Text"),
                        Rect=pikepdf.Array([mx0 + rx, my0 + ry, mx0 + rx + rw, my0 + ry + rh]),
                        Contents=pikepdf.String(ann.text or "Note"),
                        Name=pikepdf.Name("/Comment"),
                        C=pikepdf.Array([0.98, 0.80, 0.08]),
                    )
                    if "/Annots" not in page:
                        page["/Annots"] = pikepdf.Array()
                    page["/Annots"].append(pdf.make_indirect(pdf_annot))

            if drew_vector:
                c.showPage()
                c.save()
                with pikepdf.open(io.BytesIO(buf.getvalue())) as overlay_pdf:
                    page.add_overlay(overlay_pdf.pages[0], pikepdf.Rectangle(mx0, my0, mx1, my1))

        out = io.BytesIO()
        pdf.save(out)
        raw = out.getvalue()

    return PdfMutationResponse(
        pdf_base64=base64.b64encode(raw).decode("ascii"),
        sha256=hashlib.sha256(raw).hexdigest(),
        size_bytes=len(raw),
        page_count=total_pages,
        applied_operations=len(req.annotations),
        fidelity_warnings=[],
    )
