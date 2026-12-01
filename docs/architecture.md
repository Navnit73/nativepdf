# NativePDF — System Architecture

## 1. Architectural Principles

NativePDF is a commercially viable B2C and B2B SaaS PDF editing platform designed around four strict architectural invariants:

1. **Zero PDF Processing in JavaScript:** Next.js owns authentication, RBAC, organizations, billing, quotas, document metadata, version history, audit trails, and interactive UI. Every computational PDF operation—parsing, extraction, native content-stream editing, redaction, form detection/filling, OCR, background inpainting, page manipulation, validation, and export—runs exclusively inside the Python 3.12+ FastAPI microservice (`services/pdf-engine`).
2. **Zero-AGPL Commercial Core:** No AGPLv3 dependencies (such as PyMuPDF/MuPDF) are bundled in the default SaaS stack, eliminating Section 13 network-copyleft exposure. All core Python and JavaScript libraries use permissive (MIT, BSD-3-Clause, Apache-2.0) or file-level weak-copyleft (MPL-2.0) licenses.
3. **Genuine Editing Over Overlay Fakes:**
   - **Native PDF Editor** parses and rewrites PDF content streams (`pikepdf`), surgically removing original glyphs/operators inside the target bounding region and inserting replacement text operators with matched font, size, color, and position—or cleanly embedding a metric-compatible fallback font when the source font is subsetted and missing required glyphs, while reporting exact fidelity diagnostics.
   - **True Redaction** strips intersecting text tokens (`Tj`, `TJ`, `'`, `"`) and crops/removes underlying raster pixels before drawing the redaction fill, guaranteeing sensitive text cannot be extracted or copied out of the exported PDF.
   - **Scanned PDF Editor** runs RapidOCR (`PP-OCRv4` via ONNX Runtime) to recover text boxes, reconstructs the clean page background via OpenCV inpainting (`cv2.inpaint`) around modified regions, renders matched replacement text, and writes an invisible searchable PDF text layer (`3 Tr`).
4. **Immutable Originals & Auditable Version Ledger:** Original uploaded PDFs are never mutated in place. Every edit batch produces an operation record (supporting full undo/redo and rollback) and a materialized version object stored with AES-256-GCM envelope encryption.

---

## 2. High-Level System Topology

```mermaid
flowchart TB
    subgraph Client["Browser Client (React 19 + Next.js App Router)"]
        UI["shadcn/ui + Tailwind v4 Workspace"]
        PDFJS["PDF.js (Read-Only Canvas & Text Layer)"]
        Konva["Konva / react-konva (Interactive Selection, Forms, Signatures, Redaction UI)"]
    end

    subgraph Web["Next.js App Server (apps/web)"]
        Auth["Auth & Session / B2B API Key Guard"]
        RBAC["B2B Org & RBAC Policy Engine"]
        Billing["B2C/B2B Plans, Quotas & Rate Limiter"]
        DocSvc["Document, Version, Undo/Redo & Template Service"]
        BulkQ["Background Job Queue & Progress Tracker"]
        Proxy["Signed Internal PDF Engine Client"]
    end

    subgraph Engine["Python FastAPI Microservice (services/pdf-engine)"]
        API["Versioned REST API (/api/v1/*)"]
        Val["Validator & Diagnostics (XFA, Encryption, Scanned Detection)"]
        Ext["Extractor (pypdfium2 + pdfplumber)"]
        Native["Native Content-Stream Editor & True Redactor (pikepdf + reportlab)"]
        Forms["Universal Form Detector & AcroForm/Flat Filler (pdfplumber + pikepdf + pypdf)"]
        OCR["Scanned PDF OCR & Inpainting Reconstructor (RapidOCR + OpenCV)"]
        Pages["Page Operations, Signatures, Annotations & Export (pypdf + pikepdf)"]
    end

    subgraph Infra["Data & Storage Infrastructure"]
        Mongo[("MongoDB\n(Users, Orgs, Docs, Ops, Versions, Audit, Jobs)")]
        Redis[("Redis\n(Rate Limits, Job Queue, Progress Pub/Sub)")]
        S3[("Encrypted Object Storage\n(S3 / R2 / MinIO / Local Encrypted FS)")]
    end

    Client <--> Web
    Web <--> Mongo
    Web <--> Redis
    Web <--> S3
    Proxy <-->|"Internal HTTP + X-Service-Secret + Request ID"| API
    API --> Val & Ext & Native & Forms & OCR & Pages
```

