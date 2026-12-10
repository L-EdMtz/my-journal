import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { del, get as getBlob, put } from "@vercel/blob";
import {
  DiaryEntry,
  DiaryPhoto,
  EntryRow,
  PhotoRow,
  rowToEntry,
  rowToPhoto,
} from "./entries";

export const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/avif": ".avif",
};

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_PHOTOS_PER_ENTRY = 6;

export interface RepoUser {
  id: number;
  username: string;
  displayName: string;
  createdAt: string;
}

export interface RepoUserWithHash extends RepoUser {
  passwordHash: string;
}

export interface ListEntriesFilter {
  q?: string;
  date?: string;
  favorite?: boolean;
}

export interface CreateEntryInput {
  entryDate: string;
  title: string;
  content: string;
  mood: string | null;
  tags: string[];
  favorite: boolean;
}

export interface UpdateEntryInput {
  entryDate?: string;
  title?: string;
  content?: string;
  mood?: string | null;
  tags?: string[];
  favorite?: boolean;
}

function findEnvBySuffix(suffixes: string[]): string | null {
  for (const key of suffixes) {
    const direct = process.env[key]?.trim();
    if (direct) return direct;
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (!value?.trim()) continue;
    for (const suffix of suffixes) {
      if (key.endsWith(`_${suffix}`)) {
        return value.trim();
      }
    }
  }
  return null;
}

function getPostgresUrl(): string | null {
  return findEnvBySuffix([
    "DATABASE_URL",
    "POSTGRES_URL",
    "POSTGRES_PRISMA_URL",
    "DATABASE_URL_UNPOOLED",
    "POSTGRES_URL_NON_POOLING",
  ]);
}

function getBlobToken(): string | null {
  return findEnvBySuffix(["BLOB_READ_WRITE_TOKEN"]);
}

export function isCloudDb(): boolean {
  return Boolean(getPostgresUrl());
}

function isVercelBlobEnabled(): boolean {
  return Boolean(getBlobToken());
}

