# Dependency Evaluation & Commercial Licensing Analysis

**Evaluation Date:** December 2026  
**Target Environment:** Python 3.12+ (tested on Python 3.13 / macOS arm64 & Linux x86_64/arm64), Node.js 24, React 19, Next.js App Router, Tailwind CSS v4.

---

## 1. Commercial Licensing Risk Assessment (Why Zero-AGPL Matters)

PDFMonkey is a **closed-source commercial B2C/B2B SaaS platform**. Under the **GNU Affero General Public License v3 (AGPLv3)** Section 13 (Remote Network Interaction), deploying an AGPLv3 library inside a server-side microservice accessed by users over HTTP legally obligates the operator to disclose the full corresponding source code of the SaaS application under AGPLv3—unless a paid commercial license is purchased from the copyright holder.

| Library | License | SaaS Commercial Risk | Decision |
| :--- | :--- | :--- | :--- |
| **PyMuPDF (`fitz`)** | Dual: **AGPLv3** / Commercial (Artifex) | **HIGH (Blocker without paid license)** — Section 13 triggers for SaaS backends. | **Rejected for default core** (adapter seam preserved for optional enterprise Artifex-licensed builds). |
| **`pikepdf`** | **MPL-2.0** (weak file-level copyleft; wraps QPDF Apache-2.0) | **Safe** — proprietary SaaS code may import/link `pikepdf` freely; only direct edits to `pikepdf` files themselves remain MPL-2.0. | **Adopted (Core PDF object/stream surgery & redaction).** |
| **`pypdfium2`** | **Apache-2.0 / BSD-3-Clause** (wraps Google PDFium) | **Safe** — fully permissive for commercial SaaS. | **Adopted (High-speed rendering, thumbnails, text extraction).** |
| **`pypdf`** | **BSD-3-Clause** | **Safe** — fully permissive. | **Adopted (Merge, split, rotate, page ops, AcroForm helpers).** |
| **`pdfplumber`** | **MIT** (wraps `pdfminer.six` MIT) | **Safe** — fully permissive. | **Adopted (Precision geometry, lines/rects, tables, visual form detection).** |
| **`rapidocr-onnxruntime`** | **Apache-2.0** (ONNX Runtime MIT + PP-OCRv4 Apache-2.0 models) | **Safe** — fully permissive, tiny footprint, Python 3.13 wheels. | **Adopted (Primary OCR detection & recognition engine).** |
| **`PaddleOCR`** | **Apache-2.0** | **Safe**, but heavy framework dependency (`paddlepaddle` >1GB, friction on macOS arm64 / Python 3.13). | **Deferred** — RapidOCR runs identical PP-OCRv4 weights via ONNX Runtime at 3–5× lower memory and faster cold start. |
| **`OCRmyPDF`** | **MPL-2.0** (external deps: Ghostscript AGPLv3, Tesseract Apache-2.0, qpdf Apache-2.0) | **MEDIUM** — OCRmyPDF itself is MPL-2.0, **but its default Ghostscript dependency is AGPLv3**! | **Rejected for default core** — avoids hidden AGPLv3 via Ghostscript; searchable PDF text-layer synthesis is built natively with `pikepdf` + `reportlab` + `RapidOCR`. |
| **`opencv-python-headless`** | **Apache-2.0** | **Safe** — fully permissive. | **Adopted (Scanned PDF background inpainting, deskew, foreground color sampling).** |
| **`reportlab`** | **BSD** | **Safe** — fully permissive. | **Adopted (Clean vector text/form/annotation/searchable-layer PDF stream generation).** |
| **`fontTools`** | **MIT** | **Safe** — fully permissive. | **Adopted (Font metrics, glyph coverage checks, subset inspection).** |
| **`pdfjs-dist` (PDF.js)** | **Apache-2.0** | **Safe** — fully permissive. | **Adopted (Frontend read-only rendering & text selection layer).** |
| **`konva` / `react-konva` v19** | **MIT** | **Safe** — fully permissive, native React 19 support. | **Adopted (Frontend interactive editing canvas).** |

---

## 2. Detailed Technical Comparison by Capability

