import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { del, get as getBlob, put } from "@vercel/blob";
import {
  AudioRow,
  DiaryAudio,
  DiaryEntry,
  DiaryFolder,
  DiaryPhoto,
  EntryRow,
  FolderRow,
  PhotoRow,
  rowToAudio,
  rowToEntry,
  rowToFolder,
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

export const ALLOWED_AUDIO_MIME_PREFIXES = [
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/mpeg",
  "audio/wav",
  "audio/aac",
  "audio/x-m4a",
];
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB (~3+ min voice note)
export const MAX_AUDIOS_PER_ENTRY = 5;

export type UserRole = "admin" | "user";

export interface RepoUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
}

export interface RepoUserWithHash extends RepoUser {
  passwordHash: string;
}

export interface RepoUserRecoveryInfo {
  id: number;
  username: string;
  displayName: string;
  recoveryCodeHash: string | null;
  securityQuestion: string | null;
  securityAnswerHash: string | null;
}

export interface RepoUserSecurityMeta {
  hasRecoveryCode: boolean;
  securityQuestion: string | null;
}

export interface AdminUserSummary {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
  entryCount: number;
  hasRecoveryCode: boolean;
  hasSecurityQuestion: boolean;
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
  hidden?: boolean;
  folderId?: number | null;
}

export interface UpdateEntryInput {
  entryDate?: string;
  title?: string;
  content?: string;
  mood?: string | null;
  tags?: string[];
  favorite?: boolean;
  hidden?: boolean;
  folderId?: number | null;
}

function findEnvEntry(
  suffixes: string[]
): { key: string; value: string } | null {
  for (const key of suffixes) {
    const direct = process.env[key]?.trim();
    if (direct) return { key, value: direct };
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (!value?.trim()) continue;
    for (const suffix of suffixes) {
      if (key.endsWith(`_${suffix}`)) {
        return { key, value: value.trim() };
      }
    }
  }
  return null;
}

function getPostgresEnv(): { key: string; value: string } | null {
  return findEnvEntry([
    "DATABASE_URL",
    "POSTGRES_URL",
    "POSTGRES_PRISMA_URL",
    "DATABASE_URL_UNPOOLED",
    "POSTGRES_URL_NON_POOLING",
  ]);
}

function getBlobEnv(): { key: string; value: string } | null {
  return findEnvEntry([
    "BLOB_READ_WRITE_TOKEN",
    "READ_WRITE_TOKEN",
    "VERCEL_BLOB_TOKEN",
  ]);
}

function getPostgresUrl(): string | null {
  return getPostgresEnv()?.value ?? null;
}

