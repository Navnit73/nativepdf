from __future__ import annotations

import base64
import hashlib
import io
import re
from typing import Any

import pdfplumber
import pikepdf
from reportlab.lib import colors
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from app.models.schemas import (
    BBox,
    DetectedFormField,
    FidelityWarning,
    FormDetectResponse,
    FormFieldType,
    FormFillEntry,
    FormFillRequest,
    PdfMutationResponse,
)
from app.services.geometry import page_box, require_unrotated
from app.services.validator import PdfEngineError, validate_upload_bytes


def _infer_semantic_type(label: str, default: FormFieldType = "text", w: float = 100, h: float = 20) -> FormFieldType:
    low = (label or "").lower()
    if any(k in low for k in ("photo", "headshot", "picture", "portrait", "passport")):
        return "photo"
    if any(k in low for k in ("date", "dob", "birth", "signed on", "mm/dd", "yyyy")):
        return "date"
    if any(k in low for k in ("sign", "signature", "authorized by", "initials")):
        return "signature"
    if "email" in low or "e-mail" in low:
        return "email"
    if any(k in low for k in ("phone", "tel", "mobile", "fax")):
        return "phone"
    if default == "text" and h >= 50 and w >= 120:
        return "textarea"
    return default


def _boxes_overlap(a: BBox, b: BBox, margin: float = 4.0) -> bool:
    return not (
        a.x1 < b.x0 - margin
        or a.x0 > b.x1 + margin
        or a.y1 < b.y0 - margin
        or a.y0 > b.y1 + margin
    )