export async function checkStorageHealth(): Promise<{
  mode: "postgres" | "sqlite";
  onVercel: boolean;
  hasDatabaseUrl: boolean;
  hasBlobToken: boolean;
  dbOk: boolean;
  error?: string;
}> {
  const onVercel = process.env.VERCEL === "1";
  const hasDatabaseUrl = isCloudDb();
  const hasBlobToken = isVercelBlobEnabled();

  try {
    if (hasDatabaseUrl) {
      await ensurePostgresSchema();
      const sql = getSql();
      await sql`SELECT 1 AS ok`;
      return {
        mode: "postgres",
        onVercel,
        hasDatabaseUrl,
        hasBlobToken,
        dbOk: true,
      };
    }

    if (onVercel) {
      return {
        mode: "sqlite",
        onVercel,
        hasDatabaseUrl,
        hasBlobToken,
        dbOk: false,
        error:
          "Falta conectar la base de datos Neon Postgres (DATABASE_URL) y hacer Redeploy en Vercel.",
      };
    }

    const { db } = await getLocalSqlite();
    db.prepare("SELECT 1").get();
    return {
      mode: "sqlite",
      onVercel,
      hasDatabaseUrl,
      hasBlobToken,
      dbOk: true,
    };
  } catch (err) {
    return {
      mode: hasDatabaseUrl ? "postgres" : "sqlite",
      onVercel,
      hasDatabaseUrl,
      hasBlobToken,
      dbOk: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

declare global {
  var __diarioPgInit: Promise<void> | undefined;
}

function getSql() {
  const url = getPostgresUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not configured");
  }
  return neon(url);
}

async function ensurePostgresSchema(): Promise<void> {
  if (!globalThis.__diarioPgInit) {
    globalThis.__diarioPgInit = (async () => {
      const sql = getSql();
      await sql`
        CREATE TABLE IF NOT EXISTS users (
          id BIGSERIAL PRIMARY KEY,
          username TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY,
          user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS entries (
          id BIGSERIAL PRIMARY KEY,
          user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          entry_date TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '',
          mood TEXT DEFAULT NULL,
          tags TEXT NOT NULL DEFAULT '[]',
          favorite BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS photos (
          id BIGSERIAL PRIMARY KEY,
          entry_id BIGINT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
          user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          filename TEXT NOT NULL,
          original_name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          caption TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_entries_user_date
          ON entries(user_id, entry_date DESC, id DESC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_sessions_user
          ON sessions(user_id)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_photos_entry
          ON photos(entry_id, id ASC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_photos_user
          ON photos(user_id)
      `;
    })().catch((err) => {
      globalThis.__diarioPgInit = undefined;
      throw err;
    });
  }
  await globalThis.__diarioPgInit;
}

async function getLocalSqlite() {
  if (process.env.VERCEL === "1") {
    throw new Error(
      "DATABASE_URL no está configurada en Vercel. Conecta Neon Postgres en la pestaña Storage y haz Redeploy."
    );
  }
  const mod = await import("./db");
  return { db: mod.getDb(), uploadsDir: mod.UPLOADS_DIR };
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? "");
}

function normalizePhotoRow(raw: Record<string, unknown>): PhotoRow {
  return {
    id: Number(raw.id),
    entry_id: Number(raw.entry_id),
    user_id: Number(raw.user_id),
    filename: String(raw.filename),
    original_name: String(raw.original_name),
    mime_type: String(raw.mime_type),
    caption: String(raw.caption ?? ""),
    created_at: toIso(raw.created_at),
  };
}

function normalizeEntryRow(raw: Record<string, unknown>): EntryRow {
  return {
    id: Number(raw.id),
    user_id: Number(raw.user_id),
    entry_date: String(raw.entry_date),
    title: String(raw.title ?? ""),
    content: String(raw.content ?? ""),
    mood: raw.mood ? String(raw.mood) : null,
    tags: String(raw.tags ?? "[]"),
    favorite: raw.favorite ? 1 : 0,
    created_at: toIso(raw.created_at),
    updated_at: toIso(raw.updated_at),
  };
}

/* ==================== USERS & SESSIONS ==================== */

export async function findUserByUsername(
  username: string
): Promise<RepoUserWithHash | null> {
  const normalized = username.toLowerCase();
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT id, username, display_name, password_hash, created_at
      FROM users
      WHERE LOWER(username) = ${normalized}
      LIMIT 1
    `;
    const r = rows[0];
    if (!r) return null;
    return {
      id: Number(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      passwordHash: String(r.password_hash),
      createdAt: toIso(r.created_at),
    };
  }

  const { db } = await getLocalSqlite();
  const r = db
    .prepare(
      "SELECT id, username, display_name, password_hash, created_at FROM users WHERE username = ?"
    )
    .get(normalized) as Record<string, unknown> | undefined;

  if (!r) return null;
  return {
    id: Number(r.id),
    username: String(r.username),
    displayName: String(r.display_name),
    passwordHash: String(r.password_hash),
    createdAt: toIso(r.created_at),
  };
}

export async function findUserPasswordHashById(
  userId: number
): Promise<string | null> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT password_hash FROM users WHERE id = ${userId} LIMIT 1
    `;
    return rows[0] ? String(rows[0].password_hash) : null;
  }

  const { db } = await getLocalSqlite();
  const r = db
    .prepare("SELECT password_hash FROM users WHERE id = ?")
    .get(userId) as { password_hash: string } | undefined;
  return r?.password_hash ?? null;
}