function getBlobToken(): string | null {
  return getBlobEnv()?.value ?? null;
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
  dbEnvKey: string | null;
  hasBlobToken: boolean;
  blobEnvKey: string | null;
  dbOk: boolean;
  error?: string;
}> {
  const onVercel = process.env.VERCEL === "1";
  const dbEnv = getPostgresEnv();
  const blobEnv = getBlobEnv();
  const hasDatabaseUrl = Boolean(dbEnv);
  const hasBlobToken = Boolean(blobEnv);

  try {
    if (hasDatabaseUrl) {
      await ensurePostgresSchema();
      const sql = getSql();
      await sql`SELECT 1 AS ok`;
      return {
        mode: "postgres",
        onVercel,
        hasDatabaseUrl,
        dbEnvKey: dbEnv?.key ?? null,
        hasBlobToken,
        blobEnvKey: blobEnv?.key ?? null,
        dbOk: true,
      };
    }

    if (onVercel) {
      return {
        mode: "sqlite",
        onVercel,
        hasDatabaseUrl,
        dbEnvKey: null,
        hasBlobToken,
        blobEnvKey: blobEnv?.key ?? null,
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
      dbEnvKey: null,
      hasBlobToken,
      blobEnvKey: blobEnv?.key ?? null,
      dbOk: true,
    };
  } catch (err) {
    return {
      mode: hasDatabaseUrl ? "postgres" : "sqlite",
      onVercel,
      hasDatabaseUrl,
      dbEnvKey: dbEnv?.key ?? null,
      hasBlobToken,
      blobEnvKey: blobEnv?.key ?? null,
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
      // Idempotent upgrades for existing Postgres databases
      await sql`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'
      `;
      await sql`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_code_hash TEXT DEFAULT NULL
      `;
      await sql`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS security_question TEXT DEFAULT NULL
      `;
      await sql`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS security_answer_hash TEXT DEFAULT NULL
      `;
      await sql`
        UPDATE users
        SET role = 'admin'
        WHERE id = (SELECT MIN(id) FROM users)
          AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')
      `;
      await sql`
        ALTER TABLE entries ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT FALSE
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS folders (
          id BIGSERIAL PRIMARY KEY,
          user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT '#8F4A32',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        ALTER TABLE entries ADD COLUMN IF NOT EXISTS folder_id BIGINT DEFAULT NULL REFERENCES folders(id) ON DELETE SET NULL
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS audios (
          id BIGSERIAL PRIMARY KEY,
          entry_id BIGINT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
          user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          mime_type TEXT NOT NULL,
          duration_sec INTEGER NOT NULL DEFAULT 0,
          audio_base64 TEXT NOT NULL,
          blob_ref TEXT DEFAULT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_folders_user
          ON folders(user_id, id ASC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_audios_entry
          ON audios(entry_id, id ASC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_audios_user
          ON audios(user_id)
      `;
      await sql`
        ALTER TABLE photos ADD COLUMN IF NOT EXISTS photo_base64 TEXT DEFAULT NULL
      `;
      await sql`
        ALTER TABLE audios ADD COLUMN IF NOT EXISTS blob_ref TEXT DEFAULT NULL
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

function normalizeAudioRow(raw: Record<string, unknown>): AudioRow {
  return {
    id: Number(raw.id),
    entry_id: Number(raw.entry_id),
    user_id: Number(raw.user_id),
    mime_type: String(raw.mime_type),
    duration_sec: Number(raw.duration_sec ?? 0),
    created_at: toIso(raw.created_at),
  };
}

function normalizeFolderRow(raw: Record<string, unknown>): FolderRow {
  return {
    id: Number(raw.id),
    user_id: Number(raw.user_id),
    name: String(raw.name),
    color: String(raw.color ?? "#8F4A32"),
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
    hidden: raw.hidden ? 1 : 0,
    folder_id:
      raw.folder_id !== null && raw.folder_id !== undefined
        ? Number(raw.folder_id)
        : null,
    created_at: toIso(raw.created_at),
    updated_at: toIso(raw.updated_at),
  };
}

function normalizeRole(value: unknown): UserRole {
  return value === "admin" ? "admin" : "user";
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
      SELECT id, username, display_name, role, password_hash, created_at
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
      role: normalizeRole(r.role),
      passwordHash: String(r.password_hash),
      createdAt: toIso(r.created_at),
    };
  }

  const { db } = await getLocalSqlite();
  const r = db
    .prepare(
      "SELECT id, username, display_name, role, password_hash, created_at FROM users WHERE username = ?"
    )
    .get(normalized) as Record<string, unknown> | undefined;

  if (!r) return null;
  return {
    id: Number(r.id),
    username: String(r.username),
    displayName: String(r.display_name),
    role: normalizeRole(r.role),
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
  passwordHash: string,
  options?: {
    role?: UserRole;
    recoveryCodeHash?: string | null;
    securityQuestion?: string | null;
    securityAnswerHash?: string | null;
  }
): Promise<RepoUser> {
  const normalized = username.toLowerCase();
  const recoveryCodeHash = options?.recoveryCodeHash ?? null;
  const securityQuestion = options?.securityQuestion ?? null;
  const securityAnswerHash = options?.securityAnswerHash ?? null;

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    let role: UserRole = options?.role ?? "user";
    if (!options?.role) {
      const countRows = await sql`SELECT COUNT(*)::int AS count FROM users`;
      if (Number(countRows[0]?.count ?? 0) === 0) {
        role = "admin";
      }
    }
    const rows = await sql`
      INSERT INTO users (username, display_name, role, password_hash, recovery_code_hash, security_question, security_answer_hash)
      VALUES (${normalized}, ${displayName}, ${role}, ${passwordHash}, ${recoveryCodeHash}, ${securityQuestion}, ${securityAnswerHash})
      RETURNING id, username, display_name, role, created_at
    `;
    const r = rows[0];
    return {
      id: Number(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      role: normalizeRole(r.role),
      createdAt: toIso(r.created_at),
    };
  }

  const { db } = await getLocalSqlite();
  let role: UserRole = options?.role ?? "user";
  if (!options?.role) {
    const countRow = db
      .prepare("SELECT COUNT(*) as count FROM users")
      .get() as { count: number };
    if (Number(countRow?.count ?? 0) === 0) {
      role = "admin";
    }
  }

  const result = db
    .prepare(
      `
      INSERT INTO users (username, display_name, role, password_hash, recovery_code_hash, security_question, security_answer_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      `
    )
    .run(
      normalized,
      displayName,
      role,
      passwordHash,
      recoveryCodeHash,
      securityQuestion,
      securityAnswerHash
    );

  return {
    id: Number(result.lastInsertRowid),
    username: normalized,
    displayName,
    role,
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
      SELECT u.id, u.username, u.display_name, u.role, u.created_at, s.expires_at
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
      role: normalizeRole(r.role),
      createdAt: toIso(r.created_at),
    };
  }

  const { db } = await getLocalSqlite();
  const r = db
    .prepare(
      `
      SELECT u.id, u.username, u.display_name, u.role, u.created_at, s.expires_at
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
    role: normalizeRole(r.role),
    createdAt: toIso(r.created_at),
  };
}

export async function findUserRecoveryInfoByUsername(
  username: string
): Promise<RepoUserRecoveryInfo | null> {
  const normalized = username.toLowerCase();
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT id, username, display_name, recovery_code_hash, security_question, security_answer_hash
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
      recoveryCodeHash: r.recovery_code_hash ? String(r.recovery_code_hash) : null,
      securityQuestion: r.security_question ? String(r.security_question) : null,
      securityAnswerHash: r.security_answer_hash
        ? String(r.security_answer_hash)
        : null,
    };
  }

  const { db } = await getLocalSqlite();
  const r = db
    .prepare(
      `
      SELECT id, username, display_name, recovery_code_hash, security_question, security_answer_hash
      FROM users
      WHERE username = ?
      `
    )
    .get(normalized) as Record<string, unknown> | undefined;

  if (!r) return null;
  return {
    id: Number(r.id),
    username: String(r.username),
    displayName: String(r.display_name),
    recoveryCodeHash: r.recovery_code_hash ? String(r.recovery_code_hash) : null,
    securityQuestion: r.security_question ? String(r.security_question) : null,
    securityAnswerHash: r.security_answer_hash
      ? String(r.security_answer_hash)
      : null,
  };
}

export async function getUserSecurityMeta(
  userId: number
): Promise<RepoUserSecurityMeta> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT recovery_code_hash, security_question FROM users WHERE id = ${userId} LIMIT 1
    `;
    const r = rows[0];
    return {
      hasRecoveryCode: Boolean(r?.recovery_code_hash),
      securityQuestion: r?.security_question ? String(r.security_question) : null,
    };
  }

  const { db } = await getLocalSqlite();
  const r = db
    .prepare(
      "SELECT recovery_code_hash, security_question FROM users WHERE id = ?"
    )
    .get(userId) as Record<string, unknown> | undefined;

  return {
    hasRecoveryCode: Boolean(r?.recovery_code_hash),
    securityQuestion: r?.security_question ? String(r.security_question) : null,
  };
}

export async function updateUserDisplayName(
  userId: number,
  displayName: string
): Promise<void> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    await sql`UPDATE users SET display_name = ${displayName} WHERE id = ${userId}`;
    return;
  }

  const { db } = await getLocalSqlite();
  db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(
    displayName,
    userId
  );
}

export async function updateUserPassword(
  userId: number,
  passwordHash: string,
  invalidateAllSessions = false
): Promise<void> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    await sql`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${userId}`;
    if (invalidateAllSessions) {
      await sql`DELETE FROM sessions WHERE user_id = ${userId}`;
    }
    return;
  }

  const { db } = await getLocalSqlite();
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
    passwordHash,
    userId
  );
  if (invalidateAllSessions) {
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  }
}

export async function updateUserRecoveryCodeHash(
  userId: number,
  recoveryCodeHash: string
): Promise<void> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    await sql`UPDATE users SET recovery_code_hash = ${recoveryCodeHash} WHERE id = ${userId}`;
    return;
  }

  const { db } = await getLocalSqlite();
  db.prepare("UPDATE users SET recovery_code_hash = ? WHERE id = ?").run(
    recoveryCodeHash,
    userId
  );
}

export async function updateUserSecurityQuestion(
  userId: number,
  securityQuestion: string | null,
  securityAnswerHash: string | null
): Promise<void> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    await sql`
      UPDATE users
      SET security_question = ${securityQuestion},
          security_answer_hash = ${securityAnswerHash}
      WHERE id = ${userId}
    `;
    return;
  }

  const { db } = await getLocalSqlite();
  db.prepare(
    "UPDATE users SET security_question = ?, security_answer_hash = ? WHERE id = ?"
  ).run(securityQuestion, securityAnswerHash, userId);
}

export async function listAllUsersWithStats(): Promise<AdminUserSummary[]> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT
        u.id,
        u.username,
        u.display_name,
        u.role,
        u.created_at,
        u.recovery_code_hash,
        u.security_question,
        COUNT(e.id)::int AS entry_count
      FROM users u
      LEFT JOIN entries e ON e.user_id = u.id
      GROUP BY u.id
      ORDER BY u.id ASC
    `;
    return rows.map((r) => ({
      id: Number(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      role: normalizeRole(r.role),
      createdAt: toIso(r.created_at),
      entryCount: Number(r.entry_count ?? 0),
      hasRecoveryCode: Boolean(r.recovery_code_hash),
      hasSecurityQuestion: Boolean(r.security_question),
    }));
  }

  const { db } = await getLocalSqlite();
  const rows = db
    .prepare(
      `
      SELECT
        u.id,
        u.username,
        u.display_name,
        u.role,
        u.created_at,
        u.recovery_code_hash,
        u.security_question,
        COUNT(e.id) AS entry_count
      FROM users u
      LEFT JOIN entries e ON e.user_id = u.id
      GROUP BY u.id
      ORDER BY u.id ASC
      `
    )
    .all() as unknown as Record<string, unknown>[];

  return rows.map((r) => ({
    id: Number(r.id),
    username: String(r.username),
    displayName: String(r.display_name),
    role: normalizeRole(r.role),
    createdAt: toIso(r.created_at),
    entryCount: Number(r.entry_count ?? 0),
    hasRecoveryCode: Boolean(r.recovery_code_hash),
    hasSecurityQuestion: Boolean(r.security_question),
  }));
}

