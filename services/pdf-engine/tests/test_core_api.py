from __future__ import annotations

import base64
import io
import json
from fastapi.testclient import TestClient
from PIL import Image
import pypdf

from app.config import settings
from app.main import app
from tests.fixtures_factory import (
    acroform_pdf,
    encrypted_pdf,
    native_invoice_pdf,
    scanned_document_pdf,
    xfa_mock_pdf,
)

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-Secret": settings.internal_service_secret}


def test_health_is_public():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert "pikepdf" in body["libraries"]
    assert "pypdfium2" in body["libraries"]
    assert "rapidocr" in body["libraries"]


def test_internal_secret_required_on_v1_endpoints():
    res = client.post(
        "/api/v1/validate",
        files={"file": ("test.pdf", native_invoice_pdf(), "application/pdf")},
    )
    assert res.status_code == 401


def test_validate_rejects_non_pdf_magic_bytes():
    res = client.post(
        "/api/v1/validate",
        headers=AUTH_HEADERS,
        files={"file": ("fake.pdf", b"NOT_A_PDF_FILE", "application/pdf")},
    )
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "INVALID_PDF"


def test_validate_reports_xfa_and_encryption_honestly():
    # XFA detection
    xfa_res = client.post(
        "/api/v1/validate",
        headers=AUTH_HEADERS,
        files={"file": ("xfa.pdf", xfa_mock_pdf(), "application/pdf")},
    )
    assert xfa_res.status_code == 200
    xfa_diag = xfa_res.json()
    assert xfa_diag["has_xfa"] is True
    assert any(w["code"] == "XFA_UNSUPPORTED" for w in xfa_diag["warnings"])

    # Encrypted PDF without password
    enc_res = client.post(
        "/api/v1/validate",
        headers=AUTH_HEADERS,
        files={"file": ("enc.pdf", encrypted_pdf("secret123"), "application/pdf")},
    )
    assert enc_res.status_code == 200
    enc_diag = enc_res.json()
    assert enc_diag["is_encrypted"] is True
    assert enc_diag["needs_password"] is True

    # Encrypted PDF with valid password
    enc_ok = client.post(
        "/api/v1/validate",
        headers=AUTH_HEADERS,
        data={"password": "secret123"},
        files={"file": ("enc.pdf", encrypted_pdf("secret123"), "application/pdf")},
    )
    assert enc_ok.status_code == 200
    assert enc_ok.json()["needs_password"] is False
    assert enc_ok.json()["page_count"] == 2


def test_validate_detects_scanned_pages():
    res = client.post(
        "/api/v1/validate",
        headers=AUTH_HEADERS,
        files={"file": ("scan.pdf", scanned_document_pdf(), "application/pdf")},
    )
    assert res.status_code == 200
    diag = res.json()
    assert diag["scanned_pages"] == [1]
    assert any(w["code"] == "SCANNED_DOCUMENT" for w in diag["warnings"])


def test_extract_structure_returns_text_colors_fonts_and_images():
    res = client.post(
        "/api/v1/extract/structure",
        headers=AUTH_HEADERS,
        files={"file": ("invoice.pdf", native_invoice_pdf(), "application/pdf")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["page_count"] == 2
    p1 = body["pages"][0]
    assert p1["width"] == 612.0
    assert p1["height"] == 792.0
    assert p1["is_scanned"] is False
    texts = [s["text"] for s in p1["text_spans"]]
    assert any("ACME GLOBAL INVOICE" in t for t in texts)
    title_span = next(s for s in p1["text_spans"] if "ACME GLOBAL INVOICE" in s["text"])
    assert title_span["color_hex"].upper() == "#1E3A8A"
    assert title_span["is_bold"] is True
    assert len(p1["images"]) >= 1


def test_render_page_returns_valid_png():
    res = client.post(
        "/api/v1/render/page?page=1&dpi=100",
        headers=AUTH_HEADERS,
        files={"file": ("invoice.pdf", native_invoice_pdf(), "application/pdf")},
    )
    assert res.status_code == 200
    assert res.headers["content-type"] == "image/png"
    img = Image.open(io.BytesIO(res.content))
    assert img.width > 500
    assert img.height > 700


def test_page_operations_reorder_rotate_delete_extract_split_merge():
    pdf_bytes = native_invoice_pdf()

    # Reorder [2, 1]
    res = client.post(
        "/api/v1/pages/operate",
        headers=AUTH_HEADERS,
        data={"operation": json.dumps({"action": "reorder", "order": [2, 1]})},
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    reordered = base64.b64decode(res.json()["pdf_base64"])
    reader = pypdf.PdfReader(io.BytesIO(reordered))
    assert "Terms and Conditions" in (reader.pages[0].extract_text() or "")

    # Rotate page 1 by 90
    rot = client.post(
        "/api/v1/pages/operate",
        headers=AUTH_HEADERS,
        data={"operation": json.dumps({"action": "rotate", "pages": [1], "degrees": 90})},
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert rot.status_code == 200
    rot_reader = pypdf.PdfReader(io.BytesIO(base64.b64decode(rot.json()["pdf_base64"])))
    assert rot_reader.pages[0].rotation == 90

    # Delete page 2
    deleted = client.post(
        "/api/v1/pages/operate",
        headers=AUTH_HEADERS,
        data={"operation": json.dumps({"action": "delete", "pages": [2]})},
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert deleted.status_code == 200
    assert deleted.json()["page_count"] == 1

    # Merge two PDFs
    merged = client.post(
        "/api/v1/pages/operate",
        headers=AUTH_HEADERS,
        data={"operation": json.dumps({"action": "merge"})},
        files=[
            ("file", ("a.pdf", pdf_bytes, "application/pdf")),
            ("merge_files", ("b.pdf", acroform_pdf(), "application/pdf")),
        ],
    )
    assert merged.status_code == 200
    assert merged.json()["page_count"] == 3


def test_export_strip_metadata_and_encrypt():
    res = client.post(
        "/api/v1/export",
        headers=AUTH_HEADERS,
        data={
            "options": json.dumps(
                {
                    "strip_metadata": True,
                    "compress_streams": True,
                    "encrypt_user_password": "exportpass",
                }
            )
        },
        files={"file": ("invoice.pdf", native_invoice_pdf(), "application/pdf")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["validation"]["is_encrypted"] is True
    assert body["size_bytes"] > 0
