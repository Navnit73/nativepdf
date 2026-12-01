export type PlanTier = "free" | "pro" | "team" | "business" | "enterprise";
export type OrgRole = "owner" | "admin" | "editor" | "viewer";
export type ApiKeyScope =
  | "documents:read"
  | "documents:write"
  | "forms:fill"
  | "ocr:run"
  | "bulk:run";

export interface BBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface FidelityWarning {
  code: string;
  message: string;
  page?: number | null;
  severity?: "info" | "warning" | "error";
}

export interface DocumentDiagnostics {
  valid: boolean;
  pdf_version: string;
  page_count: number;
  size_bytes: number;
  sha256: string;
  is_encrypted: boolean;
  needs_password: boolean;
  can_modify: boolean;
  has_xfa: boolean;
  has_acroform: boolean;
  has_digital_signatures: boolean;
  repaired?: boolean;
  scanned_pages: number[];
  warnings: FidelityWarning[];
}

export interface TextSpan {
  id: string;
  text: string;
  bbox: BBox;
  font_name: string;
  font_size: number;
  color_hex: string;
  is_bold: boolean;
  is_italic: boolean;
  is_subset_font: boolean;
}

export interface ImageElement {
  id: string;
  name: string;
  bbox: BBox;
  width_px: number;
  height_px: number;
}

export interface PageStructure {
  page: number;
  width: number;
  height: number;
  rotation: number;
  is_scanned: boolean;
  text_spans: TextSpan[];
  images: ImageElement[];
}

export interface ExtractStructureResponse {
  page_count: number;
  pages: PageStructure[];
  diagnostics: DocumentDiagnostics;
}

export type FormFieldType =
  | "text"
  | "textarea"
  | "checkbox"
  | "radio"
  | "dropdown"
  | "date"
  | "email"
  | "phone"
  | "signature"
  | "photo";

export interface DetectedFormField {
  field_id: string;
  name: string;
  label: string;
  source: "acroform" | "visual";
  field_type: FormFieldType;
  page: number;
  bbox: BBox;
  value?: string | boolean | null;
  options: string[];
  required: boolean;
  confidence: number;
}

export interface OcrTextBlock {
  id: string;
  page: number;
  text: string;
  bbox: BBox;
  confidence: number;
  estimated_font_size: number;
  estimated_color_hex: string;
  estimated_bg_hex: string;
}

// --- Database Documents ---

export interface UserDoc {
  _id: string;
  email: string;
  name: string;
  passwordHash: string;
  isGuest?: boolean;
  plan: PlanTier;
  subscriptionStatus: "active" | "trialing" | "past_due" | "canceled";
  storageUsedBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface SessionDoc {
  _id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
}

export interface OrganizationDoc {
  _id: string;
  name: string;
  slug: string;
  ownerUserId: string;
  plan: "team" | "business" | "enterprise";
  seatsLimit: number;
  monthlyOpsLimit: number;
  maxFileSizeMb: number;
  retentionDays: number | null;
  ssoEnforced: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MembershipDoc {
  _id: string;
  orgId: string;
  userId: string;
  userEmail: string;
  userName: string;
  role: OrgRole;
  status: "active" | "invited";
  createdAt: string;
}

export interface ApiKeyDoc {
  _id: string;
  orgId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scopes: ApiKeyScope[];
  rateLimitPerMinute: number;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
  createdByUserId: string;
  createdAt: string;
}

export interface DocumentDoc {
  _id: string;
  workspaceType: "personal" | "organization";
  workspaceId: string;
  ownerUserId: string;
  title: string;
  originalFilename: string;
  mimeType: "application/pdf";
  sizeBytes: number;
  pageCount: number;
  originalVersionId: string;
  currentVersionId: string;
  currentVersionNumber: number;
  cursorSeq: number;
  maxSeq: number;
  diagnostics: DocumentDiagnostics;
  retentionExpiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentVersionDoc {
  _id: string;
  documentId: string;
  versionNumber: number;
  storageKey: string;
  encryptionIv: string;
  encryptionTag: string;
  sha256: string;
  sizeBytes: number;
  pageCount: number;
  engine:
    | "upload"
    | "native_edit"
    | "form_fill"
    | "ocr_edit"
    | "page_ops"
    | "annotate"
    | "restore";
  summary: string;
  fidelityWarnings: FidelityWarning[];
  createdByUserId: string;
  createdAt: string;
}

export interface EditOperationDoc {
  _id: string;
  documentId: string;
  seq: number;
  fromVersionId: string;
  toVersionId: string;
  operationType: string;
  summary: string;
  payload: Record<string, unknown>;
  actorUserId: string;
  createdAt: string;
}

export interface TemplateDoc {
  _id: string;
  workspaceType: "personal" | "organization";
  workspaceId: string;
  name: string;
  description: string;
  sourceDocumentId: string;
  detectedFields: DetectedFormField[];
  tags: string[];
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface JobDoc {
  _id: string;
  workspaceType: "personal" | "organization";
  workspaceId: string;
  createdByUserId: string;
  type: "bulk_form_fill" | "ocr_batch" | "export_batch";
  status: "queued" | "processing" | "completed" | "failed";
  progress: number;
  totalItems: number;
  completedItems: number;
  input: Record<string, unknown>;
  resultDocumentIds: string[];
  error?: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface UsageCounterDoc {
  _id: string;
  workspaceId: string;
  period: string; // YYYY-MM
  operationsCount: number;
  ocrPagesCount: number;
  apiCallsCount: number;
  updatedAt: string;
}

export interface AuditLogDoc {
  _id: string;
  orgId: string;
  actorUserId: string | null;
  actorEmail?: string | null;
  apiKeyId?: string | null;
  action: string;
  resourceType:
    | "document"
    | "template"
    | "organization"
    | "member"
    | "apikey"
    | "job";
  resourceId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}
