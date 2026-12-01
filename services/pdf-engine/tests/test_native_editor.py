from __future__ import annotations

import base64
import io
import json
import pdfplumber
import pypdf
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.fixtures_factory import make_sample_png, native_invoice_pdf

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-Secret": settings.internal_service_secret}


def _find_span(pdf_bytes: bytes, substr: str, page: int = 1) -> dict:
    res = client.post(
        "/api/v1/extract/structure",
        headers=AUTH_HEADERS,
        files={"file": ("doc.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    p = res.json()["pages"][page - 1]
    for s in p["text_spans"]:
        if substr in s["text"]:
            return s
    raise AssertionError(f"Span containing '{substr}' not found in {[s['text'] for s in p['text_spans']]}")


def test_native_text_replace_rewrites_content_stream_without_leaving_old_text():
    pdf_bytes = native_invoice_pdf()
    span = _find_span(pdf_bytes, "Jane Doe Enterprises")

    payload = {
        "operations": [
            {
                "type": "replace_text",
                "page": 1,
                "bbox": span["bbox"],
                "original_text": span["text"],
                "new_text": "Client Name: Acme Robotics Corp",
                "preserve_style": True,
            }
        ]
    }
    res = client.post(
        "/api/v1/edit/native",
        headers=AUTH_HEADERS,
        data={"operations": json.dumps(payload)},
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    body = res.json()
    out_bytes = base64.b64decode(body["pdf_base64"])

    # Verify using BOTH pdfplumber AND pypdf that old text is genuinely GONE (not hidden under an overlay!)
    with pdfplumber.open(io.BytesIO(out_bytes)) as doc:
        p1_text = doc.pages[0].extract_text() or ""
    pypdf_text = pypdf.PdfReader(io.BytesIO(out_bytes)).pages[0].extract_text() or ""

    assert "Jane Doe Enterprises" not in p1_text
    assert "Jane Doe Enterprises" not in pypdf_text
    assert "Acme Robotics Corp" in p1_text
    assert "Acme Robotics Corp" in pypdf_text
    # Ensure untouched lines remain intact
    assert "INV-2026-0042" in p1_text


def test_native_paragraph_replace_reflows_and_removes_old_paragraph():
    pdf_bytes = native_invoice_pdf()
    s1 = _find_span(pdf_bytes, "This agreement covers")
    s3 = _find_span(pdf_bytes, "Total Amount Due")
    para_bbox = {
        "x0": min(s1["bbox"]["x0"], s3["bbox"]["x0"]) - 2,
        "y0": s1["bbox"]["y0"] - 2,
        "x1": 540.0,
        "y1": s3["bbox"]["y1"] + 2,
    }

    payload = {
        "operations": [
            {
                "type": "replace_paragraph",
                "page": 1,
                "bbox": para_bbox,
                "new_text": (
                    "Updated contract terms: quarterly billing applies to all enterprise workspaces "
                    "with guaranteed SLA uptime and automated retention policies."
                ),
                "font_size": 11,
                "color_hex": "#1F2937",
                "align": "left",
            }
        ]
    }
    res = client.post(
        "/api/v1/edit/native",
        headers=AUTH_HEADERS,
        data={"operations": json.dumps(payload)},
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    out_bytes = base64.b64decode(res.json()["pdf_base64"])
    with pdfplumber.open(io.BytesIO(out_bytes)) as doc:
        text = doc.pages[0].extract_text() or ""

    assert "thirty calendar days" not in text
    assert "$4,850.00" not in text
    assert "quarterly billing applies" in text
    assert "automated retention policies" in text


def test_true_redaction_removes_text_from_extraction_and_pixels():
    pdf_bytes = native_invoice_pdf()
    secret_span = _find_span(pdf_bytes, "SSN-999-88-7777")

    payload = {
        "operations": [
            {
                "type": "redact",
                "page": 1,
                "bbox": secret_span["bbox"],
                "fill_color_hex": "#000000",
                "label": "REDACTED",
            }
        ]
    }
    res = client.post(
        "/api/v1/edit/native",
        headers=AUTH_HEADERS,
        data={"operations": json.dumps(payload)},
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    out_bytes = base64.b64decode(res.json()["pdf_base64"])

    # CRITICAL: Redacted text must NOT exist in raw text extraction or content streams
    with pdfplumber.open(io.BytesIO(out_bytes)) as doc:
        p1_text = doc.pages[0].extract_text() or ""
    raw_pypdf = pypdf.PdfReader(io.BytesIO(out_bytes)).pages[0].extract_text() or ""

    assert "SSN-999-88-7777" not in p1_text
    assert "SSN-999-88-7777" not in raw_pypdf
    assert "999-88-7777" not in raw_pypdf
    assert "INV-2026-0042" in p1_text


def test_native_image_replace_swaps_image_cleanly():
    pdf_bytes = native_invoice_pdf()
    struct = client.post(
        "/api/v1/extract/structure",
        headers=AUTH_HEADERS,
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    ).json()
    img_bbox = struct["pages"][0]["images"][0]["bbox"]
    new_png_b64 = base64.b64encode(make_sample_png(120, 48, (220, 38, 38))).decode("ascii")

    payload = {
        "operations": [
            {
                "type": "replace_image",
                "page": 1,
                "bbox": img_bbox,
                "image_base64": new_png_b64,
                "mime_type": "image/png",
            }
        ]
    }
    res = client.post(
        "/api/v1/edit/native",
        headers=AUTH_HEADERS,
        data={"operations": json.dumps(payload)},
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    assert res.json()["applied_operations"] == 1


def test_native_edit_subsetted_font_fallback_emits_fidelity_warning():
    pdf_bytes = native_invoice_pdf()
    span = _find_span(pdf_bytes, "Jane Doe Enterprises")
    payload = {
        "operations": [
            {
                "type": "replace_text",
                "page": 1,
                "bbox": span["bbox"],
                "original_text": span["text"],
                "new_text": "Client Name: Custom Font Co",
                "font_name": "ABCDEF+Inter-SemiBold",
                "preserve_style": True,
            }
        ]
    }
    res = client.post(
        "/api/v1/edit/native",
        headers=AUTH_HEADERS,
        data={"operations": json.dumps(payload)},
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    warnings = res.json()["fidelity_warnings"]
    assert any(w["code"] == "FONT_SUBSTITUTED" for w in warnings)


def test_redacting_one_run_does_not_shift_following_text_on_the_same_line():
    import pikepdf

    pdf = pikepdf.new()
    page = pdf.add_blank_page(page_size=(300, 200))
    page.Resources = pikepdf.Dictionary(
        Font=pikepdf.Dictionary(F1=pikepdf.Dictionary(Type=pikepdf.Name.Font, Subtype=pikepdf.Name.Type1, BaseFont=pikepdf.Name.Helvetica))
    )
    page.Contents = pdf.make_stream(b"BT /F1 12 Tf 20 100 Td (SECRET) Tj ( visible) Tj ET")
    buf = io.BytesIO()
    pdf.save(buf)
    original = buf.getvalue()

    with pdfplumber.open(io.BytesIO(original)) as d:
        x_before = next(c["x0"] for c in d.pages[0].chars if c["text"] == "v")
        top = d.pages[0].chars[0]["top"]

    op = {"operations": [{"type": "redact", "page": 1, "bbox": {"x0": 15, "y0": top - 2, "x1": 20 + 40, "y1": top + 14}}]}
    res = client.post(
        "/api/v1/edit/native",
        headers=AUTH_HEADERS,
        files={"file": ("doc.pdf", original, "application/pdf")},
        data={"operations": json.dumps(op)},
    )
    assert res.status_code == 200
    out = base64.b64decode(res.json()["pdf_base64"])
    with pdfplumber.open(io.BytesIO(out)) as d:
        text = "".join(c["text"] for c in d.pages[0].chars)
        x_after = next(c["x0"] for c in d.pages[0].chars if c["text"] == "v")
    assert "SECRET" not in text
    assert abs(x_after - x_before) < 8.0  # approximate: advance is estimated, not exact glyph widths


def test_longer_replacement_keeps_serif_font_and_does_not_collide_with_neighbours():
    from reportlab.pdfgen import canvas as rl_canvas

    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=(400, 100))
    c.setFont("Times-Roman", 10)
    c.drawString(20, 50, "linkedin.com/Navnit")
    c.drawString(20 + c.stringWidth("linkedin.com/Navnit", "Times-Roman", 10) + 6, 50, "|")
    c.drawString(20 + c.stringWidth("linkedin.com/Navnit", "Times-Roman", 10) + 18, 50, "github.com/Navnit73")
    c.save()
    original = buf.getvalue()

    span = _find_span(original, "linkedin")
    op = {"operations": [{"type": "replace_text", "page": 1, "bbox": span["bbox"], "new_text": "linkedin.com/Navnit6789012"}]}
    res = client.post(
        "/api/v1/edit/native",
        headers=AUTH_HEADERS,
        files={"file": ("doc.pdf", original, "application/pdf")},
        data={"operations": json.dumps(op)},
    )
    assert res.status_code == 200, res.text
    out = base64.b64decode(res.json()["pdf_base64"])
    with pdfplumber.open(io.BytesIO(out)) as d:
        chars = [ch for ch in d.pages[0].chars if ch["text"].strip()]
    new = [ch for ch in chars if ch["x0"] < span["bbox"]["x0"] + 200 and "Times" in ch["fontname"]]
    assert new, f"expected Times-family font, got {sorted({ch['fontname'] for ch in chars})}"
    ordered = sorted(chars, key=lambda ch: ch["x0"])
    for a, b in zip(ordered, ordered[1:]):
        assert b["x0"] >= a["x1"] - 0.6, f"{a['text']!r} overlaps {b['text']!r}"


def test_font_resolution_prefers_serif_for_latex_and_flagged_fonts():
    from app.services.native_editor import resolve_reportlab_font as r

    assert r("ABCDEF+CMR10") == "Times-Roman"
    assert r("ABCDEF+CMBX10") == "Times-Bold"
    assert r("ABCDEF+CMTI10") == "Times-Italic"
    assert r("ABCDEF+Unknown", descriptor_flags=2) == "Times-Roman"  # FontDescriptor says serif
    assert r("ABCDEF+Unknown", descriptor_flags=1) == "Courier"  # fixed pitch
    assert r("ABCDEF+Arial") == "Helvetica"


def _simple_pdf(content: bytes, rotate: int = 0, form_text: bool = False, link: bool = False) -> bytes:
    import pikepdf

    pdf = pikepdf.new()
    page = pdf.add_blank_page(page_size=(300, 200))
    font = pikepdf.Dictionary(Type=pikepdf.Name.Font, Subtype=pikepdf.Name.Type1, BaseFont=pikepdf.Name.Helvetica)
    res = pikepdf.Dictionary(Font=pikepdf.Dictionary(F1=font))
    if form_text:  # text living inside a Form XObject: not in the page's own content stream
        form = pdf.make_stream(b"BT /F1 12 Tf 20 100 Td (HIDDEN) Tj ET")
        form.Type, form.Subtype = pikepdf.Name.XObject, pikepdf.Name.Form
        form.BBox = [0, 0, 300, 200]
        form.Resources = pikepdf.Dictionary(Font=pikepdf.Dictionary(F1=font))
        res["/XObject"] = pikepdf.Dictionary(Fm1=form)
        content += b" /Fm1 Do"
    page.Resources = res
    page.Contents = pdf.make_stream(content)
    if rotate:
        page.Rotate = rotate
    if link:
        page.Annots = pikepdf.Array([pdf.make_indirect(pikepdf.Dictionary(
            Type=pikepdf.Name.Annot, Subtype=pikepdf.Name.Link, Rect=[15, 95, 120, 115],
            A=pikepdf.Dictionary(S=pikepdf.Name.URI, URI=pikepdf.String("https://secret.example/")),
        ))])
    buf = io.BytesIO()
    pdf.save(buf)
    return buf.getvalue()


def _edit(pdf_bytes: bytes, op: dict):
    return client.post(
        "/api/v1/edit/native",
        headers=AUTH_HEADERS,
        files={"file": ("doc.pdf", pdf_bytes, "application/pdf")},
        data={"operations": json.dumps({"operations": [op]})},
    )


def test_rotated_pages_are_refused_instead_of_drawn_in_the_wrong_place():
    res = _edit(_simple_pdf(b"BT /F1 12 Tf 20 100 Td (Hello) Tj ET", rotate=90),
                {"type": "redact", "page": 1, "bbox": {"x0": 10, "y0": 10, "x1": 80, "y1": 40}})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "ROTATED_PAGE_UNSUPPORTED"


def test_redaction_removes_text_inside_a_form_xobject():
    pdf = _simple_pdf(b"BT /F1 12 Tf 20 50 Td (Visible) Tj ET", form_text=True)
    with pdfplumber.open(io.BytesIO(pdf)) as d:
        top = next(c["top"] for c in d.pages[0].chars if c["text"] == "H")
    res = _edit(pdf, {"type": "redact", "page": 1, "bbox": {"x0": 10, "y0": top - 3, "x1": 120, "y1": top + 15}})
    assert res.status_code == 200
    out = base64.b64decode(res.json()["pdf_base64"])
    with pdfplumber.open(io.BytesIO(out)) as d:
        assert "HIDDEN" not in "".join(c["text"] for c in d.pages[0].chars)
    assert not [w for w in res.json()["fidelity_warnings"] if w["severity"] == "error"]


def test_redaction_drops_link_under_it_and_clean_redaction_has_no_error_warning():
    pdf = _simple_pdf(b"BT /F1 12 Tf 20 100 Td (Click here) Tj ET", link=True)
    with pdfplumber.open(io.BytesIO(pdf)) as d:
        top = d.pages[0].chars[0]["top"]
    res = _edit(pdf, {"type": "redact", "page": 1, "bbox": {"x0": 10, "y0": top - 3, "x1": 120, "y1": top + 15}})
    assert res.status_code == 200
    assert not [w for w in res.json()["fidelity_warnings"] if w["severity"] == "error"]
    out = base64.b64decode(res.json()["pdf_base64"])
    import pikepdf
    with pikepdf.open(io.BytesIO(out)) as p:
        assert "/Annots" not in p.pages[0] or len(p.pages[0].Annots) == 0


def test_editing_the_same_line_twice_replaces_the_first_edit_instead_of_stacking():
    pdf = _simple_pdf(b"BT /F1 12 Tf 20 100 Td (Original line) Tj ET")
    span = _find_span(pdf, "Original")
    r1 = _edit(pdf, {"type": "replace_text", "page": 1, "bbox": span["bbox"], "new_text": "First edit"})
    out1 = base64.b64decode(r1.json()["pdf_base64"])
    span2 = _find_span(out1, "First")
    r2 = _edit(out1, {"type": "replace_text", "page": 1, "bbox": span2["bbox"], "new_text": "Second edit"})
    assert r2.status_code == 200
    out2 = base64.b64decode(r2.json()["pdf_base64"])
    with pdfplumber.open(io.BytesIO(out2)) as d:
        text = "".join(c["text"] for c in d.pages[0].chars if c["text"].strip())
    assert text == "Secondedit", text


def test_long_replacement_wraps_to_following_lines_and_stays_on_the_page():
    pdf = _simple_pdf(b"BT /F1 12 Tf 20 100 Td (Short) Tj ET")
    span = _find_span(pdf, "Short")
    long_text = "word " * 12 + "x" * 80  # many words plus one unbreakable run
    res = _edit(pdf, {"type": "replace_text", "page": 1, "bbox": span["bbox"], "new_text": long_text})
    assert res.status_code == 200
    assert "TEXT_WRAPPED" in [w["code"] for w in res.json()["fidelity_warnings"]]
    out = base64.b64decode(res.json()["pdf_base64"])
    with pdfplumber.open(io.BytesIO(out)) as d:
        chars = [c for c in d.pages[0].chars if c["text"].strip()]
    assert len({round(c["top"]) for c in chars}) > 1  # more than one line
    assert max(c["x1"] for c in chars) <= 300  # nothing past the page edge


def _two_lines() -> bytes:
    return _simple_pdf(b"BT /F1 12 Tf 20 120 Td (Edit this line please) Tj 0 -14 Td (Keep this line intact) Tj ET")


def test_editing_a_line_never_deletes_or_covers_the_line_below():
    pdf = _two_lines()
    span = _find_span(pdf, "Edit")
    # about 1.5x the original width: must shrink onto one line, not wrap over the next line
    res = _edit(pdf, {"type": "replace_text", "page": 1, "bbox": span["bbox"],
                      "new_text": "Edit this line please and then some more words"})
    assert res.status_code == 200, res.text
    out = base64.b64decode(res.json()["pdf_base64"])
    with pdfplumber.open(io.BytesIO(out)) as d:
        chars = [c for c in d.pages[0].chars if c["text"].strip()]
    keep = [c for c in chars if c["top"] > span["bbox"]["y1"] + 2]
    assert "".join(c["text"] for c in keep) == "Keepthislineintact"  # neighbour untouched
    edited = [c for c in chars if c not in keep]
    assert len({round(c["top"]) for c in edited}) == 1  # single line
    assert max(c["bottom"] for c in edited) <= min(c["top"] for c in keep) + 1  # no overlap with the line below


def test_text_too_long_for_the_space_is_refused_instead_of_overlapping():
    pdf = _two_lines()
    span = _find_span(pdf, "Edit")
    res = _edit(pdf, {"type": "replace_text", "page": 1, "bbox": span["bbox"], "new_text": "very long words " * 30})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "TEXT_TOO_LONG"