export async function countAdmins(): Promise<number> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'`;
    return Number(rows[0]?.count ?? 0);
  }

  const { db } = await getLocalSqlite();
  const row = db
    .prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'")
    .get() as { count: number };
  return Number(row?.count ?? 0);
}

export async function getUserRoleById(userId: number): Promise<UserRole | null> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`SELECT role FROM users WHERE id = ${userId} LIMIT 1`;
    return rows[0] ? normalizeRole(rows[0].role) : null;
  }

  const { db } = await getLocalSqlite();
  const r = db
    .prepare("SELECT role FROM users WHERE id = ?")
    .get(userId) as { role: string } | undefined;
  return r ? normalizeRole(r.role) : null;
}

export async function updateUserRole(
  userId: number,
  role: UserRole
): Promise<boolean> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      UPDATE users SET role = ${role} WHERE id = ${userId} RETURNING id
    `;
    return rows.length > 0;
  }

  const { db } = await getLocalSqlite();
  const res = db
    .prepare("UPDATE users SET role = ? WHERE id = ?")
    .run(role, userId);
  return res.changes > 0;
}

export async function deleteUserCompletely(userId: number): Promise<boolean> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const photoRows = await sql`
      SELECT filename FROM photos WHERE user_id = ${userId}
    `;
    const audioRows = await sql`
      SELECT blob_ref FROM audios WHERE user_id = ${userId} AND blob_ref IS NOT NULL
    `;
    const deleted = await sql`
      DELETE FROM users WHERE id = ${userId} RETURNING id
    `;
    if (deleted.length === 0) return false;
    await Promise.all([
      ...photoRows.map((p) => deleteStoredPhotoBytes(userId, String(p.filename))),
      ...audioRows.map((a) =>
        deleteStoredBlobRef(a.blob_ref ? String(a.blob_ref) : null)
      ),
    ]);
    return true;
  }

  const { db } = await getLocalSqlite();
  const photoRows = db
    .prepare("SELECT filename FROM photos WHERE user_id = ?")
    .all(userId) as unknown as { filename: string }[];
  const audioRows = db
    .prepare("SELECT blob_ref FROM audios WHERE user_id = ? AND blob_ref IS NOT NULL")
    .all(userId) as unknown as { blob_ref: string | null }[];
  const res = db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  if (res.changes === 0) return false;
  await Promise.all([
    ...photoRows.map((p) => deleteStoredPhotoBytes(userId, p.filename)),
    ...audioRows.map((a) => deleteStoredBlobRef(a.blob_ref)),
  ]);
  return true;
}

/* ==================== BLOB & PHOTO STORAGE HELPERS ==================== */

async function readStoredBlobRef(storedRef: string): Promise<Buffer | null> {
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

  return null;
}

async function deleteStoredBlobRef(
  storedRef: string | null | undefined
): Promise<void> {
  if (!storedRef) return;
  const token = getBlobToken() ?? undefined;
  try {
    if (storedRef.startsWith("blob:private:")) {
      await del(storedRef.slice("blob:private:".length), { token });
    } else if (storedRef.startsWith("blob:public:")) {
      await del(storedRef.slice("blob:public:".length), { token });
    }
  } catch (err) {
    console.error("Failed to delete stored blob:", err);
  }
}

function audioExtFromMime(mimeType: string): string {
  const m = mimeType.toLowerCase();
  if (m.includes("mp4") || m.includes("m4a") || m.includes("aac")) return ".m4a";
  if (m.includes("ogg")) return ".ogg";
  if (m.includes("wav")) return ".wav";
  if (m.includes("mpeg") || m.includes("mp3")) return ".mp3";
  return ".webm";
}

async function storeAudioInBlob(
  userId: number,
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  const token = getBlobToken() ?? undefined;
  const ext = audioExtFromMime(mimeType);
  const pathname = `diario-audio/${userId}/${crypto.randomUUID()}${ext}`;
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
  if (storedRef.startsWith("blob:")) {
    return readStoredBlobRef(storedRef);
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
  if (!storedRef || storedRef === "db:inline") return;
  if (storedRef.startsWith("blob:")) {
    await deleteStoredBlobRef(storedRef);
    return;
  }
  try {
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

function attachMedia(
  entryRows: EntryRow[],
  photoRows: PhotoRow[],
  audioRows: AudioRow[]
): DiaryEntry[] {
  const photoMap = new Map<number, DiaryPhoto[]>();
  for (const pr of photoRows) {
    const list = photoMap.get(pr.entry_id) ?? [];
    list.push(rowToPhoto(pr));
    photoMap.set(pr.entry_id, list);
  }
  const audioMap = new Map<number, DiaryAudio[]>();
  for (const ar of audioRows) {
    const list = audioMap.get(ar.entry_id) ?? [];
    list.push(rowToAudio(ar));
    audioMap.set(ar.entry_id, list);
  }
  return entryRows.map((row) =>
    rowToEntry(row, photoMap.get(row.id) ?? [], audioMap.get(row.id) ?? [])
  );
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
    const [rawEntries, rawPhotos, rawAudios] = await Promise.all([
      sql`
        SELECT *
        FROM entries
        WHERE user_id = ${userId}
        ORDER BY entry_date DESC, id DESC
      `,
      sql`
        SELECT id, entry_id, user_id, filename, original_name, mime_type, caption, created_at
        FROM photos
        WHERE user_id = ${userId}
        ORDER BY id ASC
      `,
      sql`
        SELECT id, entry_id, user_id, mime_type, duration_sec, created_at
        FROM audios
        WHERE user_id = ${userId}
        ORDER BY id ASC
      `,
    ]);

    const entries = attachMedia(
      rawEntries.map((r) => normalizeEntryRow(r as Record<string, unknown>)),
      rawPhotos.map((r) => normalizePhotoRow(r as Record<string, unknown>)),
      rawAudios.map((r) => normalizeAudioRow(r as Record<string, unknown>))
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
    .prepare(
      "SELECT id, entry_id, user_id, filename, original_name, mime_type, caption, created_at FROM photos WHERE user_id = ? ORDER BY id ASC"
    )
    .all(userId) as unknown as PhotoRow[];

  const rawAudios = db
    .prepare(
      "SELECT id, entry_id, user_id, mime_type, duration_sec, created_at FROM audios WHERE user_id = ? ORDER BY id ASC"
    )
    .all(userId) as unknown as AudioRow[];

  return attachMedia(rawEntries, rawPhotos, rawAudios);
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
    const [photoRows, audioRows] = await Promise.all([
      sql`
        SELECT id, entry_id, user_id, filename, original_name, mime_type, caption, created_at
        FROM photos WHERE entry_id = ${entryId} AND user_id = ${userId} ORDER BY id ASC
      `,
      sql`
        SELECT id, entry_id, user_id, mime_type, duration_sec, created_at
        FROM audios WHERE entry_id = ${entryId} AND user_id = ${userId} ORDER BY id ASC
      `,
    ]);
    return rowToEntry(
      normalizeEntryRow(rows[0] as Record<string, unknown>),
      photoRows.map((p) => rowToPhoto(normalizePhotoRow(p as Record<string, unknown>))),
      audioRows.map((a) => rowToAudio(normalizeAudioRow(a as Record<string, unknown>)))
    );
  }

  const { db } = await getLocalSqlite();
  const row = db
    .prepare("SELECT * FROM entries WHERE id = ? AND user_id = ?")
    .get(entryId, userId) as unknown as EntryRow | undefined;
  if (!row) return null;

  const photoRows = db
    .prepare(
      "SELECT id, entry_id, user_id, filename, original_name, mime_type, caption, created_at FROM photos WHERE entry_id = ? AND user_id = ? ORDER BY id ASC"
    )
    .all(entryId, userId) as unknown as PhotoRow[];

  const audioRows = db
    .prepare(
      "SELECT id, entry_id, user_id, mime_type, duration_sec, created_at FROM audios WHERE entry_id = ? AND user_id = ? ORDER BY id ASC"
    )
    .all(entryId, userId) as unknown as AudioRow[];

  return rowToEntry(row, photoRows.map(rowToPhoto), audioRows.map(rowToAudio));
}

export async function createEntryForUser(
  userId: number,
  input: CreateEntryInput
): Promise<DiaryEntry> {
  const nowIso = new Date().toISOString();
  const tagsJson = JSON.stringify(input.tags);
  const hidden = Boolean(input.hidden);
  let folderId: number | null =
    input.folderId !== undefined && input.folderId !== null
      ? Number(input.folderId)
      : null;

  if (folderId !== null) {
    const owned = await folderBelongsToUser(folderId, userId);
    if (!owned) folderId = null;
  }

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      INSERT INTO entries (user_id, entry_date, title, content, mood, tags, favorite, hidden, folder_id, created_at, updated_at)
      VALUES (${userId}, ${input.entryDate}, ${input.title}, ${input.content}, ${input.mood}, ${tagsJson}, ${input.favorite}, ${hidden}, ${folderId}, ${nowIso}, ${nowIso})
      RETURNING *
    `;
    return rowToEntry(
      normalizeEntryRow(rows[0] as Record<string, unknown>),
      [],
      []
    );
  }

  const { db } = await getLocalSqlite();
  const result = db
    .prepare(
      `
      INSERT INTO entries (user_id, entry_date, title, content, mood, tags, favorite, hidden, folder_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      hidden ? 1 : 0,
      folderId,
      nowIso,
      nowIso
    );

  const created = db
    .prepare("SELECT * FROM entries WHERE id = ? AND user_id = ?")
    .get(Number(result.lastInsertRowid), userId) as unknown as EntryRow;

  return rowToEntry(created, [], []);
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
  const hidden = input.hidden !== undefined ? input.hidden : existing.hidden;
  let folderId =
    input.folderId !== undefined ? input.folderId : existing.folderId;

  if (folderId !== null) {
    const owned = await folderBelongsToUser(folderId, userId);
    if (!owned) folderId = existing.folderId;
  }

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
          hidden = ${hidden},
          folder_id = ${folderId},
          updated_at = ${nowIso}
      WHERE id = ${entryId} AND user_id = ${userId}
      RETURNING *
    `;
    if (!rows[0]) return null;
    return rowToEntry(
      normalizeEntryRow(rows[0] as Record<string, unknown>),
      existing.photos,
      existing.audios
    );
  }

  const { db } = await getLocalSqlite();
  db.prepare(
    `
    UPDATE entries
    SET entry_date = ?, title = ?, content = ?, mood = ?, tags = ?, favorite = ?, hidden = ?, folder_id = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
    `
  ).run(
    entryDate,
    title,
    content,
    mood,
    tagsJson,
    favorite ? 1 : 0,
    hidden ? 1 : 0,
    folderId,
    nowIso,
    entryId,
    userId
  );

  const updated = db
    .prepare("SELECT * FROM entries WHERE id = ? AND user_id = ?")
    .get(entryId, userId) as unknown as EntryRow;

  return rowToEntry(updated, existing.photos, existing.audios);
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
    const audioRows = await sql`
      SELECT blob_ref FROM audios WHERE entry_id = ${entryId} AND user_id = ${userId} AND blob_ref IS NOT NULL
    `;
    const deleted = await sql`
      DELETE FROM entries WHERE id = ${entryId} AND user_id = ${userId} RETURNING id
    `;
    if (deleted.length === 0) return false;
    await Promise.all([
      ...photoRows.map((p) => deleteStoredPhotoBytes(userId, String(p.filename))),
      ...audioRows.map((a) =>
        deleteStoredBlobRef(a.blob_ref ? String(a.blob_ref) : null)
      ),
    ]);
    return true;
  }

  const { db } = await getLocalSqlite();
  const entryPhotos = db
    .prepare("SELECT filename FROM photos WHERE entry_id = ? AND user_id = ?")
    .all(entryId, userId) as unknown as { filename: string }[];
  const entryAudios = db
    .prepare(
      "SELECT blob_ref FROM audios WHERE entry_id = ? AND user_id = ? AND blob_ref IS NOT NULL"
    )
    .all(entryId, userId) as unknown as { blob_ref: string | null }[];

  const result = db
    .prepare("DELETE FROM entries WHERE id = ? AND user_id = ?")
    .run(entryId, userId);

  if (result.changes === 0) return false;

  await Promise.all([
    ...entryPhotos.map((p) => deleteStoredPhotoBytes(userId, p.filename)),
    ...entryAudios.map((a) => deleteStoredBlobRef(a.blob_ref)),
  ]);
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
  const nowIso = new Date().toISOString();

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    let storedRef: string;
    let photoBase64: string | null = null;

    if (isVercelBlobEnabled()) {
      storedRef = await storePhotoBytes(userId, buffer, mimeType, ext);
    } else {
      storedRef = "db:inline";
      photoBase64 = buffer.toString("base64");
    }

    const rows = await sql`
      INSERT INTO photos (entry_id, user_id, filename, original_name, mime_type, caption, photo_base64, created_at)
      VALUES (${entryId}, ${userId}, ${storedRef}, ${originalName}, ${mimeType}, ${caption}, ${photoBase64}, ${nowIso})
      RETURNING id, entry_id, user_id, filename, original_name, mime_type, caption, created_at
    `;
    await sql`
      UPDATE entries SET updated_at = ${nowIso} WHERE id = ${entryId} AND user_id = ${userId}
    `;
    return rowToPhoto(normalizePhotoRow(rows[0] as Record<string, unknown>));
  }

  const storedRef = await storePhotoBytes(userId, buffer, mimeType, ext);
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
    .prepare(
      "SELECT id, entry_id, user_id, filename, original_name, mime_type, caption, created_at FROM photos WHERE id = ? AND user_id = ?"
    )
    .get(Number(result.lastInsertRowid), userId) as unknown as PhotoRow;

  return rowToPhoto(created);
}

