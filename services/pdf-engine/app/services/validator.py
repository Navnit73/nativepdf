from __future__ import annotations

import hashlib
import io
from typing import Optional

import pdfplumber
import pikepdf

from app.config import settings
from app.models.schemas import DocumentDiagnostics, FidelityWarning


class PdfEngineError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400, details: Optional[dict] = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}


# ~50 MP keeps one rendered page well under 200 MB of RGB(A) memory.
MAX_RENDER_PIXELS = 50_000_000


def check_render_size(width_pt: float, height_pt: float, scale: float) -> None:
    if (width_pt * scale) * (height_pt * scale) > MAX_RENDER_PIXELS:
        raise PdfEngineError("PAGE_TOO_LARGE", "This page is too large to render. Try a lower resolution.", 413)


def validate_upload_bytes(data: bytes) -> None:
    if not data:
        raise PdfEngineError("EMPTY_FILE", "Uploaded file is empty.", 400)
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise PdfEngineError(
            "FILE_TOO_LARGE",
            f"File exceeds maximum allowed size of {settings.max_upload_mb} MB.",
            413,
            {"max_mb": settings.max_upload_mb, "size_bytes": len(data)},
        )
    # ISO 32000 allows %PDF- header within first 1024 bytes
    if b"%PDF-" not in data[:1024]:
        raise PdfEngineError("INVALID_PDF", "File does not contain a valid %PDF- header.", 400)


def _has_digital_signatures(pdf: pikepdf.Pdf) -> bool:
    acroform = pdf.Root.get("/AcroForm")
    if acroform is not None and "/Fields" in acroform:
        for field in acroform["/Fields"]:
            try:
                if field.get("/FT") == pikepdf.Name("/Sig"):
                    return True
                if "/V" in field and isinstance(field["/V"], pikepdf.Dictionary):
                    if "/ByteRange" in field["/V"] or field["/V"].get("/Type") == pikepdf.Name("/Sig"):
                        return True
            except Exception:
                continue
    for page in pdf.pages:
        annots = page.get("/Annots")
        if annots is None:
            continue
        for annot in annots:
            try:
                if annot.get("/FT") == pikepdf.Name("/Sig"):
                    return True
            except Exception:
                continue
    return False


def _detect_scanned_pages(pdf_bytes: bytes, password: str = "") -> list[int]:
    scanned: list[int] = []
    try:
        with pdfplumber.open(io.BytesIO(pdf_bytes), password=password or None) as doc:
            for idx, page in enumerate(doc.pages, start=1):
                page_area = float(page.width or 1) * float(page.height or 1)
                text = (page.extract_text() or "").strip()
                if len(text) >= 15:
                    continue
                img_area = 0.0
                for img in page.images:
                    w = abs(float(img.get("x1", 0)) - float(img.get("x0", 0)))
                    h = abs(float(img.get("bottom", 0)) - float(img.get("top", 0)))
                    img_area += w * h
                if page_area > 0 and (img_area / page_area) >= 0.50:
                    scanned.append(idx)
    except Exception:
        pass
    return scanned


def inspect_pdf(pdf_bytes: bytes, password: str = "") -> DocumentDiagnostics:
    validate_upload_bytes(pdf_bytes)
    sha256 = hashlib.sha256(pdf_bytes).hexdigest()
    warnings: list[FidelityWarning] = []

    try:
        pdf = pikepdf.open(io.BytesIO(pdf_bytes), password=password)
    except pikepdf.PasswordError:
        warnings.append(
            FidelityWarning(
                code="ENCRYPTED_PASSWORD_REQUIRED",
                message="This PDF is password-protected. Provide the document password to unlock editing.",
                severity="warning",
            )
        )
        return DocumentDiagnostics(
            valid=True,
            size_bytes=len(pdf_bytes),
            sha256=sha256,
            is_encrypted=True,
            needs_password=True,
            can_modify=False,
            warnings=warnings,
        )
    except pikepdf.PdfError as exc:
        raise PdfEngineError("CORRUPT_PDF", f"PDF could not be parsed: {exc}", 400) from exc

    with pdf:
        is_encrypted = bool(pdf.is_encrypted)
        can_modify = True
        if is_encrypted:
            try:
                can_modify = bool(pdf.allow.modify_other or pdf.allow.modify_form)
            except Exception:
                can_modify = False
            if not can_modify:
                warnings.append(
                    FidelityWarning(
                        code="MODIFICATION_RESTRICTED",
                        message="Document permissions restrict modification; owner password may be required.",
                        severity="warning",
                    )
                )

        acroform = pdf.Root.get("/AcroForm")
        has_acroform = acroform is not None
        has_xfa = bool(acroform is not None and "/XFA" in acroform)
        if has_xfa:
            warnings.append(
                FidelityWarning(
                    code="XFA_UNSUPPORTED",
                    message=(
                        "Dynamic XFA form detected. Standard PDF editors cannot execute dynamic XFA scripts; "
                        "static visual inspection is supported, but live XFA reflow is unsupported."
                    ),
                    severity="warning",
                )
            )

        has_sigs = _has_digital_signatures(pdf)
        if has_sigs:
            warnings.append(
                FidelityWarning(
                    code="DIGITAL_SIGNATURES_PRESENT",
                    message="Existing cryptographic digital signatures detected. Editing this PDF will invalidate existing signatures.",
                    severity="warning",
                )
            )

        page_count = len(pdf.pages)
        pdf_version = str(pdf.pdf_version)

        # Normalize bytes for pdfplumber if unlocked with password
        scan_bytes = pdf_bytes
        if is_encrypted and password:
            unlocked = io.BytesIO()
            pdf.save(unlocked)
            scan_bytes = unlocked.getvalue()

        scanned_pages = _detect_scanned_pages(scan_bytes)
        if scanned_pages:
            warnings.append(
                FidelityWarning(
                    code="SCANNED_DOCUMENT",
                    message=(
                        f"Pages {', '.join(map(str, scanned_pages))} appear to be scanned images with no native text layer. "
                        "Use the Scanned OCR Editor for background reconstruction and text replacement."
                    ),
                    severity="info",
                )
            )

        return DocumentDiagnostics(
            valid=True,
            pdf_version=pdf_version,
            page_count=page_count,
            size_bytes=len(pdf_bytes),
            sha256=sha256,
            is_encrypted=is_encrypted,
            needs_password=False,
            can_modify=can_modify,
            has_xfa=has_xfa,
            has_acroform=has_acroform,
            has_digital_signatures=has_sigs,
            scanned_pages=scanned_pages,
            warnings=warnings,
        )
