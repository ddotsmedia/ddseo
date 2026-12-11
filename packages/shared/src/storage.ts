import { createHash } from "node:crypto";
import { mkdirSync, accessSync, constants } from "node:fs";
import { tmpdir } from "node:os";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

/** Object storage for evidence (page HTML etc.). Keys are content-addressed; drivers only move bytes. */
export interface StorageProvider {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

/** Dev driver: files under a local root directory. */
export class FilesystemStorage implements StorageProvider {
  constructor(private readonly root: string) {}
  private path(key: string) {
    if (key.includes("..") || key.startsWith("/")) throw new Error("invalid storage key");
    return join(this.root, key);
  }
  async put(key: string, body: Uint8Array): Promise<void> {
    await mkdir(dirname(this.path(key)), { recursive: true });
    await writeFile(this.path(key), body);
  }
  async get(key: string): Promise<Uint8Array | null> {
    try { return new Uint8Array(await readFile(this.path(key))); } catch { return null; }
  }
  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
}

/** Cloudflare R2 driver (S3-compatible API). Configure with the account endpoint and a bucket-scoped token. */
export class R2Storage implements StorageProvider {
  private readonly s3: S3Client;
  constructor(private readonly opts: { endpoint: string; accessKeyId: string; secretAccessKey: string; bucket: string }) {
    this.s3 = new S3Client({
      region: "auto",
      endpoint: opts.endpoint,
      credentials: { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey },
    });
  }
  async put(key: string, body: Uint8Array, contentType: string): Promise<void> {
    await this.s3.send(new PutObjectCommand({ Bucket: this.opts.bucket, Key: key, Body: body, ContentType: contentType }));
  }
  async get(key: string): Promise<Uint8Array | null> {
    try {
      const res = await this.s3.send(new GetObjectCommand({ Bucket: this.opts.bucket, Key: key }));
      return res.Body ? await res.Body.transformToByteArray() : null;
    } catch (e: any) {
      if (e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  }
  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.opts.bucket, Key: key }));
  }
}

export interface EvidenceRef { key: string; sha256: string; expiresAt: string; bytes: number }

/** Stores evidence under its sha256 with an expiry date; returns the reference to save on the observation. */
export async function putEvidence(
  store: StorageProvider,
  body: Uint8Array,
  contentType: string,
  opts: { retainDays: number; now?: Date },
): Promise<EvidenceRef> {
  const sha256 = createHash("sha256").update(body).digest("hex");
  const key = `evidence/${sha256.slice(0, 2)}/${sha256}`;
  await store.put(key, body, contentType);
  const now = opts.now ?? new Date();
  return { key, sha256, bytes: body.byteLength, expiresAt: new Date(now.getTime() + opts.retainDays * 86_400_000).toISOString() };
}

/** Reads evidence back and verifies the stored bytes still match the recorded sha256. */
export async function readEvidence(store: StorageProvider, ref: EvidenceRef): Promise<Uint8Array | null> {
  const body = await store.get(ref.key);
  if (!body) return null;
  const sha = createHash("sha256").update(body).digest("hex");
  return sha === ref.sha256 ? body : null;
}

/** Evidence directory: EVIDENCE_DIR (empty counts as unset) else ./data/evidence; if not writable (non-root container), falls back to the OS temp dir with a warning. */
export function resolveEvidenceDir(env: NodeJS.ProcessEnv = process.env): string {
  const dir = env.EVIDENCE_DIR || "./data/evidence";
  try { mkdirSync(dir, { recursive: true }); accessSync(dir, constants.W_OK); return dir; }
  catch (e) {
    const fb = join(tmpdir(), "ddseo-evidence");
    console.warn(JSON.stringify({ level: "warn", msg: "evidence.dir_unwritable", dir, fallback: fb, err: (e as Error).message }));
    mkdirSync(fb, { recursive: true });
    return fb;
  }
}
