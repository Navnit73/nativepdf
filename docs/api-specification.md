# Versioned API Specifications (`/api/v1`)

PDFMoneky exposes two strictly separated API surfaces:
1. **Internal Python PDF Processing Service (`services/pdf-engine`)** — stateless computational microservice called *only* by Next.js with `X-Internal-Secret` authentication.
2. **SaaS Application & B2B Public API (`apps/web`)** — authenticated via HttpOnly session cookie (browser) or `Authorization: Bearer npdf_live_...` (B2B API key), enforcing RBAC, quotas, rate limits, encrypted storage, and audit logging.

---

## 1. Internal Python PDF Engine API (`http://pdf-engine:8000/api/v1`)

All endpoints return JSON or `application/pdf` / `image/png` streams. Errors follow RFC-7807-style structured payloads:
```json
{
  "error": {
    "code": "XFA_UNSUPPORTED | ENCRYPTED_PDF | INVALID_PDF | FONT_ERROR | PAGE_OUT_OF_RANGE",
    "message": "Human-readable explanation",
    "details": {}
  }
}
```

### 1.1 Health & Validation
- `GET /health` → `{ "status": "ok", "engine_version": "1.0.0", "libraries": { "pikepdf": "...", "pypdfium2": "...", "pdfplumber": "...", "rapidocr": "..." } }`
- `POST /api/v1/validate` (multipart `file`, optional `password`)
  - Validates `%PDF-` header, object graph integrity via `pikepdf`, XFA presence, encryption & permissions, digital signature detection, page count, and scanned-page heuristics.
  - Returns `DocumentDiagnostics`.

### 1.2 Extraction & Rendering
- `POST /api/v1/extract/structure` (multipart `file`, query `pages?: "1,2"` or all)
  - Extracts page dimensions (`width`, `height`, `rotation`), text blocks/lines/spans with exact PDF-point bounding boxes (`x0, y0, x1, y1`, top-left normalized coordinates for web canvas alignment), font name, font size, hex color, bold/italic flags, embedded font subset status, images (`id, bbox, width, height`), and `is_scanned`.
- `POST /api/v1/render/page` (multipart `file`, query `page=1`, `dpi=150`, `format=png`)
  - Renders page via `pypdfium2` to PNG bytes.

### 1.3 Engine 1 — Native Content Editor & Redaction
- `POST /api/v1/edit/native` (multipart `file` + JSON `operations`)
  - Operations supported in a single atomic batch:
    - `replace_text`: `{ type, page, bbox, original_text, new_text, font_name?, font_size?, color_hex?, preserve_style: true }`
    - `replace_paragraph`: `{ type, page, bbox, new_text, font_name?, font_size?, color_hex?, line_height?, align?: "left"|"center"|"right" }`
    - `redact`: `{ type, page, bbox, fill_color_hex?: "#000000", label?: "" }` (true content-stream token & raster pixel stripping)
    - `replace_image`: `{ type, page, bbox, image_base64, mime_type }`
  - Returns JSON `{ pdf_base64, sha256, page_count, applied_operations, fidelity_warnings }`.

### 1.4 Engine 2 — Universal Form Detector & Filler
- `POST /api/v1/forms/detect` (multipart `file`)
  - Detects both interactive AcroForm fields (`source: "acroform"`) and non-interactive visual fields (`source: "visual"`): text lines, boxed inputs, checkboxes, radio buttons, dates, signature boxes, photo placeholders.
  - Returns `{ has_xfa, xfa_warning, fields: DetectedFormField[] }`.
- `POST /api/v1/forms/fill` (multipart `file` + JSON `payload`)
  - `payload`: `{ fields: FormFillEntry[], flatten: boolean }` where each entry specifies `field_id`, `source` (`acroform` | `visual`), `field_type`, `page`, `bbox`, `value` (text, boolean for checkbox, or base64 PNG for signature/photo).
  - Returns `{ pdf_base64, sha256, filled_count, fidelity_warnings }`.

### 1.5 Engine 3 — Scanned PDF OCR & Reconstructor
- `POST /api/v1/ocr/analyze` (multipart `file`, query `pages?`, `dpi=200`)
  - Runs `RapidOCR` across requested/scanned pages; returns recognized text blocks with normalized PDF-point bboxes, confidence scores, estimated foreground/background hex colors, and estimated font size.
- `POST /api/v1/ocr/edit` (multipart `file` + JSON `payload`)
  - `payload`: `{ replacements: [{ page, bbox, new_text, font_size?, color_hex?, background_mode?: "inpaint"|"solid" }], embed_searchable_layer: boolean }`
  - Reconstructs background via OpenCV Telea inpainting, renders replacement text, and writes an invisible searchable PDF text layer (`3 Tr`).
  - Returns `{ pdf_base64, sha256, edited_regions, searchable_pages, fidelity_warnings }`.