export async function getPhotoBinaryForUser(
  photoId: number,
  userId: number
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  let row: PhotoRow | null = null;
  let inlineBase64: string | null = null;

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT id, entry_id, user_id, filename, original_name, mime_type, caption, photo_base64, created_at
      FROM photos WHERE id = ${photoId} AND user_id = ${userId} LIMIT 1
    `;
    if (rows[0]) {
      const r = rows[0] as Record<string, unknown>;
      row = normalizePhotoRow(r);
      inlineBase64 = r.photo_base64 ? String(r.photo_base64) : null;
    }
  } else {
    const { db } = await getLocalSqlite();
    const found = db
      .prepare(
        "SELECT id, entry_id, user_id, filename, original_name, mime_type, caption, photo_base64, created_at FROM photos WHERE id = ? AND user_id = ?"
      )
      .get(photoId, userId) as Record<string, unknown> | undefined;
    if (found) {
      row = normalizePhotoRow(found);
      inlineBase64 = found.photo_base64 ? String(found.photo_base64) : null;
    }
  }

  if (!row) return null;
  if (row.filename === "db:inline" && inlineBase64) {
    return {
      buffer: Buffer.from(inlineBase64, "base64"),
      mimeType: row.mime_type,
    };
  }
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
      RETURNING id, entry_id, user_id, filename, original_name, mime_type, caption, created_at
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
    .prepare("SELECT id, entry_id, user_id, filename, original_name, mime_type, caption, created_at FROM photos WHERE id = ? AND user_id = ?")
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

/* ==================== FOLDERS ==================== */

async function folderBelongsToUser(
  folderId: number,
  userId: number
): Promise<boolean> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT id FROM folders WHERE id = ${folderId} AND user_id = ${userId} LIMIT 1
    `;
    return rows.length > 0;
  }

  const { db } = await getLocalSqlite();
  const row = db
    .prepare("SELECT id FROM folders WHERE id = ? AND user_id = ?")
    .get(folderId, userId);
  return Boolean(row);
}

