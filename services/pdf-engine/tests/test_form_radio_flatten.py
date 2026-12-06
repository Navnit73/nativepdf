"""Radio groups fill per widget; flatten keeps fields the request didn't touch."""
import base64
import io
import json

import pdfplumber
import pikepdf
from fastapi.testclient import TestClient
from reportlab.pdfgen import canvas

from app.config import settings
from app.main import app

client = TestClient(app)
AUTH = {"X-Internal-Secret": settings.internal_service_secret}


def _form_pdf() -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(612, 792))
    form = c.acroForm
    c.drawString(72, 720, "Plan:")
    form.radio(name="plan", value="basic", selected=False, x=120, y=710, size=14)
    form.radio(name="plan", value="pro", selected=False, x=200, y=710, size=14)
    form.textfield(name="company", value="Acme Ltd", x=120, y=650, width=200, height=20)
    form.textfield(name="city", value="", x=120, y=600, width=200, height=20)
    c.save()
    return buf.getvalue()


def _detect(pdf: bytes) -> list[dict]:
    res = client.post("/api/v1/forms/detect", headers=AUTH, files={"file": ("f.pdf", pdf, "application/pdf")})
    assert res.status_code == 200, res.text
    return res.json()["fields"]


def _fill(pdf: bytes, entries: list[dict], flatten: bool) -> bytes:
    res = client.post(
        "/api/v1/forms/fill",
        headers=AUTH,
        data={"payload": json.dumps({"fields": entries, "flatten": flatten})},
        files={"file": ("f.pdf", pdf, "application/pdf")},
    )
    assert res.status_code == 200, res.text
    return base64.b64decode(res.json()["pdf_base64"])


def _entry(field: dict, value) -> dict:
    keys = ("field_id", "name", "source", "field_type", "page", "bbox")
    return {**{k: field[k] for k in keys}, "value": value}


def test_selecting_one_radio_turns_on_only_that_widget():
    pdf = _form_pdf()
    radios = [f for f in _detect(pdf) if f["field_type"] == "radio"]
    assert len(radios) == 2
    basic, pro = sorted(radios, key=lambda f: f["bbox"]["x0"])
    out = _fill(pdf, [_entry(basic, False), _entry(pro, True)], flatten=False)

    with pikepdf.open(io.BytesIO(out)) as doc:
        widgets = sorted(
            (a for a in doc.pages[0].Annots if a.get("/FT") == "/Btn" or a.get("/Parent") is not None),
            key=lambda a: float(a.Rect[0]),
        )
        states = [str(w.get("/AS")) for w in widgets]
        assert states == ["/Off", "/pro"], states
        assert str(widgets[1].Parent.V) == "/pro"


def test_flatten_keeps_values_of_untouched_fields():
    pdf = _form_pdf()
    city = next(f for f in _detect(pdf) if f["name"] == "city")
    out = _fill(pdf, [_entry(city, "Leeds")], flatten=True)

    with pdfplumber.open(io.BytesIO(out)) as doc:
        text = doc.pages[0].extract_text() or ""
    assert "Leeds" in text
    assert "Acme Ltd" in text  # untouched field must survive flattening
    with pikepdf.open(io.BytesIO(out)) as doc:
        assert "/AcroForm" not in doc.Root
