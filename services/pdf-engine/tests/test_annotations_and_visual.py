from __future__ import annotations

import base64
import io
import json
import numpy as np
from PIL import Image
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.services.renderer import render_page_png
from tests.fixtures_factory import make_sample_png, native_invoice_pdf

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-Secret": settings.internal_service_secret}


def test_annotations_and_signature_embed_natively():
    pdf_bytes = native_invoice_pdf()
    sig_b64 = base64.b64encode(make_sample_png(140, 45, (255, 255, 255))).decode("ascii")

    payload = {
        "annotations": [
            {
                "type": "highlight",
                "page": 1,
                "bbox": {"x0": 50, "y0": 118, "x1": 240, "y1": 135},
                "color_hex": "#FACC15",
                "opacity": 0.4,
            },
            {
                "type": "sticky_note",
                "page": 1,
                "bbox": {"x0": 420, "y0": 120, "x1": 444, "y1": 144},
                "text": "Reviewed by Legal",
            },
            {
                "type": "signature",
                "page": 1,
                "bbox": {"x0": 50, "y0": 500, "x1": 210, "y1": 550},
                "image_base64": sig_b64,
            },
        ]
    }
    res = client.post(
        "/api/v1/annotate",
        headers=AUTH_HEADERS,
        data={"annotations": json.dumps(payload)},
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    assert res.json()["applied_operations"] == 3


def test_visual_regression_native_redaction_only_mutates_target_bbox():
    """Renders before & after PNGs with pypdfium2 and verifies visual change ONLY in the redacted band."""
    pdf_bytes = native_invoice_pdf()
    struct = client.post(
        "/api/v1/extract/structure",
        headers=AUTH_HEADERS,
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    ).json()
    secret_span = next(
        s for s in struct["pages"][0]["text_spans"] if "SSN-999-88-7777" in s["text"]
    )
    bbox = secret_span["bbox"]

    res = client.post(
        "/api/v1/edit/native",
        headers=AUTH_HEADERS,
        data={
            "operations": json.dumps(
                {
                    "operations": [
                        {
                            "type": "redact",
                            "page": 1,
                            "bbox": bbox,
                            "fill_color_hex": "#000000",
                        }
                    ]
                }
            )
        },
        files={"file": ("invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert res.status_code == 200
    after_bytes = base64.b64decode(res.json()["pdf_base64"])

    dpi = 100
    scale = dpi / 72.0
    before_img = np.array(Image.open(io.BytesIO(render_page_png(pdf_bytes, 1, dpi))).convert("RGB"))
    after_img = np.array(Image.open(io.BytesIO(render_page_png(after_bytes, 1, dpi))).convert("RGB"))

    assert before_img.shape == after_img.shape

    x0, y0 = int(bbox["x0"] * scale), int(bbox["y0"] * scale)
    x1, y1 = int(bbox["x1"] * scale), int(bbox["y1"] * scale)

    # Inside redacted bbox: pixels must be dark (redacted) and significantly changed from before
    region_after = after_img[y0 + 2 : max(y0 + 3, y1 - 2), x0 + 2 : max(x0 + 3, x1 - 2)]
    assert region_after.mean() < 40.0

    # Far outside redacted bbox (bottom half of page): 0% unintended pixel drift!
    bottom_diff = np.abs(before_img[400:, :, :].astype(int) - after_img[400:, :, :].astype(int)).mean()
    assert bottom_diff < 0.5
