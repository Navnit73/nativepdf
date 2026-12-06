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


def _ink_pixels(pdf_bytes: bytes, bbox: dict, dpi: int = 144) -> int:
    """Dark pixels actually rendered inside bbox (pt). Extraction can't tell visible from invisible text."""
    import numpy as np
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(pdf_bytes)
    gray = np.array(doc[0].render(scale=dpi / 72).to_pil().convert("L"))
    doc.close()
    s = dpi / 72
    crop = gray[int(bbox["y0"] * s) : int(bbox["y1"] * s) + 1, int(bbox["x0"] * s) : int(bbox["x1"] * s) + 1]
    return int((crop < 110).sum())


def test_ocr_edit_replacement_text_is_visible_with_searchable_layer():
    # Regression: the invisible text layer ("3 Tr") leaked into the replacement text, so edits vanished.
    pdf_bytes = scanned_document_pdf()
    analyze = client.post(
        "/api/v1/ocr/analyze?dpi=180",
        headers=AUTH_HEADERS,
        files={"file": ("scan.pdf", pdf_bytes, "application/pdf")},
    ).json()
    target = next(b for b in analyze["blocks"] if "1,250" in b["text"] or "Balance" in b["text"])
    payload = {
        "embed_searchable_layer": True,
        "dpi": 180,
        "replacements": [
            {
                "page": 1,
                "bbox": target["bbox"],
                "new_text": "Balance Due: $0.00",
                "font_size": target["estimated_font_size"],
                "color_hex": target["estimated_color_hex"],
            }
        ],
    }
    res = client.post(
        "/api/v1/ocr/edit",
        headers=AUTH_HEADERS,
        data={"payload": json.dumps(payload)},
        files={"file": ("scan.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    out = base64.b64decode(res.json()["pdf_base64"])
    assert _ink_pixels(out, target["bbox"]) > 50, "replacement text must be drawn visibly"


def test_ocr_restores_spaces_between_words():
    analyze = client.post(
        "/api/v1/ocr/analyze?dpi=180",
        headers=AUTH_HEADERS,
        files={"file": ("scan.pdf", scanned_document_pdf(), "application/pdf")},
    ).json()
    multi_word = [b["text"] for b in analyze["blocks"] if len(b["text"]) > 12]
    assert multi_word and all(" " in t for t in multi_word), multi_word