---

## 3. The Three Core Editing Engines

### 3.1 Engine 1: Native PDF Content Editor (`services/pdf-engine/app/services/native_editor.py`)

**Pipeline:**
1. **Structural Inspection:** `pdfplumber` and `pypdfium2` extract page dimensions, rotation, character/word/line bounding boxes, font names, font sizes, and RGB/CMYK/Gray fill colors. `pikepdf` inspects page `/Resources /Font` dictionaries to detect Base14 vs. TrueType/Type0 subsetted fonts (`ABCDEF+FontName`).
2. **Content-Stream Surgery:**
   - Parses page `/Contents` via `pikepdf.parse_content_stream(page)` while executing a deterministic PDF graphics-state machine tracking the Current Transformation Matrix (`cm`, `q`, `Q`), text matrix (`BT`, `ET`, `Tm`, `Td`, `TD`, `T*`, `TL`), font state (`Tf`), and fill color (`rg`, `RG`, `g`, `G`, `k`, `K`, `sc`, `scn`).
   - Locates text-showing operators (`Tj`, `TJ`, `'`, `"`) whose computed user-space bounding boxes intersect a `replace_text`, `replace_paragraph`, or `redact` operation.
   - **True Removal:** Excises the matched text operators directly from the content stream (rather than painting a white rectangle over extractable text). For partial-span matches inside a `TJ` array or `Tj` string, splits or filters the exact glyph run.
   - **Reconstruction:** Re-inserts replacement text at the exact baseline/bounding box with preserved color, size, alignment, and line wrapping (for multi-line paragraph replacement).
   - **Font Fidelity Strategy:**
     1. If the original font is a non-subsetted standard/WinAnsi font supporting all replacement characters, reuse the original `/Font` resource directly (`fidelity = "exact_font"`).
     2. If the original font is subsetted (missing glyphs for new characters) or uses a custom CID encoding, resolve the closest metric-compatible TrueType/Base14 family (serif/sans/mono + bold/italic weight match), embed it cleanly via ReportLab/pikepdf XObject merge, and emit a structured `FidelityWarning` (`code = "FONT_SUBSTITUTED"`) naming the original and fallback fonts.
3. **Native Image Replacement:** Replaces an existing Image XObject (`/XObject` stream) in-place or injects a new Image XObject inside the target bounding box with explicit aspect-ratio handling.
4. **True Redaction:** Removes intersecting text operators from the content stream, masks intersecting raster regions inside Image XObjects so redacted pixels are permanently destroyed, strips matching metadata/annotations inside the rect, and draws the opaque redaction fill.

### 3.2 Engine 2: Universal PDF Form Filler (`services/pdf-engine/app/services/form_engine.py`)

Handles **both** interactive AcroForm PDFs and flat/non-interactive PDFs (government forms, invoices, HR packets, scanned applications):

1. **Interactive AcroForm Detection:** Inspects `/AcroForm /Fields` and page `/Annots` (`/Subtype /Widget`) via `pikepdf`/`pypdf` to extract field names, types (`text`, `checkbox`, `radio`, `dropdown`, `signature`, `date`), coordinates, current values, options, and required flags. Flags **XFA** (`/AcroForm /XFA`) transparently as unsupported for dynamic XFA scripting while offering static fallback rendering diagnostics.
2. **Non-Interactive Visual Form Detection (`pdfplumber` + heuristic layout analyzer):**
   - **Underline / Fill-in Lines:** Detects horizontal vector lines/edges and underscore runs (`____`) preceded or subtended by labels (e.g., `Name: ________`, `Date: ___/___/___`).
   - **Boxed Input Fields:** Detects rectangular vector borders (`rects`/`curves`) that are empty or contain prompt captions, classifying width/height ratios into single-line text boxes, multi-line comment areas, **photo placeholders** (portrait/square large boxes near "Photo", "Headshot", "Attach Photo"), and **signature boxes** (wide boxes near "Signature", "Sign here", "Authorized").
   - **Checkboxes & Radio Circles:** Detects small square vector boxes (`6pt–18pt`) or Unicode ballot glyphs (`☐`, `□`, `○`) paired with adjacent option text.
   - **Semantic Type Classification:** Infers `date`, `email`, `phone`, `signature`, `checkbox`, `photo`, or `text` from nearby label text and geometry, assigning confidence scores (`0.0–1.0`) so users can review, adjust, approve, or delete detected fields on the Konva canvas before filling.