### 1.6 Signatures, Annotations, Page Ops & Export
- `POST /api/v1/annotate` (multipart `file` + JSON `annotations`)
  - Supports vector `highlight`, `underline`, `rectangle`, `freehand_ink`, `sticky_note`, `text_callout`, and `signature` (drawn PNG or typed cursive vector) embedded natively into the PDF.
- `POST /api/v1/pages/operate` (multipart `file`, optional `merge_files[]`, JSON `operation`)
  - Operations: `reorder` (`order: number[]`), `rotate` (`pages: number[], degrees: 90|180|270`), `delete` (`pages: number[]`), `extract` (`pages: number[]`), `split` (`ranges: string[]`), `merge`.
- `POST /api/v1/export` (multipart `file` + JSON `options`)
  - Options: `flatten_forms`, `linearize`, `strip_metadata`, `encrypt_user_password?`, `encrypt_owner_password?`, `compress_streams`.
  - Returns `{ pdf_base64, sha256, size_bytes, validation: DocumentDiagnostics }`.

---

## 2. Next.js SaaS & B2B API (`http://web:3000/api/v1`)

### 2.1 Authentication & Account (B2C)
- `POST /api/v1/auth/register` — Create account, issue signed HttpOnly session cookie.
- `POST /api/v1/auth/login` — Authenticate, issue session cookie.
- `POST /api/v1/auth/logout` — Revoke session.
- `GET /api/v1/auth/me` — Current user, plan, quotas, organizations & roles.
- `POST /api/v1/billing/plan` — Upgrade/downgrade B2C/B2B plan (Stripe Checkout ready + instant sandbox switch).

### 2.2 Documents, Versions & Undo/Redo
- `GET /api/v1/documents` — List documents in active personal or org workspace.
- `POST /api/v1/documents` — Upload PDF (`multipart/form-data`), validate magic bytes + size/plan quotas, run Python `/validate`, encrypt & persist v0 original.
- `GET /api/v1/documents/:id` — Metadata, diagnostics, version list, undo/redo availability (`canUndo`, `canRedo`).
- `DELETE /api/v1/documents/:id` — Delete document & encrypted blobs (requires `editor`/`admin`/`owner`).
- `GET /api/v1/documents/:id/file?version=current|original|<n>` — Stream decrypted PDF bytes for PDF.js viewer or download.
- `GET /api/v1/documents/:id/structure` — Proxy extracted structure from Python engine.
- `POST /api/v1/documents/:id/edit/native` — Apply native edits/redactions, store new encrypted version, append `editOperations`, advance `cursorSeq`.
- `POST /api/v1/documents/:id/forms/detect` — Run Universal Form Detector.
- `POST /api/v1/documents/:id/forms/fill` — Apply reviewed form values, save version.
- `POST /api/v1/documents/:id/ocr/analyze` — Run OCR detection on scanned pages.
- `POST /api/v1/documents/:id/ocr/edit` — Apply scanned-PDF inpainting + text replacement + searchable layer.
- `POST /api/v1/documents/:id/annotate` — Apply signatures & annotations natively.
- `POST /api/v1/documents/:id/pages` — Reorder, rotate, delete, extract, or merge pages.
- `POST /api/v1/documents/:id/export` — Export flattened/encrypted/optimized PDF.
- `POST /api/v1/documents/:id/undo` & `POST /api/v1/documents/:id/redo` — Move `cursorSeq` to previous/next version cleanly without losing history.

### 2.3 B2B Organizations, RBAC, Templates, Bulk Jobs & Audit
- `GET /api/v1/orgs` & `POST /api/v1/orgs` — List/create B2B organizations.
- `GET /api/v1/orgs/:orgId/members` / `POST` / `PATCH /:memberId` / `DELETE /:memberId` — RBAC member management (`owner`, `admin`, `editor`, `viewer`).
- `PATCH /api/v1/orgs/:orgId/settings` — Update retention policy (`retentionDays`), quotas, SSO flags.
- `GET /api/v1/orgs/:orgId/api-keys` / `POST` / `DELETE /:keyId` — Create/revoke scoped B2B API keys.
- `GET /api/v1/orgs/:orgId/audit-logs` — Paginated compliance audit trail.
- `GET /api/v1/templates` / `POST /api/v1/templates` — Save/list shared form templates with reviewed field schemas.
- `POST /api/v1/jobs/bulk-fill` & `GET /api/v1/jobs/:jobId` — Queue bulk form-filling batch against a template + JSON rows array, tracking live progress `0–100%`.
- `POST /api/v1/admin/cleanup` — Enforce retention policies & purge expired blobs.