export async function listFoldersForUser(
  userId: number
): Promise<DiaryFolder[]> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT * FROM folders WHERE user_id = ${userId} ORDER BY id ASC
    `;
    return rows.map((r) =>
      rowToFolder(normalizeFolderRow(r as Record<string, unknown>))
    );
  }

  const { db } = await getLocalSqlite();
  const rows = db
    .prepare("SELECT * FROM folders WHERE user_id = ? ORDER BY id ASC")
    .all(userId) as unknown as FolderRow[];
  return rows.map(rowToFolder);
}

export async function createFolderForUser(
  userId: number,
  name: string,
  color: string
): Promise<DiaryFolder> {
  const nowIso = new Date().toISOString();
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      INSERT INTO folders (user_id, name, color, created_at)
      VALUES (${userId}, ${name}, ${color}, ${nowIso})
      RETURNING *
    `;
    return rowToFolder(normalizeFolderRow(rows[0] as Record<string, unknown>));
  }

  const { db } = await getLocalSqlite();
  const result = db
    .prepare(
      "INSERT INTO folders (user_id, name, color, created_at) VALUES (?, ?, ?, ?)"
    )
    .run(userId, name, color, nowIso);

  const created = db
    .prepare("SELECT * FROM folders WHERE id = ? AND user_id = ?")
    .get(Number(result.lastInsertRowid), userId) as unknown as FolderRow;
  return rowToFolder(created);
}