3. **Unified Filling & Flattening:**
   - AcroForm fields update native `/V` values and regenerate `/AP` appearance streams (with optional flatten-to-content-stream on export).
   - Non-interactive fields write crisp vector text, vector checkmarks, or embedded signature/photo images directly into the page content stream aligned to the detected baseline and box padding.

### 3.3 Engine 3: Scanned PDF Editor (`services/pdf-engine/app/services/ocr_engine.py`)

1. **Scanned Page Detection:** Classifies a page as scanned/image-only when extractable text character count is below threshold (`< 15` chars) while large raster Image XObjects cover `> 60%` of the page area.
2. **OCR & Bounding-Box Detection:** Renders page at high DPI (default `200–300 DPI`) via `pypdfium2` and runs `RapidOCR` (ONNX Runtime PP-OCRv4) to return word/line polygons, normalized PDF-point bounding boxes, recognized text, and confidence scores.
3. **Background Reconstruction & Text Replacement:**
   - Crops the page image, builds a dilated binary mask over the edited text bounding box, and runs `cv2.inpaint(..., cv2.INPAINT_TELEA)` (plus local border-median sampling fallback for uniform backgrounds) to cleanly erase the scanned glyphs while preserving paper texture, shading, lines, and watermarks.
   - Estimates original text foreground color (darkest percentile pixels inside the original glyph mask) and font height from box geometry, draws the replacement text cleanly (or inserts native vector PDF text over the inpainted raster background), and embeds a searchable invisible PDF text layer (`Tr 3`) for all OCR-detected regions so the resulting PDF is searchable and selectable.

---

## 4. Security, Isolation & Operational Safeguards

- **Upload Validation:** Magic-byte verification (`%PDF-`), strict size limits per plan (Free: 15 MB, Pro: 100 MB, Enterprise: 500 MB), page-count limits, PDF structural bomb checks (excessive object/stream expansion ratios, malformed xref recovery via `pikepdf`).
- **Encryption at Rest:** Object storage wraps every stored PDF version and attachment using AES-256-GCM with per-object random IV and authenticated tag.
- **Internal Service Boundary:** Python FastAPI requires `X-Internal-Secret` (constant-time comparison) on all `/api/v1/*` endpoints except `/health`. Runs statelessly using isolated temporary working directories (`tempfile.TemporaryDirectory`) that are scrubbed immediately in `finally` blocks after every request.
- **Rate Limiting & Retries:** Sliding-window Redis rate limits (with in-memory dev fallback) keyed by user/org/API-key; idempotent exponential-backoff retries between Next.js and Python engine; background job queue with progress tracking (`0–100%`) for bulk processing and multi-page OCR.
- **Retention & Cleanup:** Organization-configurable retention policies (`retentionDays`, e.g., 7/30/90/365 days) enforced via MongoDB TTL metadata + scheduled cleanup endpoint/job purging expired encrypted blobs.
- **Honest Capability Reporting:** Every inspection and mutation response carries a structured `diagnostics` payload reporting:
  - `has_xfa`: dynamic XFA forms detected (explicitly flagged as read-only/unsupported for live XFA script reflow)
  - `is_encrypted` / `permissions`: owner/user password & modification restrictions
  - `has_digital_signatures`: warns that editing invalidates existing cryptographic signatures
  - `is_scanned`: recommends switching to Scanned OCR Engine
  - `fidelity_warnings`: subsetted font fallbacks, unsupported annotations, or complex vector overlap notices.
