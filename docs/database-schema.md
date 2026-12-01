# MongoDB Database Schema

All application state, tenancy, RBAC, billing, document versions, undo/redo ledgers, templates, background jobs, and audit trails reside in MongoDB (owned exclusively by the Next.js backend). Raw PDF binaries are never stored in MongoDB documents; they are stored encrypted (AES-256-GCM) in object storage and referenced by `storageKey` + `sha256`.

---

## 1. Collections Overview

| Collection | Purpose | Key Indexes |
| :--- | :--- | :--- |
| `users` | B2C & B2B user accounts, credentials, personal subscription tier | `email` (unique), `stripeCustomerId` |
| `sessions` | Authenticated browser sessions (opaque token hash) | `tokenHash` (unique), `expiresAt` (TTL) |
| `organizations` | B2B tenant workspaces, plans, retention policies, quotas | `slug` (unique), `ownerUserId` |
| `memberships` | User ↔ Organization RBAC mapping (`owner`, `admin`, `editor`, `viewer`) | `{ orgId: 1, userId: 1 }` (unique), `userId` |
| `apiKeys` | B2B programmatic API keys (SHA-256 hashed, scoped) | `keyHash` (unique), `{ orgId: 1, revokedAt: 1 }` |
| `documents` | Logical PDF document header, ownership, pointer to original & current version, undo/redo cursor | `{ workspaceType: 1, workspaceId: 1, updatedAt: -1 }`, `expiresAt` (TTL) |
| `documentVersions` | Immutable snapshots of original and generated PDF versions + diagnostics | `{ documentId: 1, versionNumber: 1 }` (unique) |
| `editOperations` | Ordered operation ledger enabling granular undo/redo and deterministic replay | `{ documentId: 1, seq: 1 }` (unique) |
| `templates` | B2B/B2C reusable form & document templates with saved detected field schemas | `{ workspaceId: 1, updatedAt: -1 }`, `tags` |
| `jobs` | Async background processing jobs (bulk form fill, multi-page OCR, batch export) | `{ workspaceId: 1, createdAt: -1 }`, `{ status: 1, updatedAt: 1 }` |
| `usageCounters` | Monthly/daily metering per user/org (edits, OCR pages, API calls, storage bytes) | `{ workspaceId: 1, period: 1 }` (unique) |
| `auditLogs` | Immutable B2B security & compliance trail | `{ orgId: 1, createdAt: -1 }`, `{ actorUserId: 1, createdAt: -1 }` |

---

## 2. Document Schemas (TypeScript / BSON Contracts)

### `users`
```ts
interface UserDoc {
  _id: string;
  email: string;                 // lowercase, unique
  name: string;
  passwordHash: string;          // scrypt salt:derivedKey
  plan: "free" | "pro" | "enterprise";
  subscriptionStatus: "active" | "trialing" | "past_due" | "canceled";
  stripeCustomerId?: string;
  storageUsedBytes: number;
  createdAt: string;             // ISO-8601
  updatedAt: string;
}
```

### `organizations`
```ts
interface OrganizationDoc {
  _id: string;
  name: string;
  slug: string;                  // unique URL slug
  ownerUserId: string;
  plan: "team" | "business" | "enterprise";
  seatsLimit: number;
  monthlyPagesLimit: number;
  maxFileSizeMb: number;
  retentionDays: number | null;  // null = retain indefinitely; else auto-expire docs
  ssoEnforced: boolean;
  createdAt: string;
  updatedAt: string;
}
```

### `memberships`
```ts
type OrgRole = "owner" | "admin" | "editor" | "viewer";

interface MembershipDoc {
  _id: string;
  orgId: string;
  userId: string;
  role: OrgRole;
  invitedBy?: string;
  status: "active" | "invited";
  createdAt: string;
}
```

### `apiKeys`
```ts
type ApiKeyScope = "documents:read" | "documents:write" | "forms:fill" | "ocr:run" | "bulk:run";

interface ApiKeyDoc {
  _id: string;
  orgId: string;
  name: string;
  keyPrefix: string;             // e.g. "npdf_live_a1b2"
  keyHash: string;               // SHA-256 hex
  scopes: ApiKeyScope[];
  rateLimitPerMinute: number;
  lastUsedAt?: string;
  revokedAt?: string | null;
  createdByUserId: string;
  createdAt: string;
}
```

