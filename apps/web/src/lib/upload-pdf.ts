/** Stages shown while a PDF goes from the user's disk into the editor. */
export type UploadStage = "uploading" | "processing" | "opening";

export interface UploadResult {
  ok: boolean;
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

/**
 * POST a PDF to /api/v1/documents with real upload progress (fetch has no upload progress events).
 * onProgress gets 0-100 while bytes are sent; onStage("processing") fires once the server has the
 * whole file and is validating/analyzing it. Resolves on any HTTP status; rejects only on network failure.
 */
export function uploadPdf(
  form: FormData,
  onProgress: (percent: number) => void,
  onStage: (stage: UploadStage) => void
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/v1/documents");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.upload.onload = () => {
      onProgress(100);
      onStage("processing");
    };
    xhr.onload = () => {
      let data: unknown = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = {};
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data });
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.ontimeout = () => reject(new Error("timeout"));
    xhr.timeout = 180_000; // big scans: upload + server-side analysis
    onStage("uploading");
    xhr.send(form);
  });
}
