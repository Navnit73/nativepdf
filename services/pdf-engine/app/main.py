from __future__ import annotations

import hmac
import json
import os
import threading
from typing import Optional

import pdfplumber
import pikepdf
import pypdf
import pypdfium2
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.responses import JSONResponse, Response

from app.config import settings
from app.models.schemas import (
    AnnotateRequest,
    DocumentDiagnostics,
    ExportOptionsRequest,
    ExportResponse,
    ExtractStructureResponse,
    FormDetectResponse,
    FormFillRequest,
    NativeEditRequest,
    OcrAnalyzeResponse,
    OcrEditRequest,
    PageOperationRequest,
    PdfMutationResponse,
)
from app.services.annotations import apply_annotations
from app.services.extractor import extract_structure
from app.services.form_engine import detect_form_fields, fill_form_fields
from app.services.native_editor import apply_native_edits
from app.services.ocr_engine import analyze_scanned_pdf, edit_scanned_pdf
from app.services.page_ops import export_pdf, operate_pages
from app.services.renderer import render_page_png
from app.services.validator import PdfEngineError, inspect_pdf


def _be_a_good_neighbour() -> None:
    """The VPS is shared with other sites: yield CPU to them, and be the first OOM victim instead of them."""
    try:
        os.nice(5)
    except OSError:
        pass
    try:
        with open("/proc/self/oom_score_adj", "w") as f:  # Linux only; raising it needs no privileges
            f.write("500")
    except OSError:
        pass


_be_a_good_neighbour()

app = FastAPI(
    title="PDFMonkey Processing Engine",
    version=settings.engine_version,
    description="Zero-AGPL commercial-grade Python PDF processing microservice.",
)


@app.exception_handler(PdfEngineError)
async def pdf_engine_error_handler(_request: Request, exc: PdfEngineError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": exc.code,
                "message": exc.message,
                "details": exc.details,
            }
        },
    )


@app.exception_handler(pikepdf.PasswordError)
@app.exception_handler(pypdf.errors.FileNotDecryptedError)
async def encrypted_pdf_handler(_request: Request, _exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={"error": {"code": "ENCRYPTED_PDF", "message": "This PDF is password-protected. Remove the password first.", "details": {}}},
    )


@app.exception_handler(pikepdf.PdfError)
@app.exception_handler(pypdf.errors.PdfReadError)
@app.exception_handler(pypdfium2.PdfiumError)
async def corrupt_pdf_handler(_request: Request, _exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=400,
        content={"error": {"code": "CORRUPT_PDF", "message": "This PDF is damaged or could not be read.", "details": {}}},
    )


def _read_upload(file: UploadFile) -> bytes:
    """Reads at most the size limit + 1 byte so oversized uploads are rejected without loading them whole."""
    max_bytes = settings.max_upload_mb * 1024 * 1024
    raw = file.file.read(max_bytes + 1)
    if len(raw) > max_bytes:
        raise PdfEngineError("FILE_TOO_LARGE", f"File exceeds maximum allowed size of {settings.max_upload_mb} MB.", 413)
    return raw


def _parse_pages_query(pages: Optional[str]) -> Optional[list[int]]:
    if not pages:
        return None
    try:
        return [int(p.strip()) for p in pages.split(",") if p.strip()]
    except ValueError as exc:
        raise PdfEngineError("INVALID_PAGES", "pages must be a comma-separated list of page numbers.", 400) from exc


def verify_internal_secret(x_internal_secret: Optional[str] = Header(default=None)) -> None:
    if not x_internal_secret or not hmac.compare_digest(
        x_internal_secret.encode("utf-8"),
        settings.internal_service_secret.encode("utf-8"),
    ):
        raise HTTPException(status_code=401, detail="Unauthorized internal service request")


_ocr_slots = threading.BoundedSemaphore(settings.ocr_concurrency)


def limit_ocr():
    # Bounds CPU/RAM-heavy OCR; excess requests wait 30s then get 503 instead of piling up.
    if not _ocr_slots.acquire(timeout=30):
        raise HTTPException(status_code=503, detail="OCR busy, retry shortly", headers={"Retry-After": "10"})
    try:
        yield
    finally:
        _ocr_slots.release()


@app.get("/health")
async def health() -> dict:
    return {
        "status": "ok",
        "engine_version": settings.engine_version,
        "agpl_free": True,
        "libraries": {
            "pikepdf": pikepdf.__version__,
            "pypdfium2": getattr(pypdfium2, "__version__", "installed"),
            "pdfplumber": pdfplumber.__version__,
            "pypdf": pypdf.__version__,
            "rapidocr": "onnxruntime",
        },
    }


@app.post(
    "/api/v1/validate",
    response_model=DocumentDiagnostics,
    dependencies=[Depends(verify_internal_secret)],
)
def validate_endpoint(
    file: UploadFile = File(...),
    password: str = Form(default=""),
) -> DocumentDiagnostics:
    raw = _read_upload(file)
    return inspect_pdf(raw, password=password)


@app.post(
    "/api/v1/extract/structure",
    response_model=ExtractStructureResponse,
    dependencies=[Depends(verify_internal_secret)],
)
def extract_structure_endpoint(
    file: UploadFile = File(...),
    pages: Optional[str] = Query(default=None),
    password: str = Form(default=""),
) -> ExtractStructureResponse:
    raw = _read_upload(file)
    pages_filter = _parse_pages_query(pages)
    return extract_structure(raw, pages_filter=pages_filter, password=password)


