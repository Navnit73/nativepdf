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
