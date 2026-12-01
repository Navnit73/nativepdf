import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { env } from "./env";

export interface EncryptedBlobMeta {
  storageKey: string;
  encryptionIv: string;
  encryptionTag: string;
  sha256: string;
  sizeBytes: number;
}

function getKeyBuffer(): Buffer {
  const hex = env.storageEncryptionKeyHex;
  if (/^[0-9a-fA-F]{64}$/.test(hex)) {
    return Buffer.from(hex, "hex");
  }
  return crypto.createHash("sha256").update(hex).digest();
}

export function encryptBytes(plaintext: Buffer): {
  ciphertext: Buffer;
  iv: string;
  tag: string;
  sha256: string;
} {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKeyBuffer(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const sha256 = crypto.createHash("sha256").update(plaintext).digest("hex");
  return {
    ciphertext,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    sha256,
  };
}

export function decryptBytes(ciphertext: Buffer, ivB64: string, tagB64: string): Buffer {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getKeyBuffer(),
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export interface ObjectStorage {
  backend: "s3" | "local-encrypted-fs";
  putEncrypted(storageKey: string, plaintext: Buffer): Promise<EncryptedBlobMeta>;
  getDecrypted(storageKey: string, ivB64: string, tagB64: string): Promise<Buffer>;
  deleteObject(storageKey: string): Promise<void>;
}

export function createObjectStorage(dataDirOverride?: string): ObjectStorage {
  const useS3 = Boolean(env.s3Bucket) && !dataDirOverride;
  if (useS3) {
    const s3 = new S3Client({
      region: env.s3Region,
      endpoint: env.s3Endpoint || undefined,
      forcePathStyle: Boolean(env.s3Endpoint),
      credentials:
        env.s3AccessKeyId && env.s3SecretAccessKey
          ? {
              accessKeyId: env.s3AccessKeyId,
              secretAccessKey: env.s3SecretAccessKey,
            }
          : undefined,
    });

    return {
      backend: "s3",
      async putEncrypted(storageKey, plaintext) {
        const enc = encryptBytes(plaintext);
        await s3.send(
          new PutObjectCommand({
            Bucket: env.s3Bucket,
            Key: storageKey,
            Body: enc.ciphertext,
            ContentType: "application/octet-stream",
          })
        );
        return {
          storageKey,
          encryptionIv: enc.iv,
          encryptionTag: enc.tag,
          sha256: enc.sha256,
          sizeBytes: plaintext.length,
        };
      },
      async getDecrypted(storageKey, ivB64, tagB64) {
        const res = await s3.send(
          new GetObjectCommand({ Bucket: env.s3Bucket, Key: storageKey })
        );
        const bytes = await res.Body!.transformToByteArray();
        return decryptBytes(Buffer.from(bytes), ivB64, tagB64);
      },
      async deleteObject(storageKey) {
        await s3.send(
          new DeleteObjectCommand({ Bucket: env.s3Bucket, Key: storageKey })
        );
      },
    };
  }

  const baseDir = path.resolve(dataDirOverride || env.localDataDir, "storage");
  fs.mkdirSync(baseDir, { recursive: true });

  const resolveSafe = (storageKey: string) => {
    const clean = storageKey.replace(/\.\./g, "").replace(/^\/+/, "");
    const full = path.resolve(baseDir, clean);
    if (!full.startsWith(baseDir)) {
      throw new Error("Invalid storage key path");
    }
    return full;
  };

  return {
    backend: "local-encrypted-fs",
    async putEncrypted(storageKey, plaintext) {
      const enc = encryptBytes(plaintext);
      const target = resolveSafe(storageKey);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, enc.ciphertext);
      return {
        storageKey,
        encryptionIv: enc.iv,
        encryptionTag: enc.tag,
        sha256: enc.sha256,
        sizeBytes: plaintext.length,
      };
    },
    async getDecrypted(storageKey, ivB64, tagB64) {
      const target = resolveSafe(storageKey);
      const ciphertext = fs.readFileSync(target);
      return decryptBytes(ciphertext, ivB64, tagB64);
    },
    async deleteObject(storageKey) {
      const target = resolveSafe(storageKey);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    },
  };
}

let singletonStorage: ObjectStorage | null = null;
export function getStorage(): ObjectStorage {
  if (!singletonStorage) singletonStorage = createObjectStorage();
  return singletonStorage;
}
