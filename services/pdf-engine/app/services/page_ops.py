from __future__ import annotations

import base64
import hashlib
import io

import pikepdf
import pypdf

from app.models.schemas import (
    ExportOptionsRequest,
    ExportResponse,
    PageOperationRequest,
    PdfMutationResponse,
    SplitPdfPart,
    SplitResponse,
)
from app.services.validator import PdfEngineError, inspect_pdf, validate_upload_bytes


def _parse_page_range(spec: str, total: int) -> list[int]:
    pages: list[int] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            start_s, end_s = part.split("-", 1)
            start, end = int(start_s), int(end_s)
            if start < 1 or end > total or start > end:
                raise PdfEngineError("INVALID_RANGE", f"Invalid page range '{spec}' for {total}-page PDF.", 400)
            pages.extend(range(start, end + 1))
        else:
            p = int(part)
            if p < 1 or p > total:
                raise PdfEngineError("PAGE_OUT_OF_RANGE", f"Page {p} out of range (1..{total}).", 400)
            pages.append(p)
    return pages


def operate_pages(
    pdf_bytes: bytes,
    op: PageOperationRequest,
    merge_files: list[bytes] | None = None,
) -> PdfMutationResponse | SplitResponse:
    validate_upload_bytes(pdf_bytes)
    reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
    total = len(reader.pages)

    if op.action == "split":
        if not op.ranges:
            raise PdfEngineError("INVALID_RANGE", "Split action requires at least one page range.", 400)
        parts: list[SplitPdfPart] = []
        for rng in op.ranges:
            indices = _parse_page_range(rng, total)
            writer = pypdf.PdfWriter()
            for pno in indices:
                writer.add_page(reader.pages[pno - 1])
            buf = io.BytesIO()
            writer.write(buf)
            raw = buf.getvalue()
            parts.append(
                SplitPdfPart(
                    label=f"pages_{rng.replace(',', '_')}",
                    page_count=len(indices),
                    pdf_base64=base64.b64encode(raw).decode("ascii"),
                    sha256=hashlib.sha256(raw).hexdigest(),
                )
            )
        return SplitResponse(parts=parts)

    writer = pypdf.PdfWriter()

    if op.action == "reorder":
        if not op.order or sorted(op.order) != list(range(1, total + 1)):
            raise PdfEngineError(
                "INVALID_ORDER",
                f"Reorder requires a permutation of 1..{total}.",
                400,
            )
        for pno in op.order:
            writer.add_page(reader.pages[pno - 1])

    elif op.action == "rotate":
        target = set(op.pages or range(1, total + 1))
        for idx, page in enumerate(reader.pages, start=1):
            if idx in target:
                page.rotate(op.degrees)
            writer.add_page(page)

    elif op.action == "delete":
        to_delete = set(op.pages)
        remaining = [idx for idx in range(1, total + 1) if idx not in to_delete]
        if not remaining:
            raise PdfEngineError("CANNOT_DELETE_ALL", "Cannot delete all pages of a PDF.", 400)
        for idx in remaining:
            writer.add_page(reader.pages[idx - 1])

    elif op.action == "extract":
        if not op.pages:
            raise PdfEngineError("NO_PAGES_SELECTED", "Extract requires at least one page number.", 400)
        for pno in op.pages:
            if pno < 1 or pno > total:
                raise PdfEngineError("PAGE_OUT_OF_RANGE", f"Page {pno} out of range (1..{total}).", 400)
            writer.add_page(reader.pages[pno - 1])

    elif op.action == "merge":
        for page in reader.pages:
            writer.add_page(page)
        for extra in merge_files or []:
            validate_upload_bytes(extra)
            extra_reader = pypdf.PdfReader(io.BytesIO(extra))
            for page in extra_reader.pages:
                writer.add_page(page)

    out_buf = io.BytesIO()
    writer.write(out_buf)
    raw = out_buf.getvalue()

    return PdfMutationResponse(
        pdf_base64=base64.b64encode(raw).decode("ascii"),
        sha256=hashlib.sha256(raw).hexdigest(),
        size_bytes=len(raw),
        page_count=len(writer.pages),
        applied_operations=1,
        fidelity_warnings=[],
    )


def export_pdf(pdf_bytes: bytes, options: ExportOptionsRequest) -> ExportResponse:
    validate_upload_bytes(pdf_bytes)

    with pikepdf.open(io.BytesIO(pdf_bytes)) as pdf:
        if options.flatten_forms:
            # Flatten Widget annotations into static page content streams where appearance streams exist
            for page in pdf.pages:
                annots = page.get("/Annots")
                if not annots:
                    continue
                kept = pikepdf.Array()
                for annot in annots:
                    if annot.get("/Subtype") == pikepdf.Name("/Widget"):
                        ap = annot.get("/AP")
                        rect = annot.get("/Rect")
                        if ap is not None and "/N" in ap and rect is not None:
                            ap_n = ap["/N"]
                            if isinstance(ap_n, pikepdf.Stream):
                                x0, y0 = float(rect[0]), float(rect[1])
                                res = page.get("/Resources")
                                if res is None:
                                    res = pikepdf.Dictionary()
                                    page["/Resources"] = res
                                if "/XObject" not in res:
                                    res["/XObject"] = pikepdf.Dictionary()
                                xobj_name = f"/FlatW{len(res['/XObject'])}"
                                res["/XObject"][pikepdf.Name(xobj_name)] = pdf.copy_foreign(ap_n) if ap_n.is_indirect else ap_n
                                draw_cmd = f"\nq 1 0 0 1 {x0:.2f} {y0:.2f} cm {xobj_name} Do Q\n".encode("ascii")
                                page.contents_add(pdf.make_stream(draw_cmd))
                        continue
                    kept.append(annot)
                page["/Annots"] = kept
            if "/AcroForm" in pdf.Root:
                del pdf.Root["/AcroForm"]

        if options.strip_metadata:
            if "/Metadata" in pdf.Root:
                del pdf.Root["/Metadata"]
            with pdf.open_metadata() as meta:
                for key in list(meta.keys()):
                    del meta[key]
            for key in list(pdf.docinfo.keys()):
                del pdf.docinfo[key]

        save_kwargs: dict = {
            "linearize": options.linearize,
            "compress_streams": options.compress_streams,
            "object_stream_mode": pikepdf.ObjectStreamMode.generate if options.compress_streams else pikepdf.ObjectStreamMode.preserve,
        }

        if options.encrypt_user_password or options.encrypt_owner_password:
            save_kwargs["encryption"] = pikepdf.Encryption(
                user=options.encrypt_user_password or "",
                owner=options.encrypt_owner_password or options.encrypt_user_password or "nativepdf-owner",
                R=6,
            )

        out = io.BytesIO()
        pdf.save(out, **save_kwargs)
        raw = out.getvalue()

    diag = inspect_pdf(raw, password=options.encrypt_user_password or "")
    return ExportResponse(
        pdf_base64=base64.b64encode(raw).decode("ascii"),
        sha256=hashlib.sha256(raw).hexdigest(),
        size_bytes=len(raw),
        page_count=diag.page_count,
        validation=diag,
    )
