import crypto from "node:crypto";
import { cookies } from "next/headers";
import {
  createSessionRecord,
  deleteSessionRecord,
  findSessionUser,
} from "./repo";

export const SESSION_COOKIE_NAME = "diario_session";
export const LOCK_COOKIE_NAME = "diario_locked";
const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export type UserRole = "admin" | "user";

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
}

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRecoveryCode(): string {
  const bytes = crypto.randomBytes(12);
  let raw = "";
  for (let i = 0; i < 12; i++) {
    raw += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function normalizeSecurityAnswer(answer: string): string {
  return answer
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

function shouldUseSecureCookie(): boolean {
  return process.env.COOKIE_SECURE === "true" || process.env.VERCEL === "1";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: number): Promise<void> {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await createSessionRecord(tokenHash, userId, expiresAt.toISOString());

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    expires: expiresAt,
    path: "/",
  });
  cookieStore.set(LOCK_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    maxAge: 0,
    path: "/",
  });
}

export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (rawToken) {
    const tokenHash = hashSessionToken(rawToken);
    await deleteSessionRecord(tokenHash);
  }

  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    maxAge: 0,
    path: "/",
  });
  cookieStore.set(LOCK_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    maxAge: 0,
    path: "/",
  });
}

export async function setLockCookie(locked: boolean): Promise<void> {
  const cookieStore = await cookies();
  if (locked) {
    cookieStore.set(LOCK_COOKIE_NAME, "1", {
      httpOnly: true,
      sameSite: "lax",
      secure: shouldUseSecureCookie(),
      expires: new Date(Date.now() + SESSION_DURATION_MS),
      path: "/",
    });
  } else {
    cookieStore.set(LOCK_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: shouldUseSecureCookie(),
      maxAge: 0,
      path: "/",
    });
  }
}

export async function isSessionLocked(): Promise<boolean> {
  const cookieStore = await cookies();
  return cookieStore.get(LOCK_COOKIE_NAME)?.value === "1";
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  return findSessionUser(tokenHash);
}