### 2.1 Rendering & Rasterization
- **PyMuPDF:** ~15–25 ms/page at 150 DPI, AGPLv3.
- **`pypdfium2` (Selected):** ~20–35 ms/page at 150 DPI via Google's C++ PDFium engine. Ships prebuilt wheels for macOS arm64 and Linux x86_64/arm64 on Python 3.13. Zero external system binaries (`poppler`/`gs`) required.

### 2.2 Native Content Editing, Redaction & Structural Repair
- **PyMuPDF:** Provides high-level `add_redact_annot()` + `apply_redactions()`, which strips intersecting text/image regions automatically, but carries AGPLv3.
- **`pikepdf` (Selected):** Built on QPDF (C++). Unrivaled for PDF structural repair, lossless stream preservation, incremental/linearized saves, XMP/Info metadata, encryption (AES-256), and deterministic content-stream parsing (`parse_content_stream` / `unparse_content_stream`).
- **Engineering trade-off:** `pikepdf` does not ship a turnkey text-layout engine, so PDFMonkey implements a dedicated graphics-state tracker (`CTM` + `Tm`/`Td`/`Tf`/`rg`) on top of `pikepdf` + `pdfplumber` geometry + `reportlab` stream synthesis. This gives us **genuine operator-level text removal, true redaction, and font-matched reconstruction** with zero AGPL exposure and full transparency when subsetted fonts require metric-matched substitution.

### 2.3 Layout & Universal Form Field Detection
- **`pdfplumber` (Selected):** Exposes every character (`chars`), word (`words`), vector line (`lines`), rectangle (`rects`), and curve (`curves`) with sub-point precision. Ideal for detecting underline blanks, form grid cells, boxed text fields, checkboxes (`6–18 pt` squares), signature boxes, and photo placeholders on non-interactive flat PDFs.
- **`pypdf` + `pikepdf` (Selected):** Reads and updates interactive AcroForm `/Fields`, `/Widget` annotations, `/NeedAppearances`, and detects `/XFA` streams reliably.

### 2.4 OCR & Scanned Document Reconstruction
- **`rapidocr-onnxruntime` (Selected):**
  - Cold start: ~0.5s; memory footprint: ~150–300 MB; executes PP-OCRv4 detection + direction classification + recognition via ONNX Runtime (ARM NEON on Apple Silicon, AVX2/CUDA on Linux).
  - Returns quad bounding polygons + confidence scores per text line/word, enabling tight masks for OpenCV Telea inpainting (`cv2.inpaint`) so edited text blends seamlessly onto reconstructed paper/colored backgrounds.
- **Why not Tesseract / OCRmyPDF:** Tesseract has weaker accuracy on stylized forms/rotated tables, spawns external OS processes, and OCRmyPDF invokes Ghostscript (AGPLv3) for PDF/A and rasterization.

### 2.5 Frontend Workspace
- **Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4 + shadcn/ui:** Modern SSR/API routes, first-class React 19 support, CSS-first `@theme` tokens in Tailwind v4, accessible Radix/shadcn primitives.
- **`pdfjs-dist` (v5/v6) + `konva` / `react-konva` (v19):** PDF.js renders crisp, pixel-accurate pages (and selectable text spans) onto an HTML5 canvas; `react-konva` layers interactive bounding-box handles, drag/resize transformers, redaction marquees, form-field review overlays, signature placement, and annotations on top in synchronized PDF-point coordinates. All edits serialize into typed JSON operations sent to the Python FastAPI engine—**never** mutating PDFs in JavaScript.

---

## 3. Infrastructure & Runtime Dependencies

| Layer | Production Target | Zero-Config Local Dev Fallback |
| :--- | :--- | :--- |
| Primary Database | MongoDB 7+ (`mongodb` official Node driver) | Atomic JSON-backed collection store (`.data/db/`) when `MONGODB_URI` is unset |
| Cache, Rate Limits & Jobs | Redis 7+ (`ioredis`) | In-process sliding-window limiter & persistent job store when `REDIS_URL` is unset |
| Object Storage | S3-compatible (AWS S3 / Cloudflare R2 / MinIO via `@aws-sdk/client-s3`) with AES-256-GCM envelope encryption | Local AES-256-GCM encrypted blob store (`.data/storage/`) when `S3_BUCKET` is unset |
| Deployment | `docker-compose.yml` (Next.js + FastAPI + MongoDB + Redis + MinIO) | `pnpm dev` + `uv run uvicorn` locally with zero external daemons required |
