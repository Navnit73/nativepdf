from __future__ import annotations

import base64
import io
import json
import pdfplumber
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.fixtures_factory import scanned_document_pdf

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-Secret": settings.internal_service_secret}


def test_ocr_analyze_detects_scanned_text_and_bounding_boxes():
    pdf_bytes = scanned_document_pdf()
    res = client.post(
        "/api/v1/ocr/analyze?dpi=180",
        headers=AUTH_HEADERS,
        files={"file": ("scan.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["pages_analyzed"] == [1]
    blocks = body["blocks"]
    assert len(blocks) >= 3
    joined = " ".join(b["text"] for b in blocks)
    assert "SCANNED" in joined.upper() or "CONTRACT" in joined.upper()
    assert "John Smith" in joined or "Smith" in joined
    assert "1,250" in joined or "Balance" in joined


def test_ocr_edit_inpaints_background_replaces_text_and_adds_searchable_layer():
    pdf_bytes = scanned_document_pdf()
    analyze = client.post(
        "/api/v1/ocr/analyze?dpi=180",
        headers=AUTH_HEADERS,
        files={"file": ("scan.pdf", pdf_bytes, "application/pdf")},
    ).json()

    balance_block = next(
        b for b in analyze["blocks"] if "1,250" in b["text"] or "Balance" in b["text"]
    )
    edit_payload = {
        "embed_searchable_layer": True,
        "dpi": 180,
        "replacements": [
            {
                "page": 1,
                "bbox": balance_block["bbox"],
                "new_text": "Balance Due: $0.00 (PAID)",
                "background_mode": "inpaint",
            }
        ],
    }
    res = client.post(
        "/api/v1/ocr/edit",
        headers=AUTH_HEADERS,
        data={"payload": json.dumps(edit_payload)},
        files={"file": ("scan.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    body = res.json()
    out_bytes = base64.b64decode(body["pdf_base64"])

    # Output PDF must now have searchable text including our replacement AND untouched OCR text!
    with pdfplumber.open(io.BytesIO(out_bytes)) as doc:
        extracted = doc.pages[0].extract_text() or ""
    assert "Balance Due: $0.00 (PAID)" in extracted
    assert "Smith" in extracted or "CONTRACT" in extracted.upper()
