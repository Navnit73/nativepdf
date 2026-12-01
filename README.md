# NativePDF — Intelligent PDF Editor SaaS (B2C & B2B)

A production-ready, zero-AGPL commercial SaaS PDF editor built with **Next.js 16 (App Router, React 19, TypeScript, Tailwind CSS v4, shadcn/ui, PDF.js, Konva)** and an isolated **Python 3.12+ FastAPI** PDF processing microservice.

## Key Differentiators
- **Genuine Native PDF Content Editor (`pikepdf` + `pdfplumber` + `reportlab`):** Parses and rewrites PDF content streams with real CTM/text-matrix tracking. Replaces text and reflows paragraphs natively, swaps images, and performs **true redaction** (permanently removing intersecting text tokens and raster pixels rather than painting a black box over extractable text).
- **Universal PDF Form Filler (`pikepdf` + `pdfplumber` + `pypdf`):** Automatically detects interactive AcroForm fields **and** non-interactive flat visual fields (underlines, boxed inputs, checkboxes, dates, signature boxes, photo placeholders) for user review, filling, flattening, and reusable B2B bulk templates.
- **Scanned PDF Editor (`rapidocr-onnxruntime` + OpenCV + `pypdfium2`):** Runs PP-OCRv4 via ONNX Runtime, reconstructs backgrounds with OpenCV Telea inpainting (`cv2.inpaint`), draws crisp vector replacement text, and embeds an invisible searchable PDF text layer (`3 Tr`).
- **Zero-AGPL Commercial Stack:** Avoids AGPLv3 dependencies (PyMuPDF/Ghostscript). See [docs/dependency-evaluation.md](docs/dependency-evaluation.md).
- **B2C & B2B Platform:** Personal & multi-tenant organization workspaces, RBAC (`owner`, `admin`, `editor`, `viewer`), scoped B2B API keys, shared form templates, bulk form-fill job queue with live progress, immutable v0 originals + full undo/redo versioning, AES-256-GCM encrypted object storage, retention cleanup, and compliance audit logs.

## Documentation
- [System Architecture](docs/architecture.md)
- [Dependency Evaluation & Commercial Licensing](docs/dependency-evaluation.md)
- [MongoDB Database Schema](docs/database-schema.md)
- [Versioned API Specification (`/api/v1`)](docs/api-specification.md)
- [Implementation Roadmap](docs/roadmap.md)

## Local Quickstart (Zero External Daemons Required)

### 1. Start the Python PDF Processing Engine (Port 8000)
```bash
cd services/pdf-engine
uv sync
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 2. Start the Next.js Web Application (Port 3000)
```bash
cd apps/web
pnpm install
pnpm dev
```

Open `http://localhost:3000`. Without `MONGODB_URI` / `REDIS_URL` / `S3_BUCKET`, the Next.js server automatically uses encrypted local storage (`.data/storage/`), atomic local JSON collections (`.data/db/`), and an in-process sliding-window limiter. For production or Docker with MongoDB, Redis, and MinIO:
```bash
docker compose up --build
```

## Automated Test Suites
```bash
# Python PDF Engine (21 unit, integration, OCR, form, redaction & visual regression tests)
cd services/pdf-engine && uv run pytest -v

# Next.js SaaS Core (AES-256-GCM encryption, RBAC/cross-tenant isolation, undo/redo, rate limits, retention)
cd apps/web && pnpm vitest run
```
# nativepdf