export async function createUserRecord(
  username: string,
  displayName: string,
  passwordHash: string
): Promise<RepoUser> {
  const normalized = username.toLowerCase();
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      INSERT INTO users (username, display_name, password_hash)
      VALUES (${normalized}, ${displayName}, ${passwordHash})
      RETURNING id, username, display_name, created_at
    `;
    const r = rows[0];
    return {
      id: Number(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      createdAt: toIso(r.created_at),
    };
  }

  const { db } = await getLocalSqlite();
  const result = db
    .prepare(
      "INSERT INTO users (username, display_name, password_hash) VALUES (?, ?, ?)"
    )
    .run(normalized, displayName, passwordHash);

  return {
    id: Number(result.lastInsertRowid),
    username: normalized,
    displayName,
    createdAt: new Date().toISOString(),
  };
}

export async function createSessionRecord(
  tokenHash: string,
  userId: number,
  expiresAtIso: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    await sql`
      INSERT INTO sessions (token_hash, user_id, expires_at)
      VALUES (${tokenHash}, ${userId}, ${expiresAtIso})
    `;
    await sql`DELETE FROM sessions WHERE expires_at < ${nowIso}`;
    return;
  }

  const { db } = await getLocalSqlite();
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)"
  ).run(tokenHash, userId, expiresAtIso);
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(nowIso);
}

export async function deleteSessionRecord(tokenHash: string): Promise<void> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    await sql`DELETE FROM sessions WHERE token_hash = ${tokenHash}`;
    return;
  }

  const { db } = await getLocalSqlite();
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}

export async function findSessionUser(
  tokenHash: string
): Promise<RepoUser | null> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT u.id, u.username, u.display_name, u.created_at, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ${tokenHash}
      LIMIT 1
    `;
    const r = rows[0];
    if (!r) return null;
    if (new Date(toIso(r.expires_at)).getTime() < Date.now()) {
      await sql`DELETE FROM sessions WHERE token_hash = ${tokenHash}`;
      return null;
    }
    return {
      id: Number(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      createdAt: toIso(r.created_at),
    };
  }

  const { db } = await getLocalSqlite();
  const r = db
    .prepare(
      `
      SELECT u.id, u.username, u.display_name, u.created_at, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
      `
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!r) return null;
  if (new Date(toIso(r.expires_at)).getTime() < Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }
  return {
    id: Number(r.id),
    username: String(r.username),
    displayName: String(r.display_name),
    createdAt: toIso(r.created_at),
  };
}

/* ==================== PHOTO STORAGE HELPERS ==================== */

async function storePhotoBytes(
  userId: number,
  buffer: Buffer,
  mimeType: string,
  ext: string
): Promise<string> {
  const uniqueName = `${crypto.randomUUID()}${ext}`;

  if (isVercelBlobEnabled()) {
    const token = getBlobToken() ?? undefined;
    const pathname = `diario/${userId}/${uniqueName}`;
    try {
      const uploaded = await put(pathname, buffer, {
        access: "private",
        contentType: mimeType,
        addRandomSuffix: false,
        token,
      });
      return `blob:private:${uploaded.url}`;
    } catch {
      const uploaded = await put(pathname, buffer, {
        access: "public",
        contentType: mimeType,
        addRandomSuffix: false,
        token,
      });
      return `blob:public:${uploaded.url}`;
    }
  }

  const { uploadsDir } = await getLocalSqlite();
  const userDir = path.join(uploadsDir, String(userId));
  if (!fs.existsSync(userDir)) {
    fs.mkdirSync(userDir, { recursive: true });
  }
  fs.writeFileSync(path.join(userDir, uniqueName), buffer);
  return uniqueName;
}

async function readStoredPhotoBytes(
  userId: number,
  storedRef: string
): Promise<Buffer | null> {
  const token = getBlobToken() ?? undefined;
  if (storedRef.startsWith("blob:private:")) {
    const url = storedRef.slice("blob:private:".length);
    const result = await getBlob(url, { access: "private", token });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const arrayBuf = await new Response(result.stream).arrayBuffer();
    return Buffer.from(arrayBuf);
  }

  if (storedRef.startsWith("blob:public:")) {
    const url = storedRef.slice("blob:public:".length);
    const res = await fetch(url);
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    return Buffer.from(arrayBuf);
  }

  const { uploadsDir } = await getLocalSqlite();
  const diskPath = path.join(uploadsDir, String(userId), path.basename(storedRef));
  if (!fs.existsSync(diskPath)) return null;
  return fs.readFileSync(diskPath);
}

async function deleteStoredPhotoBytes(
  userId: number,
  storedRef: string
): Promise<void> {
  const token = getBlobToken() ?? undefined;
  try {
    if (storedRef.startsWith("blob:private:")) {
      await del(storedRef.slice("blob:private:".length), { token });
      return;
    }
    if (storedRef.startsWith("blob:public:")) {
      await del(storedRef.slice("blob:public:".length), { token });
      return;
    }
    const { uploadsDir } = await getLocalSqlite();
    const diskPath = path.join(
      uploadsDir,
      String(userId),
      path.basename(storedRef)
    );
    if (fs.existsSync(diskPath)) {
      fs.unlinkSync(diskPath);
    }
  } catch (err) {
    console.error("Failed to delete stored photo:", err);
  }
}