export async function updateFolderForUser(
  folderId: number,
  userId: number,
  input: { name?: string; color?: string }
): Promise<DiaryFolder | null> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const existingRows = await sql`
      SELECT * FROM folders WHERE id = ${folderId} AND user_id = ${userId} LIMIT 1
    `;
    if (!existingRows[0]) return null;
    const cur = normalizeFolderRow(existingRows[0] as Record<string, unknown>);
    const nextName = input.name ?? cur.name;
    const nextColor = input.color ?? cur.color;
    const rows = await sql`
      UPDATE folders
      SET name = ${nextName}, color = ${nextColor}
      WHERE id = ${folderId} AND user_id = ${userId}
      RETURNING *
    `;
    return rows[0]
      ? rowToFolder(normalizeFolderRow(rows[0] as Record<string, unknown>))
      : null;
  }

  const { db } = await getLocalSqlite();
  const cur = db
    .prepare("SELECT * FROM folders WHERE id = ? AND user_id = ?")
    .get(folderId, userId) as unknown as FolderRow | undefined;
  if (!cur) return null;

  const nextName = input.name ?? cur.name;
  const nextColor = input.color ?? cur.color;
  db.prepare(
    "UPDATE folders SET name = ?, color = ? WHERE id = ? AND user_id = ?"
  ).run(nextName, nextColor, folderId, userId);

  const updated = db
    .prepare("SELECT * FROM folders WHERE id = ? AND user_id = ?")
    .get(folderId, userId) as unknown as FolderRow;
  return rowToFolder(updated);
}

