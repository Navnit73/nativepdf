import { env } from "./env";
import type {
  DetectedFormField,
  DocumentDiagnostics,
  ExtractStructureResponse,
  FidelityWarning,
  OcrTextBlock,
} from "./types";

export class PdfEngineClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
  }
}

export interface PdfMutationResult {
  pdf_base64: string;
  sha256: string;
  size_bytes: number;
  page_count: number;
  applied_operations: number;
  fidelity_warnings: FidelityWarning[];
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxRetries = 2
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 90_000);
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timeout);
      if (res.status >= 502 && res.status <= 504 && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
      }
    }
  }
  throw new PdfEngineClientError(
    503,
    "PDF_ENGINE_UNAVAILABLE",
    `Python PDF processing microservice unreachable at ${env.pdfEngineUrl}: ${String(lastErr)}`
  );
}

async function postPdfForm<T>(
  endpoint: string,
  pdfBytes: Buffer,
  filename: string,
  extraFields?: Record<string, string>,
  extraFiles?: Array<{ field: string; filename: string; bytes: Buffer }>
): Promise<T> {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(pdfBytes)], { type: "application/pdf" }),
    filename || "document.pdf"
  );
  if (extraFields) {
    for (const [k, v] of Object.entries(extraFields)) {
      form.append(k, v);
    }
  }
  if (extraFiles) {
    for (const ef of extraFiles) {
      form.append(
        ef.field,
        new Blob([new Uint8Array(ef.bytes)], { type: "application/pdf" }),
        ef.filename
      );
    }
  }

  const res = await fetchWithRetry(`${env.pdfEngineUrl}${endpoint}`, {
    method: "POST",
    headers: { "X-Internal-Secret": env.internalServiceSecret },
    body: form,
  });

  if (!res.ok) {
    let errBody: { error?: { code?: string; message?: string; details?: Record<string, unknown> }; detail?: string } = {};
    try {
      errBody = await res.json();
    } catch {
      // ignore non-json error
    }
    throw new PdfEngineClientError(
      res.status,
      errBody.error?.code || "PDF_ENGINE_ERROR",
      errBody.error?.message || errBody.detail || `PDF engine failed (${res.status})`,
      errBody.error?.details
    );
  }
  return (await res.json()) as T;
}

export const pdfEngineClient = {
  async health(): Promise<{ status: string; engine_version?: string; agpl_free?: boolean; libraries?: Record<string, string> }> {
    const res = await fetchWithRetry(`${env.pdfEngineUrl}/health`, { method: "GET" }, 1);
    return res.json();
  },

  validate(pdfBytes: Buffer, filename = "document.pdf", password = ""): Promise<DocumentDiagnostics> {
    return postPdfForm<DocumentDiagnostics>("/api/v1/validate", pdfBytes, filename, password ? { password } : undefined);
  },

  extractStructure(pdfBytes: Buffer, filename = "document.pdf", pages?: string): Promise<ExtractStructureResponse> {
    const qs = pages ? `?pages=${encodeURIComponent(pages)}` : "";
    return postPdfForm<ExtractStructureResponse>(`/api/v1/extract/structure${qs}`, pdfBytes, filename);
  },

  editNative(pdfBytes: Buffer, operations: unknown[], filename = "document.pdf"): Promise<PdfMutationResult> {
    return postPdfForm<PdfMutationResult>("/api/v1/edit/native", pdfBytes, filename, {
      operations: JSON.stringify({ operations }),
    });
  },

  detectForms(pdfBytes: Buffer, filename = "document.pdf"): Promise<{
    has_xfa: boolean;
    xfa_warning: string | null;
    fields: DetectedFormField[];
    fidelity_warnings: FidelityWarning[];
  }> {
    return postPdfForm("/api/v1/forms/detect", pdfBytes, filename);
  },

  fillForms(pdfBytes: Buffer, payload: { fields: unknown[]; flatten: boolean }, filename = "document.pdf"): Promise<PdfMutationResult> {
    return postPdfForm<PdfMutationResult>("/api/v1/forms/fill", pdfBytes, filename, {
      payload: JSON.stringify(payload),
    });
  },

  analyzeOcr(pdfBytes: Buffer, filename = "document.pdf", dpi = 200): Promise<{
    pages_analyzed: number[];
    blocks: OcrTextBlock[];
    fidelity_warnings: FidelityWarning[];
  }> {
    return postPdfForm(`/api/v1/ocr/analyze?dpi=${dpi}`, pdfBytes, filename);
  },

  editOcr(pdfBytes: Buffer, payload: { replacements: unknown[]; embed_searchable_layer: boolean; dpi?: number }, filename = "document.pdf"): Promise<PdfMutationResult> {
    return postPdfForm<PdfMutationResult>("/api/v1/ocr/edit", pdfBytes, filename, {
      payload: JSON.stringify(payload),
    });
  },

  annotate(pdfBytes: Buffer, annotations: unknown[], filename = "document.pdf"): Promise<PdfMutationResult> {
    return postPdfForm<PdfMutationResult>("/api/v1/annotate", pdfBytes, filename, {
      annotations: JSON.stringify({ annotations }),
    });
  },

  operatePages(
    pdfBytes: Buffer,
    operation: Record<string, unknown>,
    filename = "document.pdf",
    mergeFiles?: Array<{ filename: string; bytes: Buffer }>
  ): Promise<PdfMutationResult & { parts?: Array<{ label: string; page_count: number; pdf_base64: string; sha256: string }> }> {
    return postPdfForm(
      "/api/v1/pages/operate",
      pdfBytes,
      filename,
      { operation: JSON.stringify(operation) },
      mergeFiles?.map((m) => ({ field: "merge_files", filename: m.filename, bytes: m.bytes }))
    );
  },

  exportPdf(pdfBytes: Buffer, options: Record<string, unknown>, filename = "document.pdf"): Promise<{
    pdf_base64: string;
    sha256: string;
    size_bytes: number;
    page_count: number;
    validation: DocumentDiagnostics;
  }> {
    return postPdfForm("/api/v1/export", pdfBytes, filename, {
      options: JSON.stringify(options),
    });
  },
};
