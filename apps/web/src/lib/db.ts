import fs from "node:fs";
import path from "node:path";
import { MongoClient, type Db, type Document as BsonDoc } from "mongodb";
import { env } from "./env";
import type {
  ApiKeyDoc,
  AuditLogDoc,
  DocumentDoc,
  DocumentVersionDoc,
  EditOperationDoc,
  JobDoc,
  MembershipDoc,
  OrganizationDoc,
  SessionDoc,
  TemplateDoc,
  UsageCounterDoc,
  UserDoc,
} from "./types";

type WithId = { _id: string };

export interface CollectionRepo<T extends WithId> {
  findOne(filter: Partial<T>): Promise<T | null>;
  findMany(
    filter: Partial<T>,
    options?: { sort?: Partial<Record<keyof T, 1 | -1>>; limit?: number }
  ): Promise<T[]>;
  insertOne(doc: T): Promise<T>;
  updateOne(filter: Partial<T>, update: Partial<T>): Promise<boolean>;
  deleteOne(filter: Partial<T>): Promise<boolean>;
  deleteMany(predicate: (doc: T) => boolean, mongoFilter?: Record<string, unknown>): Promise<number>;
  /** Range/operator queries: Mongo runs mongoFilter server-side (indexed); local JSON applies predicate. */
  findWhere(predicate: (doc: T) => boolean, mongoFilter: Record<string, unknown>, limit: number): Promise<T[]>;
}

function matchesFilter<T extends WithId>(doc: T, filter: Partial<T>): boolean {
  for (const [k, v] of Object.entries(filter)) {
    if (v === undefined) continue;
    if ((doc as Record<string, unknown>)[k] !== v) return false;
  }
  return true;
}

class LocalJsonCollection<T extends WithId> implements CollectionRepo<T> {
  private filePath: string;

  constructor(name: string, baseDir: string) {
    const dir = path.resolve(baseDir, "db");
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, `${name}.json`);
  }

  private cache: { stamp: string; items: T[] } | null = null;

  // Re-parse only when the file changed (mtime+size): avoids a full read+parse on every query.
  private readAll(): T[] {
    try {
      const st = fs.statSync(this.filePath);
      const stamp = `${st.mtimeMs}:${st.size}`;
      if (this.cache?.stamp === stamp) return this.cache.items;
      const items = JSON.parse(fs.readFileSync(this.filePath, "utf-8")) as T[];
      this.cache = { stamp, items };
      return items;
    } catch {
      return [];
    }
  }

  private writeAll(items: T[]): void {
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(items, null, 2), "utf-8");
    fs.renameSync(tmp, this.filePath);
    // Coarse mtime (Linux) + same-size rewrite would leave the old stamp valid; cache what we wrote.
    const st = fs.statSync(this.filePath);
    this.cache = { stamp: `${st.mtimeMs}:${st.size}`, items };
  }

  async findOne(filter: Partial<T>): Promise<T | null> {
    const items = this.readAll();
    return items.find((d) => matchesFilter(d, filter)) ?? null;
  }

  async findMany(
    filter: Partial<T>,
    options?: { sort?: Partial<Record<keyof T, 1 | -1>>; limit?: number }
  ): Promise<T[]> {
    let items = this.readAll().filter((d) => matchesFilter(d, filter));
    if (options?.sort) {
      const entries = Object.entries(options.sort) as Array<[keyof T, 1 | -1]>;
      items = [...items].sort((a, b) => {
        for (const [field, dir] of entries) {
          const av = a[field];
          const bv = b[field];
          if (av === bv) continue;
          if (av === undefined || av === null) return 1;
          if (bv === undefined || bv === null) return -1;
          return (av > bv ? 1 : -1) * dir;
        }
        return 0;
      });
    }
    if (options?.limit && options.limit > 0) {
      items = items.slice(0, options.limit);
    }
    return items;
  }

  async insertOne(doc: T): Promise<T> {
    const items = [...this.readAll(), doc];
    this.writeAll(items);
    return doc;
  }

  async updateOne(filter: Partial<T>, update: Partial<T>): Promise<boolean> {
    const items = [...this.readAll()];
    const idx = items.findIndex((d) => matchesFilter(d, filter));
    if (idx === -1) return false;
    items[idx] = { ...items[idx], ...update };
    this.writeAll(items);
    return true;
  }

  async deleteOne(filter: Partial<T>): Promise<boolean> {
    const items = this.readAll();
    const next = items.filter((d) => !matchesFilter(d, filter));
    if (next.length === items.length) return false;
    this.writeAll(next);
    return true;
  }

  async findWhere(predicate: (doc: T) => boolean, _mongoFilter: Record<string, unknown>, limit: number): Promise<T[]> {
    return this.readAll().filter(predicate).slice(0, limit);
  }

  async deleteMany(predicate: (doc: T) => boolean): Promise<number> {
    const items = this.readAll();
    const next = items.filter((d) => !predicate(d));
    const removed = items.length - next.length;
    if (removed > 0) this.writeAll(next);
    return removed;
  }
}

class MongoCollectionAdapter<T extends WithId> implements CollectionRepo<T> {
  constructor(private dbPromise: Promise<Db>, private name: string) {}

