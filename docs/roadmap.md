# PDFMoneky — Implementation Roadmap & Execution Plan

**Goal:** Deliver a production-ready, zero-AGPL B2C + B2B intelligent PDF editing SaaS with genuine native PDF editing, universal form detection/filling, scanned PDF OCR + background reconstruction, full undo/redo versioning, B2B RBAC/API/bulk jobs/audit logs, and automated unit, integration, visual regression, and browser E2E tests.

**Architecture:** Monorepo containing `services/pdf-engine` (Python 3.13 + FastAPI + `pikepdf` + `pypdfium2` + `pdfplumber` + `pypdf` + `rapidocr-onnxruntime` + OpenCV + ReportLab) and `apps/web` (Next.js App Router + React 19 + TypeScript + Tailwind CSS v4 + shadcn/ui + PDF.js + `react-konva` + MongoDB + Redis + AES-256-GCM S3/local encrypted storage).

**Specs:**
- [Architecture](./architecture.md)
- [Dependency Evaluation & Licensing](./dependency-evaluation.md)
- [Database Schema](./database-schema.md)
- [API Specification](./api-specification.md)

---

## Global Constraints
- **Zero PDF processing in JavaScript:** All PDF parsing, editing, redaction, form detection/filling, OCR, rendering, page ops, and export execute solely in Python (`services/pdf-engine`).
- **Zero AGPLv3 dependencies:** No PyMuPDF / Ghostscript in default build.
- **No overlay-only native editing:** Native text replacement and redaction MUST rewrite the PDF content stream (`pikepdf`) so replaced/redacted text is genuinely absent from text extraction.
- **Honest fidelity reporting:** XFA forms, encrypted restrictions, digital signatures, scanned pages, and subsetted font substitutions MUST be explicitly reported via structured `diagnostics` / `fidelity_warnings`.
- **TDD & Verification:** Every Python engine and Next.js backend module is verified with automated tests and representative PDF fixtures before moving forward.

## Review Focus (Top 5 Real-World Failure Modes Pinned by Tests)
1. **Fake redaction leak:** Redacted text remaining extractable in PDF content streams → pinned by `test_true_redaction_removes_text_from_extraction_and_pixels`.
2. **Subsetted font / Unicode replacement crash:** Replacing text in a PDF with a subsetted font or extended characters without crashing or emitting mojibake → pinned by `test_native_edit_subsetted_font_fallback_emits_fidelity_warning`.
3. **XFA & password-protected PDF handling:** Uploading an XFA form or encrypted PDF silently failing or corrupting output → pinned by `test_validate_reports_xfa_and_encryption_honestly`.
4. **Coordinate system mismatch (PDF bottom-left vs. web top-left):** Click/edit/form coordinates drifting vertically between PDF.js/Konva and Python engines → pinned by visual regression & bounding-box round-trip tests.
5. **Cross-tenant B2B data leak / RBAC bypass:** Viewer editing a document or Member of Org A accessing Org B's document/audit log → pinned by RBAC authorization unit & integration tests.

---

## Phased Delivery Roadmap

### Phase 1 — Monorepo & Infrastructure Scaffolding
- Initialize `pnpm` workspace (`apps/web`), `uv` Python project (`services/pdf-engine`), `docker-compose.yml` (Next.js, FastAPI, MongoDB, Redis, MinIO), `.env.example`, and `.gitignore`.

### Phase 2 — Representative PDF Fixtures & Python Engine Core
- Programmatic fixture generator (`services/pdf-engine/tests/fixtures_factory.py`) producing real test PDFs:
  1. `native_invoice.pdf` — multi-paragraph styled native PDF with embedded image & colored typography.
  2. `acroform_application.pdf` — interactive AcroForm with text fields, checkboxes, dropdown, signature field.
  3. `flat_non_interactive_form.pdf` — flat vector form with underline fields, boxed fields, checkboxes, date, signature box, and photo placeholder.
  4. `scanned_document.pdf` — rasterized scanned document image embedded inside PDF (zero text layer) on textured/tinted background.
  5. `xfa_mock.pdf` & `encrypted.pdf` — edge-case PDFs for honest diagnostic reporting.
