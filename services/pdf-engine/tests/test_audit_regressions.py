"""Regression tests for bugs found in the Dec 2026 audit."""
import base64
import io
import json

import pikepdf
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from tests.fixtures_factory import acroform_pdf, encrypted_pdf, native_invoice_pdf

client = TestClient(app)
AUTH = {"X-Internal-Secret": settings.internal_service_secret}


def _pages_op(pdf: bytes, op: dict):
    return client.post(
        "/api/v1/pages/operate",
        headers=AUTH,
        data={"operation": json.dumps(op)},
        files={"file": ("t.pdf", pdf, "application/pdf")},
    )


def test_encrypted_pdf_returns_422_not_500():
    res = _pages_op(encrypted_pdf(), {"action": "rotate", "pages": [1], "degrees": 90})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "ENCRYPTED_PDF"


def test_delete_rejects_missing_or_out_of_range_pages():
    assert _pages_op(native_invoice_pdf(), {"action": "delete", "pages": [99]}).status_code == 400
    assert _pages_op(native_invoice_pdf(), {"action": "delete", "pages": []}).status_code == 400
    assert _pages_op(native_invoice_pdf(), {"action": "rotate", "pages": [99], "degrees": 90}).status_code == 400


def test_bad_pages_query_returns_400():
    res = client.post(
        "/api/v1/extract/structure?pages=abc",
        headers=AUTH,
        files={"file": ("t.pdf", native_invoice_pdf(), "application/pdf")},
    )
    assert res.status_code == 400


def test_export_flatten_forms_does_not_crash_and_strip_metadata_leaves_none():
    res = client.post(
        "/api/v1/export",
        headers=AUTH,
        data={"options": json.dumps({"flatten_forms": True, "strip_metadata": True})},
        files={"file": ("a.pdf", acroform_pdf(), "application/pdf")},
    )
    assert res.status_code == 200, res.text
    out = base64.b64decode(res.json()["pdf_base64"])
    with pikepdf.open(io.BytesIO(out)) as pdf:
        assert "/AcroForm" not in pdf.Root
        assert "/Metadata" not in pdf.Root


def test_huge_page_is_refused_before_rendering():
    buf = io.BytesIO()
    with pikepdf.new() as pdf:
        pdf.add_blank_page(page_size=(14400, 14400))
        pdf.save(buf)
    res = client.post(
        "/api/v1/render/page?page=1&dpi=150",
        headers=AUTH,
        files={"file": ("big.pdf", buf.getvalue(), "application/pdf")},
    )
    assert res.status_code == 413
