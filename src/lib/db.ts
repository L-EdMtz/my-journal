import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export const DATA_DIR = path.join(process.cwd(), "data");
export const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
const DB_PATH = path.join(DATA_DIR, "diario.db");

declare global {
  var __diarioDb: DatabaseSync | undefined;
}

function createDatabase(): DatabaseSync {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      entry_date TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      mood TEXT DEFAULT NULL,
      tags TEXT NOT NULL DEFAULT '[]',
      favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (entry_id) REFERENCES entries(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_entries_user_date
      ON entries(user_id, entry_date DESC, id DESC);

    CREATE INDEX IF NOT EXISTS idx_sessions_user
      ON sessions(user_id);

    CREATE INDEX IF NOT EXISTS idx_photos_entry
      ON photos(entry_id, id ASC);

    CREATE INDEX IF NOT EXISTS idx_photos_user
      ON photos(user_id);
  `);

  // Idempotent column upgrades for existing local SQLite databases
  const userCols = db
    .prepare("PRAGMA table_info(users)")
    .all() as unknown as { name: string }[];
  const colNames = new Set(userCols.map((c) => c.name));

  if (!colNames.has("role")) {
    db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user';");
  }
  if (!colNames.has("recovery_code_hash")) {
    db.exec("ALTER TABLE users ADD COLUMN recovery_code_hash TEXT DEFAULT NULL;");
  }
  if (!colNames.has("security_question")) {
    db.exec("ALTER TABLE users ADD COLUMN security_question TEXT DEFAULT NULL;");
  }
  if (!colNames.has("security_answer_hash")) {
    db.exec(
      "ALTER TABLE users ADD COLUMN security_answer_hash TEXT DEFAULT NULL;"
    );
  }

  // Ensure the oldest user is admin if no admin exists yet
  const adminCount = db
    .prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'")
    .get() as { count: number };
  if (adminCount.count === 0) {
    db.exec(
      "UPDATE users SET role = 'admin' WHERE id = (SELECT MIN(id) FROM users);"
    );
  }

  // Idempotent column upgrades for entries table
  const entryCols = db
    .prepare("PRAGMA table_info(entries)")
    .all() as unknown as { name: string }[];
  const entryColNames = new Set(entryCols.map((c) => c.name));
  if (!entryColNames.has("hidden")) {
    db.exec("ALTER TABLE entries ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;");
  }
  if (!entryColNames.has("folder_id")) {
    db.exec("ALTER TABLE entries ADD COLUMN folder_id INTEGER DEFAULT NULL;");
  }

  const photoCols = db
    .prepare("PRAGMA table_info(photos)")
    .all() as unknown as { name: string }[];
  const photoColNames = new Set(photoCols.map((c) => c.name));
  if (!photoColNames.has("photo_base64")) {
    db.exec("ALTER TABLE photos ADD COLUMN photo_base64 TEXT DEFAULT NULL;");
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#8F4A32',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      mime_type TEXT NOT NULL,
      duration_sec INTEGER NOT NULL DEFAULT 0,
      audio_base64 TEXT NOT NULL,
      blob_ref TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (entry_id) REFERENCES entries(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_folders_user
      ON folders(user_id, id ASC);

    CREATE INDEX IF NOT EXISTS idx_audios_entry
      ON audios(entry_id, id ASC);

    CREATE INDEX IF NOT EXISTS idx_audios_user
      ON audios(user_id);
  `);

  const audioCols = db
    .prepare("PRAGMA table_info(audios)")
    .all() as unknown as { name: string }[];
  const audioColNames = new Set(audioCols.map((c) => c.name));
  if (!audioColNames.has("blob_ref")) {
    db.exec("ALTER TABLE audios ADD COLUMN blob_ref TEXT DEFAULT NULL;");
  }

  return db;
}

export function getDb(): DatabaseSync {
  if (!globalThis.__diarioDb) {
    globalThis.__diarioDb = createDatabase();
  }
  return globalThis.__diarioDb;
}
