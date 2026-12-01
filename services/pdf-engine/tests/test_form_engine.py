from __future__ import annotations

import base64
import io
import json
import pdfplumber
import pypdf
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.fixtures_factory import (
    acroform_pdf,
    flat_non_interactive_form_pdf,
    make_sample_png,
    xfa_mock_pdf,
)

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-Secret": settings.internal_service_secret}


def test_detects_interactive_acroform_fields_and_fills_them():
    pdf_bytes = acroform_pdf()
    det = client.post(
        "/api/v1/forms/detect",
        headers=AUTH_HEADERS,
        files={"file": ("acro.pdf", pdf_bytes, "application/pdf")},
    )
    assert det.status_code == 200
    body = det.json()
    assert body["has_xfa"] is False
    fields = body["fields"]
    names = {f["name"]: f for f in fields}
    assert "full_name" in names
    assert "work_email" in names
    assert "agree_policy" in names
    assert names["agree_policy"]["field_type"] == "checkbox"
    assert names["work_email"]["field_type"] == "email"
    assert names["start_date"]["field_type"] == "date"

    fill_payload = {
        "flatten": False,
        "fields": [
            {
                "field_id": names["full_name"]["field_id"],
                "name": "full_name",
                "source": "acroform",
                "field_type": "text",
                "page": 1,
                "bbox": names["full_name"]["bbox"],
                "value": "Elena Vance",
            },
            {
                "field_id": names["work_email"]["field_id"],
                "name": "work_email",
                "source": "acroform",
                "field_type": "email",
                "page": 1,
                "bbox": names["work_email"]["bbox"],
                "value": "elena@acme.io",
            },
            {
                "field_id": names["agree_policy"]["field_id"],
                "name": "agree_policy",
                "source": "acroform",
                "field_type": "checkbox",
                "page": 1,
                "bbox": names["agree_policy"]["bbox"],
                "value": True,
            },
        ],
    }
    fill_res = client.post(
        "/api/v1/forms/fill",
        headers=AUTH_HEADERS,
        data={"payload": json.dumps(fill_payload)},
        files={"file": ("acro.pdf", pdf_bytes, "application/pdf")},
    )
    assert fill_res.status_code == 200
    out_bytes = base64.b64decode(fill_res.json()["pdf_base64"])

    reader = pypdf.PdfReader(io.BytesIO(out_bytes))
    form_values = reader.get_fields() or {}
    assert form_values["full_name"].get("/V") == "Elena Vance"
    assert form_values["work_email"].get("/V") == "elena@acme.io"


def test_detects_non_interactive_flat_form_fields_and_fills_all_types():
    pdf_bytes = flat_non_interactive_form_pdf()
    det = client.post(
        "/api/v1/forms/detect",
        headers=AUTH_HEADERS,
        files={"file": ("flat.pdf", pdf_bytes, "application/pdf")},
    )
    assert det.status_code == 200
    fields = det.json()["fields"]
    types_found = {f["field_type"] for f in fields}

    # Must detect underline/box text fields, email, date, checkboxes, signature box, and photo placeholder!
    assert "checkbox" in types_found
    assert "signature" in types_found
    assert "photo" in types_found
    assert "date" in types_found
    assert "email" in types_found
    assert len(fields) >= 7

    # Fill text, checkbox, signature image, and photo placeholder
    sig_b64 = base64.b64encode(make_sample_png(160, 40, (255, 255, 255))).decode("ascii")
    photo_b64 = base64.b64encode(make_sample_png(100, 120, (59, 130, 246))).decode("ascii")

    entries = []
    for f in fields:
        if f["field_type"] == "checkbox":
            val = True
        elif f["field_type"] == "signature":
            val = sig_b64
        elif f["field_type"] == "photo":
            val = photo_b64
        elif f["field_type"] == "email":
            val = "visitor@example.com"
        elif f["field_type"] == "date":
            val = "2026-12-01"
        else:
            val = "Alex Mercer"
        entries.append(
            {
                "field_id": f["field_id"],
                "name": f["name"],
                "source": "visual",
                "field_type": f["field_type"],
                "page": f["page"],
                "bbox": f["bbox"],
                "value": val,
            }
        )

    fill_res = client.post(
        "/api/v1/forms/fill",
        headers=AUTH_HEADERS,
        data={"payload": json.dumps({"fields": entries, "flatten": True})},
        files={"file": ("flat.pdf", pdf_bytes, "application/pdf")},
    )
    assert fill_res.status_code == 200
    out_bytes = base64.b64decode(fill_res.json()["pdf_base64"])
    with pdfplumber.open(io.BytesIO(out_bytes)) as doc:
        extracted = doc.pages[0].extract_text() or ""
    assert "visitor@example.com" in extracted
    assert "2026-12-01" in extracted
    assert "Alex Mercer" in extracted


def test_detect_reports_xfa_limitation():
    det = client.post(
        "/api/v1/forms/detect",
        headers=AUTH_HEADERS,
        files={"file": ("xfa.pdf", xfa_mock_pdf(), "application/pdf")},
    )
    assert det.status_code == 200
    body = det.json()
    assert body["has_xfa"] is True
    assert body["xfa_warning"] is not None