/* ==================== ENTRIES ==================== */

function attachPhotos(entryRows: EntryRow[], photoRows: PhotoRow[]): DiaryEntry[] {
  const map = new Map<number, DiaryPhoto[]>();
  for (const pr of photoRows) {
    const list = map.get(pr.entry_id) ?? [];
    list.push(rowToPhoto(pr));
    map.set(pr.entry_id, list);
  }
  return entryRows.map((row) => rowToEntry(row, map.get(row.id) ?? []));
}

export async function listEntriesForUser(
  userId: number,
  filters: ListEntriesFilter = {}
): Promise<DiaryEntry[]> {
  const q = filters.q?.trim().toLowerCase() || "";
  const date = filters.date?.trim() || "";
  const favoriteOnly = Boolean(filters.favorite);

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const [rawEntries, rawPhotos] = await Promise.all([
      sql`
        SELECT *
        FROM entries
        WHERE user_id = ${userId}
        ORDER BY entry_date DESC, id DESC
      `,
      sql`
        SELECT *
        FROM photos
        WHERE user_id = ${userId}
        ORDER BY id ASC
      `,
    ]);

    const entries = attachPhotos(
      rawEntries.map((r) => normalizeEntryRow(r as Record<string, unknown>)),
      rawPhotos.map((r) => normalizePhotoRow(r as Record<string, unknown>))
    );

    return entries.filter((entry) => {
      if (favoriteOnly && !entry.favorite) return false;
      if (date && entry.entryDate !== date) return false;
      if (q) {
        const hay = `${entry.title} ${entry.content} ${entry.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  const { db } = await getLocalSqlite();
  const conditions: string[] = ["user_id = ?"];
  const params: (string | number)[] = [userId];

  if (q) {
    conditions.push("(title LIKE ? OR content LIKE ? OR tags LIKE ?)");
    const pattern = `%${q}%`;
    params.push(pattern, pattern, pattern);
  }
  if (date) {
    conditions.push("entry_date = ?");
    params.push(date);
  }
  if (favoriteOnly) {
    conditions.push("favorite = 1");
  }

  const rawEntries = db
    .prepare(
      `SELECT * FROM entries WHERE ${conditions.join(" AND ")} ORDER BY entry_date DESC, id DESC`
    )
    .all(...params) as unknown as EntryRow[];

  if (rawEntries.length === 0) return [];

  const rawPhotos = db
    .prepare("SELECT * FROM photos WHERE user_id = ? ORDER BY id ASC")
    .all(userId) as unknown as PhotoRow[];

  return attachPhotos(rawEntries, rawPhotos);
}

export async function getEntryForUser(
  entryId: number,
  userId: number
): Promise<DiaryEntry | null> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT * FROM entries WHERE id = ${entryId} AND user_id = ${userId} LIMIT 1
    `;
    if (!rows[0]) return null;
    const photoRows = await sql`
      SELECT * FROM photos WHERE entry_id = ${entryId} AND user_id = ${userId} ORDER BY id ASC
    `;
    return rowToEntry(
      normalizeEntryRow(rows[0] as Record<string, unknown>),
      photoRows.map((p) => rowToPhoto(normalizePhotoRow(p as Record<string, unknown>)))
    );
  }

  const { db } = await getLocalSqlite();
  const row = db
    .prepare("SELECT * FROM entries WHERE id = ? AND user_id = ?")
    .get(entryId, userId) as unknown as EntryRow | undefined;
  if (!row) return null;

  const photoRows = db
    .prepare(
      "SELECT * FROM photos WHERE entry_id = ? AND user_id = ? ORDER BY id ASC"
    )
    .all(entryId, userId) as unknown as PhotoRow[];

  return rowToEntry(row, photoRows.map(rowToPhoto));
}

export async function createEntryForUser(
  userId: number,
  input: CreateEntryInput
): Promise<DiaryEntry> {
  const nowIso = new Date().toISOString();
  const tagsJson = JSON.stringify(input.tags);

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      INSERT INTO entries (user_id, entry_date, title, content, mood, tags, favorite, created_at, updated_at)
      VALUES (${userId}, ${input.entryDate}, ${input.title}, ${input.content}, ${input.mood}, ${tagsJson}, ${input.favorite}, ${nowIso}, ${nowIso})
      RETURNING *
    `;
    return rowToEntry(normalizeEntryRow(rows[0] as Record<string, unknown>), []);
  }

  const { db } = await getLocalSqlite();
  const result = db
    .prepare(
      `
      INSERT INTO entries (user_id, entry_date, title, content, mood, tags, favorite, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    )
    .run(
      userId,
      input.entryDate,
      input.title,
      input.content,
      input.mood,
      tagsJson,
      input.favorite ? 1 : 0,
      nowIso,
      nowIso
    );

  const created = db
    .prepare("SELECT * FROM entries WHERE id = ? AND user_id = ?")
    .get(Number(result.lastInsertRowid), userId) as unknown as EntryRow;

  return rowToEntry(created, []);
}

export async function updateEntryForUser(
  entryId: number,
  userId: number,
  input: UpdateEntryInput
): Promise<DiaryEntry | null> {
  const existing = await getEntryForUser(entryId, userId);
  if (!existing) return null;

  const entryDate = input.entryDate ?? existing.entryDate;
  const title = input.title ?? existing.title;
  const content = input.content ?? existing.content;
  const mood = input.mood !== undefined ? input.mood : existing.mood;
  const tagsJson = JSON.stringify(input.tags ?? existing.tags);
  const favorite =
    input.favorite !== undefined ? input.favorite : existing.favorite;
  const nowIso = new Date().toISOString();

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      UPDATE entries
      SET entry_date = ${entryDate},
          title = ${title},
          content = ${content},
          mood = ${mood},
          tags = ${tagsJson},
          favorite = ${favorite},
          updated_at = ${nowIso}
      WHERE id = ${entryId} AND user_id = ${userId}
      RETURNING *
    `;
    if (!rows[0]) return null;
    return rowToEntry(
      normalizeEntryRow(rows[0] as Record<string, unknown>),
      existing.photos
    );
  }

  const { db } = await getLocalSqlite();
  db.prepare(
    `
    UPDATE entries
    SET entry_date = ?, title = ?, content = ?, mood = ?, tags = ?, favorite = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
    `
  ).run(
    entryDate,
    title,
    content,
    mood,
    tagsJson,
    favorite ? 1 : 0,
    nowIso,
    entryId,
    userId
  );

  const updated = db
    .prepare("SELECT * FROM entries WHERE id = ? AND user_id = ?")
    .get(entryId, userId) as unknown as EntryRow;

  return rowToEntry(updated, existing.photos);
}

export async function deleteEntryForUser(
  entryId: number,
  userId: number
): Promise<boolean> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const photoRows = await sql`
      SELECT filename FROM photos WHERE entry_id = ${entryId} AND user_id = ${userId}
    `;
    const deleted = await sql`
      DELETE FROM entries WHERE id = ${entryId} AND user_id = ${userId} RETURNING id
    `;
    if (deleted.length === 0) return false;
    await Promise.all(
      photoRows.map((p) => deleteStoredPhotoBytes(userId, String(p.filename)))
    );
    return true;
  }

  const { db } = await getLocalSqlite();
  const entryPhotos = db
    .prepare("SELECT filename FROM photos WHERE entry_id = ? AND user_id = ?")
    .all(entryId, userId) as unknown as { filename: string }[];

  const result = db
    .prepare("DELETE FROM entries WHERE id = ? AND user_id = ?")
    .run(entryId, userId);

  if (result.changes === 0) return false;

  await Promise.all(
    entryPhotos.map((p) => deleteStoredPhotoBytes(userId, p.filename))
  );
  return true;
}

/* ==================== PHOTOS ==================== */

export async function countPhotosForEntry(
  entryId: number,
  userId: number
): Promise<number> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT COUNT(*)::int AS count FROM photos WHERE entry_id = ${entryId} AND user_id = ${userId}
    `;
    return Number(rows[0]?.count ?? 0);
  }

  const { db } = await getLocalSqlite();
  const row = db
    .prepare(
      "SELECT COUNT(*) as count FROM photos WHERE entry_id = ? AND user_id = ?"
    )
    .get(entryId, userId) as { count: number };
  return Number(row?.count ?? 0);
}

export async function addPhotoToEntry(
  entryId: number,
  userId: number,
  buffer: Buffer,
  mimeType: string,
  ext: string,
  originalName: string,
  caption: string
): Promise<DiaryPhoto> {
  const storedRef = await storePhotoBytes(userId, buffer, mimeType, ext);
  const nowIso = new Date().toISOString();

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      INSERT INTO photos (entry_id, user_id, filename, original_name, mime_type, caption, created_at)
      VALUES (${entryId}, ${userId}, ${storedRef}, ${originalName}, ${mimeType}, ${caption}, ${nowIso})
      RETURNING *
    `;
    await sql`
      UPDATE entries SET updated_at = ${nowIso} WHERE id = ${entryId} AND user_id = ${userId}
    `;
    return rowToPhoto(normalizePhotoRow(rows[0] as Record<string, unknown>));
  }

  const { db } = await getLocalSqlite();
  const result = db
    .prepare(
      `
      INSERT INTO photos (entry_id, user_id, filename, original_name, mime_type, caption, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      `
    )
    .run(entryId, userId, storedRef, originalName, mimeType, caption, nowIso);

  db.prepare(
    "UPDATE entries SET updated_at = ? WHERE id = ? AND user_id = ?"
  ).run(nowIso, entryId, userId);

  const created = db
    .prepare("SELECT * FROM photos WHERE id = ? AND user_id = ?")
    .get(Number(result.lastInsertRowid), userId) as unknown as PhotoRow;

  return rowToPhoto(created);
}

export async function getPhotoBinaryForUser(
  photoId: number,
  userId: number
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  let row: PhotoRow | null = null;

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT * FROM photos WHERE id = ${photoId} AND user_id = ${userId} LIMIT 1
    `;
    if (rows[0]) {
      row = normalizePhotoRow(rows[0] as Record<string, unknown>);
    }
  } else {
    const { db } = await getLocalSqlite();
    const found = db
      .prepare("SELECT * FROM photos WHERE id = ? AND user_id = ?")
      .get(photoId, userId) as unknown as PhotoRow | undefined;
    row = found ?? null;
  }

  if (!row) return null;
  const buffer = await readStoredPhotoBytes(userId, row.filename);
  if (!buffer) return null;
  return { buffer, mimeType: row.mime_type };
}

export async function updatePhotoCaptionForUser(
  photoId: number,
  userId: number,
  caption: string
): Promise<DiaryPhoto | null> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      UPDATE photos
      SET caption = ${caption}
      WHERE id = ${photoId} AND user_id = ${userId}
      RETURNING *
    `;
    if (!rows[0]) return null;
    return rowToPhoto(normalizePhotoRow(rows[0] as Record<string, unknown>));
  }

  const { db } = await getLocalSqlite();
  const result = db
    .prepare("UPDATE photos SET caption = ? WHERE id = ? AND user_id = ?")
    .run(caption, photoId, userId);

  if (result.changes === 0) return null;

  const updated = db
    .prepare("SELECT * FROM photos WHERE id = ? AND user_id = ?")
    .get(photoId, userId) as unknown as PhotoRow;

  return rowToPhoto(updated);
}

export async function deletePhotoForUser(
  photoId: number,
  userId: number
): Promise<boolean> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      DELETE FROM photos WHERE id = ${photoId} AND user_id = ${userId} RETURNING filename
    `;
    if (!rows[0]) return false;
    await deleteStoredPhotoBytes(userId, String(rows[0].filename));
    return true;
  }

  const { db } = await getLocalSqlite();
  const row = db
    .prepare("SELECT filename FROM photos WHERE id = ? AND user_id = ?")
    .get(photoId, userId) as { filename: string } | undefined;

  if (!row) return false;

  db.prepare("DELETE FROM photos WHERE id = ? AND user_id = ?").run(
    photoId,
    userId
  );
  await deleteStoredPhotoBytes(userId, row.filename);
  return true;
}
