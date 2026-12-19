import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";

/**
 * Object storage for evidence files (docs/ARCHITECTURE.md §13). Keys are content-addressed
 * (they end in the SHA-256 of the bytes), and a key is written once: writing an existing key is
 * a no-op, never an overwrite. That is what makes stored evidence immutable.
 */
export interface FileStore {
  readonly driver: "fs" | "s3";
  /** Stores the bytes unless the key exists. `created` is false when it already existed. */
  putIfAbsent(key: string, bytes: Uint8Array, contentType: string): Promise<{ created: boolean }>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  /** Throws when the store cannot be reached (readiness check). */
  check(): Promise<void>;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const KEY_PATTERN = /^[a-z0-9][a-z0-9/_.-]{0,400}$/;

/** Rejects keys that could escape the store's root or bucket prefix. */
export function assertSafeKey(key: string): void {
  if (!KEY_PATTERN.test(key) || key.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(`Unsafe storage key: ${key}`);
  }
}

/** Local directory store, for development, tests and single-server deployments. */
export class FsFileStore implements FileStore {
  readonly driver = "fs" as const;
  constructor(private readonly root: string) {}

  private file(key: string): string {
    assertSafeKey(key);
    return path.join(this.root, ...key.split("/"));
  }

  /** The file system keeps no content type; downloads take it from the evidence record. */
  async putIfAbsent(key: string, bytes: Uint8Array, _contentType?: string): Promise<{ created: boolean }> {
    const target = this.file(key);
    await mkdir(path.dirname(target), { recursive: true });
    // Write a temporary file, then hard-link it into place: link() fails if the target exists,
    // so a concurrent or repeated write can never replace a stored file.
    const tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, bytes, { mode: 0o440 });
    try {
      await link(tmp, target);
      return { created: true };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return { created: false };
      throw error;
    } finally {
      await unlink(tmp).catch(() => undefined);
    }
  }

  get(key: string): Promise<Buffer> {
    return readFile(this.file(key));
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.file(key));
      return true;
    } catch {
      return false;
    }
  }

  async check(): Promise<void> {
    await mkdir(this.root, { recursive: true });
  }
}

export interface S3Options {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle: boolean;
  /** Server-side encryption, e.g. "AES256" or "aws:kms". */
  serverSideEncryption?: string;
}

/** S3-compatible store (MinIO, Ceph, a cloud object store). Writes use If-None-Match: *. */
export class S3FileStore implements FileStore {
  readonly driver = "s3" as const;
  private readonly client: S3Client;
  constructor(private readonly options: S3Options) {
    this.client = new S3Client({
      region: options.region,
      endpoint: options.endpoint,
      forcePathStyle: options.forcePathStyle,
      credentials:
        options.accessKeyId && options.secretAccessKey
          ? { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey }
          : undefined,
    });
  }

  async putIfAbsent(key: string, bytes: Uint8Array, contentType: string): Promise<{ created: boolean }> {
    assertSafeKey(key);
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.options.bucket,
          Key: key,
          Body: bytes,
          ContentType: contentType,
          IfNoneMatch: "*",
          ChecksumAlgorithm: "SHA256",
          ...(this.options.serverSideEncryption
            ? { ServerSideEncryption: this.options.serverSideEncryption as "AES256" }
            : {}),
        }),
      );
      return { created: true };
    } catch (error) {
      if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 412) return { created: false };
      throw error;
    }
  }

  async get(key: string): Promise<Buffer> {
    assertSafeKey(key);
    const out = await this.client.send(new GetObjectCommand({ Bucket: this.options.bucket, Key: key }));
    if (!out.Body) throw new Error(`Empty object: ${key}`);
    return Buffer.from(await out.Body.transformToByteArray());
  }

  async exists(key: string): Promise<boolean> {
    assertSafeKey(key);
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.options.bucket, Key: key }));
      return true;
    } catch (error) {
      if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404) return false;
      throw error;
    }
  }

  async check(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.options.bucket }));
  }
}