### `documents`
```ts
interface DocumentDoc {
  _id: string;
  workspaceType: "personal" | "organization";
  workspaceId: string;           // userId or orgId
  ownerUserId: string;
  title: string;
  originalFilename: string;
  mimeType: "application/pdf";
  sizeBytes: number;
  pageCount: number;
  originalVersionId: string;     // NEVER overwritten
  currentVersionId: string;
  currentVersionNumber: number;
  cursorSeq: number;             // current undo/redo sequence pointer
  maxSeq: number;                // highest recorded operation seq (for redo)
  diagnostics: {
    pdfVersion: string;
    isEncrypted: boolean;
    hasXfa: boolean;
    hasAcroForm: boolean;
    hasDigitalSignatures: boolean;
    scannedPages: number[];
    warnings: Array<{ code: string; message: string; page?: number }>;
  };
  retentionExpiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
```

### `documentVersions`
```ts
interface DocumentVersionDoc {
  _id: string;
  documentId: string;
  versionNumber: number;         // 0 = original immutable upload
  storageKey: string;            // encrypted object key
  encryptionIv: string;          // base64 AES-256-GCM IV
  encryptionTag: string;         // base64 GCM auth tag
  sha256: string;
  sizeBytes: number;
  pageCount: number;
  engine: "upload" | "native_edit" | "form_fill" | "ocr_edit" | "page_ops" | "annotate" | "restore";
  summary: string;
  fidelityWarnings: Array<{ code: string; message: string; page?: number }>;
  createdByUserId: string;
  createdAt: string;
}
```

### `editOperations`
```ts
interface EditOperationDoc {
  _id: string;
  documentId: string;
  seq: number;                   // monotonic 1..N; invalidated above cursorSeq on new branch
  fromVersionId: string;
  toVersionId: string;
  operationType:
    | "native_text_replace"
    | "native_paragraph_replace"
    | "native_image_replace"
    | "true_redact"
    | "form_fill"
    | "ocr_text_replace"
    | "signature_add"
    | "annotation_add"
    | "page_ops";
  payload: Record<string, unknown>;
  actorUserId: string;
  createdAt: string;
}
```

### `templates`
```ts
interface TemplateDoc {
  _id: string;
  workspaceType: "personal" | "organization";
  workspaceId: string;
  name: string;
  description: string;
  sourceDocumentId: string;
  detectedFields: Array<Record<string, unknown>>; // Reviewed universal form field schema
  tags: string[];
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}
```

### `jobs`
```ts
interface JobDoc {
  _id: string;
  workspaceType: "personal" | "organization";
  workspaceId: string;
  createdByUserId: string;
  type: "bulk_form_fill" | "ocr_batch" | "export_batch";
  status: "queued" | "processing" | "completed" | "failed";
  progress: number;              // 0..100
  totalItems: number;
  completedItems: number;
  input: Record<string, unknown>;
  resultDocumentIds: string[];
  error?: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}
```

### `auditLogs`
```ts
interface AuditLogDoc {
  _id: string;
  orgId: string;
  actorUserId: string | null;
  apiKeyId?: string | null;
  action: string;                // e.g. "document.uploaded", "document.redacted", "member.role_updated", "apikey.created"
  resourceType: "document" | "template" | "organization" | "member" | "apikey" | "job";
  resourceId: string;
  metadata: Record<string, unknown>;
  ipAddress?: string;
  createdAt: string;
}
```

---

## 3. Plan Limits Matrix

| Plan | Audience | Max File Size | Monthly Ops | OCR Pages/mo | Storage | API & Bulk |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Free** | B2C | 15 MB | 20 | 10 | 250 MB | No |
| **Pro** | B2C | 100 MB | 500 | 300 | 10 GB | No |
| **Team / Business** | B2B | 250 MB | 5,000 | 2,500 | 100 GB | Yes (60 req/min) |
| **Enterprise** | B2B | 500 MB | Unlimited | Unlimited | 1 TB+ | Yes (600 req/min) + Custom Retention |