export async function deleteFolderForUser(
  folderId: number,
  userId: number
): Promise<boolean> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    await sql`
      UPDATE entries SET folder_id = NULL WHERE folder_id = ${folderId} AND user_id = ${userId}
    `;
    const rows = await sql`
      DELETE FROM folders WHERE id = ${folderId} AND user_id = ${userId} RETURNING id
    `;
    return rows.length > 0;
  }

  const { db } = await getLocalSqlite();
  db.prepare(
    "UPDATE entries SET folder_id = NULL WHERE folder_id = ? AND user_id = ?"
  ).run(folderId, userId);
  const res = db
    .prepare("DELETE FROM folders WHERE id = ? AND user_id = ?")
    .run(folderId, userId);
  return res.changes > 0;
}

/* ==================== VOICE AUDIOS ==================== */

export async function countAudiosForEntry(
  entryId: number,
  userId: number
): Promise<number> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT COUNT(*)::int AS count FROM audios WHERE entry_id = ${entryId} AND user_id = ${userId}
    `;
    return Number(rows[0]?.count ?? 0);
  }

  const { db } = await getLocalSqlite();
  const row = db
    .prepare(
      "SELECT COUNT(*) as count FROM audios WHERE entry_id = ? AND user_id = ?"
    )
    .get(entryId, userId) as { count: number };
  return Number(row?.count ?? 0);
}

export async function addAudioToEntry(
  entryId: number,
  userId: number,
  buffer: Buffer,
  mimeType: string,
  durationSec: number
): Promise<DiaryAudio> {
  const nowIso = new Date().toISOString();
  const safeDuration = Math.max(0, Math.min(3600, Math.round(durationSec)));

  let blobRef: string | null = null;
  let base64 = "";

  if (isVercelBlobEnabled()) {
    blobRef = await storeAudioInBlob(userId, buffer, mimeType);
  } else {
    base64 = buffer.toString("base64");
  }

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      INSERT INTO audios (entry_id, user_id, mime_type, duration_sec, audio_base64, blob_ref, created_at)
      VALUES (${entryId}, ${userId}, ${mimeType}, ${safeDuration}, ${base64}, ${blobRef}, ${nowIso})
      RETURNING id, entry_id, user_id, mime_type, duration_sec, created_at
    `;
    await sql`
      UPDATE entries SET updated_at = ${nowIso} WHERE id = ${entryId} AND user_id = ${userId}
    `;
    return rowToAudio(normalizeAudioRow(rows[0] as Record<string, unknown>));
  }

  const { db } = await getLocalSqlite();
  const result = db
    .prepare(
      `
      INSERT INTO audios (entry_id, user_id, mime_type, duration_sec, audio_base64, blob_ref, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      `
    )
    .run(entryId, userId, mimeType, safeDuration, base64, blobRef, nowIso);

  db.prepare(
    "UPDATE entries SET updated_at = ? WHERE id = ? AND user_id = ?"
  ).run(nowIso, entryId, userId);

  const created = db
    .prepare(
      "SELECT id, entry_id, user_id, mime_type, duration_sec, created_at FROM audios WHERE id = ? AND user_id = ?"
    )
    .get(Number(result.lastInsertRowid), userId) as unknown as AudioRow;
  return rowToAudio(created);
}

