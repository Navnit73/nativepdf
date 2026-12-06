import type { PlanTier } from "./types";

export const env = {
  siteUrl: (process.env.NEXT_PUBLIC_SITE_URL || "https://pdfmoneky.com").replace(/\/+$/, ""),
  pdfEngineUrl: process.env.PDF_ENGINE_URL || "http://127.0.0.1:8000",
  internalServiceSecret:
    process.env.INTERNAL_SERVICE_SECRET ||
    "dev-nativepdf-internal-secret-change-in-prod",
  sessionSecret:
    process.env.SESSION_SECRET ||
    "dev-nativepdf-session-secret-change-in-prod-32bytes",
  storageEncryptionKeyHex:
    process.env.STORAGE_ENCRYPTION_KEY ||
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  mongodbUri: process.env.MONGODB_URI || "",
  redisUrl: process.env.REDIS_URL || "",
  s3Bucket: process.env.S3_BUCKET || "",
  s3Endpoint: process.env.S3_ENDPOINT || "",
  s3Region: process.env.S3_REGION || "us-east-1",
  s3AccessKeyId: process.env.S3_ACCESS_KEY_ID || "",
  s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "",
  localDataDir: process.env.NATIVEPDF_DATA_DIR || ".data",
};

export interface PlanLimits {
  label: string;
  priceMonthlyUsd: number;
  maxFileSizeMb: number;
  monthlyOpsLimit: number;
  ocrPagesLimit: number;
  storageLimitMb: number;
  apiAccess: boolean;
  bulkProcessing: boolean;
  rateLimitPerMinute: number;
}

export const PLAN_LIMITS: Record<PlanTier, PlanLimits> = {
  free: {
    label: "Free (B2C)",
    priceMonthlyUsd: 0,
    maxFileSizeMb: 15,
    // Completely free for now: no monthly caps (usage is still recorded). File size stays for server safety.
    monthlyOpsLimit: 9999999,
    ocrPagesLimit: 9999999,
    storageLimitMb: 250,
    apiAccess: false,
    bulkProcessing: false,
    rateLimitPerMinute: 30,
  },
  pro: {
    label: "Pro (B2C)",
    priceMonthlyUsd: 19,
    maxFileSizeMb: 100,
    monthlyOpsLimit: 1000,
    ocrPagesLimit: 500,
    storageLimitMb: 10240,
    apiAccess: false,
    bulkProcessing: false,
    rateLimitPerMinute: 90,
  },
  team: {
    label: "Team (B2B)",
    priceMonthlyUsd: 49,
    maxFileSizeMb: 250,
    monthlyOpsLimit: 5000,
    ocrPagesLimit: 2500,
    storageLimitMb: 51200,
    apiAccess: true,
    bulkProcessing: true,
    rateLimitPerMinute: 120,
  },
  business: {
    label: "Business (B2B)",
    priceMonthlyUsd: 149,
    maxFileSizeMb: 350,
    monthlyOpsLimit: 25000,
    ocrPagesLimit: 10000,
    storageLimitMb: 204800,
    apiAccess: true,
    bulkProcessing: true,
    rateLimitPerMinute: 300,
  },
  enterprise: {
    label: "Enterprise (B2B)",
    priceMonthlyUsd: 499,
    maxFileSizeMb: 500,
    monthlyOpsLimit: 9999999,
    ocrPagesLimit: 9999999,
    storageLimitMb: 1048576,
    apiAccess: true,
    bulkProcessing: true,
    rateLimitPerMinute: 600,
  },
};