  private async col() {
    const db = await this.dbPromise;
    return db.collection<BsonDoc>(this.name);
  }

  async findOne(filter: Partial<T>): Promise<T | null> {
    const c = await this.col();
    const doc = await c.findOne(filter as BsonDoc);
    return (doc as unknown as T) ?? null;
  }

  async findMany(
    filter: Partial<T>,
    options?: { sort?: Partial<Record<keyof T, 1 | -1>>; limit?: number }
  ): Promise<T[]> {
    const c = await this.col();
    let cursor = c.find(filter as BsonDoc);
    if (options?.sort) cursor = cursor.sort(options.sort as Record<string, 1 | -1>);
    if (options?.limit) cursor = cursor.limit(options.limit);
    return (await cursor.toArray()) as unknown as T[];
  }

  async insertOne(doc: T): Promise<T> {
    const c = await this.col();
    await c.insertOne(doc as unknown as BsonDoc);
    return doc;
  }

  async updateOne(filter: Partial<T>, update: Partial<T>): Promise<boolean> {
    const c = await this.col();
    const res = await c.updateOne(filter as BsonDoc, { $set: update as BsonDoc });
    return res.matchedCount > 0;
  }

  async deleteOne(filter: Partial<T>): Promise<boolean> {
    const c = await this.col();
    const res = await c.deleteOne(filter as BsonDoc);
    return res.deletedCount > 0;
  }

  async findWhere(_predicate: (doc: T) => boolean, mongoFilter: Record<string, unknown>, limit: number): Promise<T[]> {
    const c = await this.col();
    return (await c.find(mongoFilter as BsonDoc).limit(limit).toArray()) as unknown as T[];
  }

  async deleteMany(
    predicate: (doc: T) => boolean,
    mongoFilter?: Record<string, unknown>
  ): Promise<number> {
    const c = await this.col();
    if (mongoFilter) {
      const res = await c.deleteMany(mongoFilter as BsonDoc);
      return res.deletedCount;
    }
    const all = (await c.find({}).toArray()) as unknown as T[];
    const ids = all.filter(predicate).map((d) => d._id);
    if (ids.length === 0) return 0;
    const res = await c.deleteMany({ _id: { $in: ids } } as unknown as BsonDoc);
    return res.deletedCount;
  }
}

let mongoClientPromise: Promise<Db> | null = null;

function getMongoDb(): Promise<Db> {
  if (!mongoClientPromise) {
    const client = new MongoClient(env.mongodbUri);
    mongoClientPromise = client.connect().then(async (connected) => {
      const db = connected.db();
      await Promise.allSettled([
        db.collection("users").createIndex({ email: 1 }, { unique: true }),
        db.collection("sessions").createIndex({ tokenHash: 1 }, { unique: true }),
        db.collection("organizations").createIndex({ slug: 1 }, { unique: true }),
        db.collection("memberships").createIndex({ orgId: 1, userId: 1 }, { unique: true }),
        db.collection("apiKeys").createIndex({ keyHash: 1 }, { unique: true }),
        db.collection("documents").createIndex({ workspaceId: 1, updatedAt: -1 }),
        db.collection("documentVersions").createIndex({ documentId: 1, versionNumber: 1 }, { unique: true }),
        db.collection("editOperations").createIndex({ documentId: 1, seq: 1 }, { unique: true }),
        db.collection("auditLogs").createIndex({ orgId: 1, createdAt: -1 }),
        // Retention purge looks these up hourly; without indexes it scans every document/user.
        db.collection("documents").createIndex({ retentionExpiresAt: 1 }),
        db.collection("users").createIndex({ isGuest: 1, createdAt: 1 }),
      ]);
      return db;
    });
  }
  return mongoClientPromise;
}

export function createDatabase(dataDirOverride?: string) {
  const useMongo = Boolean(env.mongodbUri) && !dataDirOverride;
  const baseDir = dataDirOverride || env.localDataDir;

  const make = <T extends WithId>(name: string): CollectionRepo<T> =>
    useMongo
      ? new MongoCollectionAdapter<T>(getMongoDb(), name)
      : new LocalJsonCollection<T>(name, baseDir);

  return {
    backend: useMongo ? ("mongodb" as const) : ("local-json" as const),
    users: make<UserDoc>("users"),
    sessions: make<SessionDoc>("sessions"),
    organizations: make<OrganizationDoc>("organizations"),
    memberships: make<MembershipDoc>("memberships"),
    apiKeys: make<ApiKeyDoc>("apiKeys"),
    documents: make<DocumentDoc>("documents"),
    documentVersions: make<DocumentVersionDoc>("documentVersions"),
    editOperations: make<EditOperationDoc>("editOperations"),
    templates: make<TemplateDoc>("templates"),
    jobs: make<JobDoc>("jobs"),
    usageCounters: make<UsageCounterDoc>("usageCounters"),
    auditLogs: make<AuditLogDoc>("auditLogs"),
  };
}

export type AppDatabase = ReturnType<typeof createDatabase>;

let singletonDb: AppDatabase | null = null;
export function getDb(): AppDatabase {
  if (!singletonDb) singletonDb = createDatabase();
  return singletonDb;
}