export async function getAudioBinaryForUser(
  audioId: number,
  userId: number
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  let mimeType: string | null = null;
  let audioBase64: string | null = null;
  let blobRef: string | null = null;

  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      SELECT mime_type, audio_base64, blob_ref FROM audios WHERE id = ${audioId} AND user_id = ${userId} LIMIT 1
    `;
    if (!rows[0]) return null;
    mimeType = String(rows[0].mime_type);
    audioBase64 = rows[0].audio_base64 ? String(rows[0].audio_base64) : null;
    blobRef = rows[0].blob_ref ? String(rows[0].blob_ref) : null;
  } else {
    const { db } = await getLocalSqlite();
    const row = db
      .prepare(
        "SELECT mime_type, audio_base64, blob_ref FROM audios WHERE id = ? AND user_id = ?"
      )
      .get(audioId, userId) as
      | { mime_type: string; audio_base64: string; blob_ref: string | null }
      | undefined;
    if (!row) return null;
    mimeType = row.mime_type;
    audioBase64 = row.audio_base64 || null;
    blobRef = row.blob_ref || null;
  }

  if (blobRef && blobRef.startsWith("blob:")) {
    const buffer = await readStoredBlobRef(blobRef);
    if (!buffer) return null;
    return { mimeType, buffer };
  }

  if (!audioBase64) return null;
  return {
    mimeType,
    buffer: Buffer.from(audioBase64, "base64"),
  };
}

export async function deleteAudioForUser(
  audioId: number,
  userId: number
): Promise<boolean> {
  if (isCloudDb()) {
    await ensurePostgresSchema();
    const sql = getSql();
    const rows = await sql`
      DELETE FROM audios WHERE id = ${audioId} AND user_id = ${userId} RETURNING id, blob_ref
    `;
    if (rows.length === 0) return false;
    if (rows[0].blob_ref) {
      await deleteStoredBlobRef(String(rows[0].blob_ref));
    }
    return true;
  }

  const { db } = await getLocalSqlite();
  const existing = db
    .prepare("SELECT blob_ref FROM audios WHERE id = ? AND user_id = ?")
    .get(audioId, userId) as { blob_ref: string | null } | undefined;
  if (!existing) return false;

  const res = db
    .prepare("DELETE FROM audios WHERE id = ? AND user_id = ?")
    .run(audioId, userId);
  if (res.changes === 0) return false;

  if (existing.blob_ref) {
    await deleteStoredBlobRef(existing.blob_ref);
  }
  return true;
}