- Implement FastAPI app, internal secret middleware, `/health`, `/api/v1/validate`, `/api/v1/extract/structure`, `/api/v1/render/page`, `/api/v1/pages/operate`, `/api/v1/export`.

### Phase 3 — The Three Core Python Editing Engines (TDD)
- **Engine 1 (`native_editor.py`):** CTM/text-matrix content-stream parser/rewriter in `pikepdf`, true text & paragraph replacement with font/color preservation + honest subset fallback warnings, true redaction (text token excision + image pixel scrubbing), native image XObject replacement.
- **Engine 2 (`form_engine.py`):** Unified AcroForm + `pdfplumber` visual geometry detector (labels, underlines, boxes, checkboxes, dates, signatures, photo placeholders) + native AcroForm/vector filler & flattener.
- **Engine 3 (`ocr_engine.py`):** `RapidOCR` bounding-box recognition, foreground color sampling, OpenCV Telea background reconstruction (`cv2.inpaint`), editable text replacement, and searchable invisible text-layer synthesis.
- **Annotations & Signatures (`annotations.py`):** Native vector highlights, shapes, callouts, and image/typed signatures.
- **Visual Regression Suite:** Render before/after pages with `pypdfium2` and verify pixel diffs inside edited rects + zero unintended mutation outside edited rects.

### Phase 4 — Next.js SaaS Backend (B2C + B2B)
- MongoDB repository layer (real `mongodb` driver + zero-config atomic local JSON fallback), Redis sliding-window rate limiter & job queue (real `ioredis` + local fallback), AES-256-GCM encrypted S3/local object storage.
- Auth (`scrypt` + signed HttpOnly session cookies + B2B scoped API keys), B2C subscriptions & quotas, B2B organizations, RBAC (`owner`, `admin`, `editor`, `viewer`), audit logs, retention cleanup, shared templates, bulk form-filling job runner with live progress.
- Full `/api/v1/*` route handlers with upload validation, version history, undo/redo ledger, and secure retry-enabled proxy to Python engine.

### Phase 5 — Interactive Editor UI & B2C/B2B Dashboards
- Next.js App Router + React 19 + Tailwind CSS v4 + shadcn/ui components.
- **Interactive PDF Studio (`/editor/[id]`):**
  - `pdfjs-dist` high-DPI page rendering + synchronized `react-konva` interactive editing stage.
  - Mode switcher: **Native Edit** (click text blocks to edit inline, replace paragraphs, replace images, draw true redactions), **Universal Forms** (auto-detect interactive + flat fields, review/adjust boxes, fill & flatten), **Scanned OCR** (detect OCR boxes, edit text with background inpainting & searchable layer), **Sign & Annotate** (draw/type signature, highlight, shapes, notes), **Pages** (reorder, rotate, delete, split/extract, merge).
  - Live **Fidelity & Diagnostics Inspector** (XFA warnings, font substitutions, scanned-page alerts, digital signature warnings).
  - **Version History + Undo/Redo** toolbar & timeline + Export modal (flatten, strip metadata, password protect).
- **B2C Workspace & Billing (`/dashboard`, `/billing`):** Personal library, drag-and-drop upload, plan quotas & upgrade flow.
- **B2B Admin Console (`/org`, `/templates`, `/bulk`, `/audit`):** Organization switcher, RBAC team management, API keys manager, shared form templates, bulk form-filling CSV/JSON runner with progress bar, retention policy controls, and compliance audit log viewer.

### Phase 6 — Full-Stack Verification
- Run full `pytest` suite (unit, integration, visual regression).
- Run Next.js Vitest suite (auth, RBAC, encryption, undo/redo, quotas) + `pnpm build` / TypeScript check.
- Start live FastAPI + Next.js servers and verify end-to-end user journeys in a real headless Chromium browser via Playwright MCP.