def _slugify(text: str, fallback: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", (text or "").lower()).strip("_")
    return slug[:40] if slug else fallback


def _extract_label_near(words: list[dict[str, Any]], box: BBox, prefer: str = "left_or_above") -> str:
    """Find closest descriptive text label inside, left of, right of, or above a visual form element."""
    inside = [
        w for w in words
        if float(w["x0"]) >= box.x0 - 2 and float(w["x1"]) <= box.x1 + 2
        and float(w["top"]) >= box.y0 - 2 and float(w["bottom"]) <= box.y1 + 2
    ]
    if inside:
        inside.sort(key=lambda w: (round(float(w["top"]) / 4.0), float(w["x0"])))
        return " ".join(w["text"] for w in inside).strip(": ")

    def collect_line(candidates: list[dict[str, Any]]) -> str:
        if not candidates:
            return ""
        candidates.sort(key=lambda w: float(w["x0"]))
        return " ".join(w["text"] for w in candidates).strip(": ")

    if prefer == "right":
        right_words = [
            w for w in words
            if box.x1 - 2 <= float(w["x0"]) <= box.x1 + 140
            and abs(((float(w["top"]) + float(w["bottom"])) / 2.0) - ((box.y0 + box.y1) / 2.0)) <= 12
        ]
        # Stop at large horizontal gaps (> 20pt) so we don't grab a neighbor checkbox label
        right_words.sort(key=lambda w: float(w["x0"]))
        grouped: list[dict[str, Any]] = []
        for rw in right_words:
            if grouped and float(rw["x0"]) - float(grouped[-1]["x1"]) > 18:
                break
            grouped.append(rw)
        if grouped:
            return collect_line(grouped)

    # Left of field on same line
    left_words = [
        w for w in words
        if box.x0 - 160 <= float(w["x1"]) <= box.x0 + 6
        and abs(((float(w["top"]) + float(w["bottom"])) / 2.0) - ((box.y0 + box.y1) / 2.0)) <= 14
    ]
    if left_words:
        left_words.sort(key=lambda w: float(w["x0"]))
        # Keep rightmost contiguous label cluster before the field
        cluster = [left_words[-1]]
        for lw in reversed(left_words[:-1]):
            if float(cluster[0]["x0"]) - float(lw["x1"]) <= 14:
                cluster.insert(0, lw)
            else:
                break
        return collect_line(cluster)

    # Above field
    above_words = [
        w for w in words
        if box.x0 - 8 <= float(w["x0"]) <= box.x1 + 8
        and box.y0 - 24 <= float(w["bottom"]) <= box.y0 + 4
    ]
    if above_words:
        return collect_line(above_words)

    return ""


def detect_form_fields(pdf_bytes: bytes) -> FormDetectResponse:
    validate_upload_bytes(pdf_bytes)
    fields: list[DetectedFormField] = []
    warnings: list[FidelityWarning] = []
    has_xfa = False
    xfa_warning: str | None = None

    # 1. Interactive AcroForm detection via pikepdf
    with pikepdf.open(io.BytesIO(pdf_bytes)) as pdf:
        acroform = pdf.Root.get("/AcroForm")
        if acroform is not None and "/XFA" in acroform:
            has_xfa = True
            xfa_warning = (
                "Dynamic XFA form detected. Live XFA JavaScript reflow is unsupported; "
                "detected AcroForm/visual fields can still be inspected and flattened."
            )
            warnings.append(
                FidelityWarning(code="XFA_UNSUPPORTED", message=xfa_warning, severity="warning")
            )

        for pno, page in enumerate(pdf.pages, start=1):
            mx0, my0, mx1, my1 = page_box(page)
            page_h = my1 - my0
            annots = page.get("/Annots")
            if not annots:
                continue
            for idx, annot in enumerate(annots):
                try:
                    if annot.get("/Subtype") != pikepdf.Name("/Widget"):
                        continue
                    rect = annot.get("/Rect")
                    if not rect or len(rect) != 4:
                        continue
                    rx0, ry0, rx1, ry1 = [float(v) for v in rect]
                    bbox = BBox(
                        x0=round(min(rx0, rx1) - mx0, 2),
                        y0=round(page_h - (max(ry0, ry1) - my0), 2),
                        x1=round(max(rx0, rx1) - mx0, 2),
                        y1=round(page_h - (min(ry0, ry1) - my0), 2),
                    )
                    parent = annot.get("/Parent")
                    name_obj = annot.get("/T") or (parent.get("/T") if parent else None)
                    name = str(name_obj) if name_obj is not None else f"field_p{pno}_{idx}"
                    tu_obj = annot.get("/TU") or (parent.get("/TU") if parent else None)
                    label = str(tu_obj) if tu_obj is not None else name.replace("_", " ").title()
                    ft_obj = annot.get("/FT") or (parent.get("/FT") if parent else None)
                    ff = int(annot.get("/Ff") or (parent.get("/Ff") if parent else 0) or 0)
                    required = bool(ff & 2)

                    options: list[str] = []
                    opt_obj = annot.get("/Opt") or (parent.get("/Opt") if parent else None)
                    if opt_obj is not None:
                        for item in opt_obj:
                            if isinstance(item, pikepdf.Array) and len(item) > 0:
                                options.append(str(item[-1]))
                            else:
                                options.append(str(item))

                    val_obj = annot.get("/V") or (parent.get("/V") if parent else None)
                    val: str | bool | None = None

                    if ft_obj == pikepdf.Name("/Btn"):
                        is_radio = bool(ff & (1 << 15))
                        field_type: FormFieldType = "radio" if is_radio else "checkbox"
                        as_obj = annot.get("/AS")
                        val = str(as_obj) not in ("/Off", "None", "") if as_obj is not None else False
                    elif ft_obj == pikepdf.Name("/Ch"):
                        field_type = "dropdown"
                        val = str(val_obj) if val_obj is not None else (options[0] if options else "")
                    elif ft_obj == pikepdf.Name("/Sig"):
                        field_type = "signature"
                    else:
                        is_multiline = bool(ff & (1 << 12))
                        default_t: FormFieldType = "textarea" if is_multiline else "text"
                        field_type = _infer_semantic_type(f"{name} {label}", default_t, bbox.width, bbox.height)
                        val = str(val_obj) if val_obj is not None else ""

                    fields.append(
                        DetectedFormField(
                            field_id=f"acro_p{pno}_{idx}",
                            name=name,
                            label=label,
                            source="acroform",
                            field_type=field_type,
                            page=pno,
                            bbox=bbox,
                            value=val,
                            options=options,
                            required=required,
                            confidence=1.0,
                        )
                    )
                except Exception:
                    continue

    # 2. Non-interactive visual form detection via pdfplumber
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as doc:
        for pno, page in enumerate(doc.pages, start=1):
            words = page.extract_words(keep_blank_chars=False, use_text_flow=False)
            page_existing = [f for f in fields if f.page == pno]
            visual_boxes_on_page: list[BBox] = [f.bbox for f in page_existing]
            v_idx = 0

            # 2a. Analyze vector rectangles (checkboxes, photo boxes, signature boxes, boxed text inputs)
            rects = list(page.rects or [])
            for r in rects:
                rx0, ry0 = float(r["x0"]), float(r["top"])
                rx1, ry1 = float(r["x1"]), float(r["bottom"])
                w, h = rx1 - rx0, ry1 - ry0
                if w < 6 or h < 6:
                    continue
                # Skip full-page decorative borders
                if w > float(page.width) * 0.92 and h > float(page.height) * 0.85:
                    continue

                box = BBox(x0=round(rx0, 2), y0=round(ry0, 2), x1=round(rx1, 2), y1=round(ry1, 2))
                if any(_boxes_overlap(box, eb, margin=2.0) for eb in visual_boxes_on_page):
                    continue

                # Checkbox: small square 7..20pt
                if 7.0 <= w <= 20.0 and 7.0 <= h <= 20.0 and 0.72 <= (w / h) <= 1.38:
                    label = _extract_label_near(words, box, prefer="right") or f"Checkbox {v_idx + 1}"
                    fields.append(
                        DetectedFormField(
                            field_id=f"vis_p{pno}_{v_idx}",
                            name=_slugify(label, f"checkbox_{v_idx}"),
                            label=label,
                            source="visual",
                            field_type="checkbox",
                            page=pno,
                            bbox=box,
                            value=False,
                            confidence=0.92,
                        )
                    )
                    visual_boxes_on_page.append(box)
                    v_idx += 1
                    continue

                # Larger boxes: photo placeholder, signature box, or text/date/textarea box
                if w >= 45.0 and 14.0 <= h <= 240.0:
                    label = _extract_label_near(words, box, prefer="left_or_above")
                    inferred = _infer_semantic_type(label, "text", w, h)
                    # Tall box with aspect ~portrait is strongly a photo placeholder if labeled photo or tall
                    if inferred == "photo" or (65 <= w <= 210 and 85 <= h <= 240 and 0.55 <= w / h <= 1.2):
                        ftype: FormFieldType = "photo"
                        conf = 0.90 if inferred == "photo" else 0.72
                    elif inferred == "signature":
                        ftype = "signature"
                        conf = 0.93
                    else:
                        ftype = inferred
                        conf = 0.86

                    fields.append(
                        DetectedFormField(
                            field_id=f"vis_p{pno}_{v_idx}",
                            name=_slugify(label, f"box_{ftype}_{v_idx}"),
                            label=label or f"{ftype.title()} Field {v_idx + 1}",
                            source="visual",
                            field_type=ftype,
                            page=pno,
                            bbox=box,
                            value="",
                            confidence=conf,
                        )
                    )
                    visual_boxes_on_page.append(box)
                    v_idx += 1

            # 2b. Analyze horizontal lines (underline fill-in blanks)
            lines = list(page.lines or [])
            for ln in lines:
                lx0, lx1 = float(ln["x0"]), float(ln["x1"])
                ly0, ly1 = float(ln["top"]), float(ln["bottom"])
                w = abs(lx1 - lx0)
                h = abs(ly1 - ly0)
                if w < 45.0 or h > 3.0:
                    continue
                # Skip full-width horizontal divider rules
                if w > float(page.width) * 0.80:
                    continue

                field_box = BBox(
                    x0=round(min(lx0, lx1), 2),
                    y0=round(max(0.0, ly0 - 17.0), 2),
                    x1=round(max(lx0, lx1), 2),
                    y1=round(ly0, 2),
                )
                if any(_boxes_overlap(field_box, eb, margin=3.0) for eb in visual_boxes_on_page):
                    continue

                label = _extract_label_near(words, field_box, prefer="left_or_above")
                if not label:
                    continue
                ftype = _infer_semantic_type(label, "text", w, 17.0)
                fields.append(
                    DetectedFormField(
                        field_id=f"vis_p{pno}_{v_idx}",
                        name=_slugify(label, f"line_{v_idx}"),
                        label=label,
                        source="visual",
                        field_type=ftype,
                        page=pno,
                        bbox=field_box,
                        value="",
                        confidence=0.88,
                    )
                )
                visual_boxes_on_page.append(field_box)
                v_idx += 1

    return FormDetectResponse(
        has_xfa=has_xfa,
        xfa_warning=xfa_warning,
        fields=fields,
        fidelity_warnings=warnings,
    )


def _is_checked(value: str | bool) -> bool:
    return bool(value) and str(value).lower() not in ("false", "0", "off", "")


def _on_state(annot: pikepdf.Dictionary) -> pikepdf.Name:
    """A checkbox/radio widget's "on" appearance name (/Yes, /A, /1...), read from its /AP /N keys."""
    ap = annot.get("/AP")
    normal = ap.get("/N") if ap is not None else None
    if isinstance(normal, pikepdf.Dictionary) and not isinstance(normal, pikepdf.Stream):
        for key in normal.keys():
            if key != "/Off":
                return pikepdf.Name(key)
    return pikepdf.Name("/Yes")


def bake_widget_appearance(pdf: pikepdf.Pdf, page: pikepdf.Page, annot: pikepdf.Dictionary) -> bool:
    """Draws a widget's current normal appearance into the page content. Returns False if it has none."""
    ap = annot.get("/AP")
    rect = annot.get("/Rect")
    if ap is None or "/N" not in ap or rect is None or len(rect) != 4:
        return False
    ap_n = ap["/N"]
    # Checkboxes/radios keep one appearance per state; draw the active one.
    if not isinstance(ap_n, pikepdf.Stream):
        state = annot.get("/AS")
        ap_n = ap_n.get(state) if isinstance(ap_n, pikepdf.Dictionary) and state is not None else None
    if not isinstance(ap_n, pikepdf.Stream):
        return False

    rx0, ry0, rx1, ry1 = [float(v) for v in rect]
    x0, y0, x1, y1 = min(rx0, rx1), min(ry0, ry1), max(rx0, rx1), max(ry0, ry1)
    bbox = ap_n.get("/BBox")
    bx0, by0, bx1, by1 = [float(v) for v in bbox] if bbox is not None and len(bbox) == 4 else (0.0, 0.0, x1 - x0, y1 - y0)
    # Map the appearance BBox onto the widget Rect (shortcut: ignores a rare non-identity /Matrix).
    sx = (x1 - x0) / (bx1 - bx0) if bx1 > bx0 else 1.0
    sy = (y1 - y0) / (by1 - by0) if by1 > by0 else 1.0

    res = page.obj.get("/Resources")
    if res is None:
        res = pikepdf.Dictionary()
        page.obj["/Resources"] = res
    if "/XObject" not in res:
        res["/XObject"] = pikepdf.Dictionary()
    name = f"/FlatW{len(res['/XObject'])}"
    while pikepdf.Name(name) in res["/XObject"]:
        name += "x"
    res["/XObject"][pikepdf.Name(name)] = ap_n  # same Pdf: no copy_foreign needed
    # Isolate the original content so a CTM it leaves behind can't shift the baked field.
    page.contents_add(pdf.make_stream(b"q\n"), prepend=True)
    cmd = f"\nQ q {sx:.4f} 0 0 {sy:.4f} {x0 - bx0 * sx:.2f} {y0 - by0 * sy:.2f} cm {name} Do Q\n"
    page.contents_add(pdf.make_stream(cmd.encode("ascii")))
    return True


def fill_form_fields(pdf_bytes: bytes, req: FormFillRequest) -> PdfMutationResponse:
    validate_upload_bytes(pdf_bytes)
    warnings: list[FidelityWarning] = []

    # Match widgets by detection id (acro_p{page}_{idx}): radio widgets share one /T name.
    acro_by_id = {f.field_id: f for f in req.fields if f.source == "acroform"}
    visual_by_page: dict[int, list] = {}
    for entry in req.fields:
        if entry.source == "visual" or req.flatten:
            visual_by_page.setdefault(entry.page, []).append(entry)

    with pikepdf.open(io.BytesIO(pdf_bytes)) as pdf:
        total_pages = len(pdf.pages)
        for entry in req.fields:
            if entry.page < 1 or entry.page > total_pages:
                raise PdfEngineError("PAGE_OUT_OF_RANGE", f"Page {entry.page} out of range.", 400)

        # 1. Update native AcroForm field values & appearance flags
        if acro_by_id:
            acroform = pdf.Root.get("/AcroForm")
            if acroform is not None:
                acroform["/NeedAppearances"] = True

            for pno, page in enumerate(pdf.pages, start=1):
                for idx, annot in enumerate(page.get("/Annots") or []):
                    if annot.get("/Subtype") != pikepdf.Name("/Widget"):
                        continue
                    entry = acro_by_id.get(f"acro_p{pno}_{idx}")
                    if entry is None:
                        continue
                    parent = annot.get("/Parent")
                    target_dict = parent if (parent is not None and "/FT" in parent) else annot

                    if entry.field_type in ("checkbox", "radio"):
                        on = _on_state(annot)
                        if _is_checked(entry.value):
                            target_dict["/V"] = on
                            annot["/AS"] = on
                            # Radio: selecting this widget turns its siblings off.
                            if entry.field_type == "radio" and parent is not None:
                                for kid in parent.get("/Kids") or []:
                                    if kid.objgen != annot.objgen:
                                        kid["/AS"] = pikepdf.Name("/Off")
                        else:
                            annot["/AS"] = pikepdf.Name("/Off")
                            # Only clear the group value if it pointed at this widget.
                            if target_dict.get("/V") == on or target_dict.objgen == annot.objgen:
                                target_dict["/V"] = pikepdf.Name("/Off")
                    else:
                        target_dict["/V"] = pikepdf.String(str(entry.value))
                        # Remove stale appearance stream so viewers render fresh /V
                        if "/AP" in annot:
                            del annot["/AP"]

        # 1b. Flatten keeps fields the request didn't touch: bake their appearance, or draw their text value.
        if req.flatten:
            for pno, page in enumerate(pdf.pages, start=1):
                mx0, my0, mx1, my1 = page_box(page)
                page_h = my1 - my0
                for idx, annot in enumerate(page.get("/Annots") or []):
                    if annot.get("/Subtype") != pikepdf.Name("/Widget") or f"acro_p{pno}_{idx}" in acro_by_id:
                        continue
                    if bake_widget_appearance(pdf, page, annot):
                        continue
                    parent = annot.get("/Parent")
                    val_obj = annot.get("/V") or (parent.get("/V") if parent is not None else None)
                    rect = annot.get("/Rect")
                    if not isinstance(val_obj, pikepdf.String) or not str(val_obj) or rect is None:
                        continue
                    rx0, ry0, rx1, ry1 = [float(v) for v in rect]
                    visual_by_page.setdefault(pno, []).append(
                        FormFillEntry(
                            field_id=f"acro_p{pno}_{idx}",
                            source="acroform",
                            field_type="text",
                            page=pno,
                            bbox=BBox(
                                x0=min(rx0, rx1) - mx0,
                                y0=page_h - (max(ry0, ry1) - my0),
                                x1=max(rx0, rx1) - mx0,
                                y1=page_h - (min(ry0, ry1) - my0),
                            ),
                            value=str(val_obj),
                        )
                    )

        # 2. Draw crisp vector text / checkmarks / images for visual fields (and flattened AcroForm fields)
        for pno, entries in visual_by_page.items():
            page = pdf.pages[pno - 1]
            mx0, my0, mx1, my1 = page_box(page)
            require_unrotated(page, pno)
            page_w, page_h = mx1 - mx0, my1 - my0

            buf = io.BytesIO()
            c = canvas.Canvas(buf, pagesize=(page_w, page_h))

            for entry in entries:
                rx = entry.bbox.x0
                ry = page_h - entry.bbox.y1
                rw = max(2.0, entry.bbox.width)
                rh = max(2.0, entry.bbox.height)

                if entry.field_type in ("checkbox", "radio"):
                    if _is_checked(entry.value):
                        c.setStrokeColor(colors.HexColor(entry.color_hex))
                        c.setLineWidth(1.8)
                        c.line(rx + rw * 0.18, ry + rh * 0.45, rx + rw * 0.44, ry + rh * 0.18)
                        c.line(rx + rw * 0.44, ry + rh * 0.18, rx + rw * 0.85, ry + rh * 0.82)
                elif entry.field_type in ("signature", "photo"):
                    val_str = str(entry.value or "").strip()
                    if not val_str:
                        continue
                    # Support either base64 image OR typed signature string
                    if val_str.startswith("data:image/"):
                        val_str = val_str.split(",", 1)[1]
                    try:
                        img_bytes = base64.b64decode(val_str, validate=True)
                        reader = ImageReader(io.BytesIO(img_bytes))
                        # Whiteout placeholder caption inside photo/signature box before placing image
                        if entry.field_type == "photo":
                            c.setFillColor(colors.white)
                            c.rect(rx + 1, ry + 1, max(1.0, rw - 2), max(1.0, rh - 2), stroke=0, fill=1)
                        c.drawImage(
                            reader,
                            rx + 2,
                            ry + 2,
                            width=max(2.0, rw - 4),
                            height=max(2.0, rh - 4),
                            preserveAspectRatio=True,
                            anchor="c",
                            mask="auto",
                        )
                    except Exception:
                        # Fallback: typed italic signature text
                        c.setFillColor(colors.HexColor("#1E3A8A"))
                        fs = entry.font_size or min(20.0, max(11.0, rh * 0.45))
                        c.setFont("Times-BoldItalic", fs)
                        c.drawString(rx + 6, ry + (rh - fs) / 2.0 + 2, val_str)
                else:
                    text_val = str(entry.value or "")
                    if not text_val:
                        continue
                    fs = entry.font_size or min(12.0, max(8.5, rh * 0.58))
                    c.setFont("Helvetica", fs)
                    c.setFillColor(colors.HexColor(entry.color_hex))
                    if entry.field_type == "textarea" and "\n" in text_val:
                        cur_y = ry + rh - fs - 4
                        for line in text_val.splitlines():
                            c.drawString(rx + 4, cur_y, line)
                            cur_y -= fs * 1.25
                    else:
                        c.drawString(rx + 4, ry + max(3.0, (rh - fs) * 0.42), text_val)

            c.showPage()
            c.save()
            with pikepdf.open(io.BytesIO(buf.getvalue())) as overlay_pdf:
                page.add_overlay(overlay_pdf.pages[0], pikepdf.Rectangle(mx0, my0, mx1, my1))

        # 3. If flatten requested, remove Widget annotations & /AcroForm after baking values into content stream
        if req.flatten:
            for page in pdf.pages:
                annots = page.get("/Annots")
                if not annots:
                    continue
                kept = pikepdf.Array([a for a in annots if a.get("/Subtype") != pikepdf.Name("/Widget")])
                page["/Annots"] = kept
            if "/AcroForm" in pdf.Root:
                del pdf.Root["/AcroForm"]

        out = io.BytesIO()
        pdf.save(out)
        raw = out.getvalue()

    return PdfMutationResponse(
        pdf_base64=base64.b64encode(raw).decode("ascii"),
        sha256=hashlib.sha256(raw).hexdigest(),
        size_bytes=len(raw),
        page_count=total_pages,
        applied_operations=len(req.fields),
        fidelity_warnings=warnings,
    )