@app.post(
    "/api/v1/render/page",
    dependencies=[Depends(verify_internal_secret)],
)
def render_page_endpoint(
    file: UploadFile = File(...),
    page: int = Query(default=1, ge=1),
    dpi: int = Query(default=150, ge=36, le=300),
    password: str = Form(default=""),
) -> Response:
    raw = _read_upload(file)
    png = render_page_png(raw, page=page, dpi=dpi, password=password)
    return Response(content=png, media_type="image/png")


@app.post(
    "/api/v1/edit/native",
    response_model=PdfMutationResponse,
    dependencies=[Depends(verify_internal_secret)],
)
def native_edit_endpoint(
    file: UploadFile = File(...),
    operations: str = Form(...),
) -> PdfMutationResponse:
    raw = _read_upload(file)
    try:
        req = NativeEditRequest.model_validate(json.loads(operations))
    except Exception as exc:
        raise PdfEngineError("INVALID_PAYLOAD", f"Invalid native edit payload: {exc}", 400) from exc
    return apply_native_edits(raw, req)


@app.post(
    "/api/v1/forms/detect",
    response_model=FormDetectResponse,
    dependencies=[Depends(verify_internal_secret)],
)
def forms_detect_endpoint(
    file: UploadFile = File(...),
) -> FormDetectResponse:
    raw = _read_upload(file)
    return detect_form_fields(raw)


@app.post(
    "/api/v1/forms/fill",
    response_model=PdfMutationResponse,
    dependencies=[Depends(verify_internal_secret)],
)
def forms_fill_endpoint(
    file: UploadFile = File(...),
    payload: str = Form(...),
) -> PdfMutationResponse:
    raw = _read_upload(file)
    try:
        req = FormFillRequest.model_validate(json.loads(payload))
    except Exception as exc:
        raise PdfEngineError("INVALID_PAYLOAD", f"Invalid form fill payload: {exc}", 400) from exc
    return fill_form_fields(raw, req)


@app.post(
    "/api/v1/ocr/analyze",
    response_model=OcrAnalyzeResponse,
    dependencies=[Depends(verify_internal_secret), Depends(limit_ocr)],
)
def ocr_analyze_endpoint(
    file: UploadFile = File(...),
    pages: Optional[str] = Query(default=None),
    dpi: int = Query(default=200, ge=100, le=300),
) -> OcrAnalyzeResponse:
    raw = _read_upload(file)
    pages_filter = _parse_pages_query(pages)
    return analyze_scanned_pdf(raw, pages_filter=pages_filter, dpi=dpi)


@app.post(
    "/api/v1/ocr/edit",
    response_model=PdfMutationResponse,
    dependencies=[Depends(verify_internal_secret), Depends(limit_ocr)],
)
def ocr_edit_endpoint(
    file: UploadFile = File(...),
    payload: str = Form(...),
) -> PdfMutationResponse:
    raw = _read_upload(file)
    try:
        req = OcrEditRequest.model_validate(json.loads(payload))
    except Exception as exc:
        raise PdfEngineError("INVALID_PAYLOAD", f"Invalid OCR edit payload: {exc}", 400) from exc
    return edit_scanned_pdf(raw, req)


@app.post(
    "/api/v1/annotate",
    response_model=PdfMutationResponse,
    dependencies=[Depends(verify_internal_secret)],
)
def annotate_endpoint(
    file: UploadFile = File(...),
    annotations: str = Form(...),
) -> PdfMutationResponse:
    raw = _read_upload(file)
    try:
        req = AnnotateRequest.model_validate(json.loads(annotations))
    except Exception as exc:
        raise PdfEngineError("INVALID_PAYLOAD", f"Invalid annotation payload: {exc}", 400) from exc
    return apply_annotations(raw, req)


@app.post(
    "/api/v1/pages/operate",
    dependencies=[Depends(verify_internal_secret)],
)
def pages_operate_endpoint(
    file: UploadFile = File(...),
    operation: str = Form(...),
    merge_files: list[UploadFile] = File(default=[]),
):
    raw = _read_upload(file)
    try:
        op_req = PageOperationRequest.model_validate(json.loads(operation))
    except Exception as exc:
        raise PdfEngineError("INVALID_PAYLOAD", f"Invalid page operation payload: {exc}", 400) from exc
    if len(merge_files) > 20:
        raise PdfEngineError("TOO_MANY_FILES", "At most 20 files can be merged at once.", 400)
    extras = [_read_upload(mf) for mf in merge_files]
    return operate_pages(raw, op_req, merge_files=extras)


@app.post(
    "/api/v1/export",
    response_model=ExportResponse,
    dependencies=[Depends(verify_internal_secret)],
)
def export_endpoint(
    file: UploadFile = File(...),
    options: str = Form(default="{}"),
) -> ExportResponse:
    raw = _read_upload(file)
    try:
        opt_req = ExportOptionsRequest.model_validate(json.loads(options))
    except Exception as exc:
        raise PdfEngineError("INVALID_PAYLOAD", f"Invalid export options payload: {exc}", 400) from exc
    return export_pdf(raw, opt_req)
