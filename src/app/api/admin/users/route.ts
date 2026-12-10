import { NextResponse } from "next/server";
import {
  generateRecoveryCode,
  getCurrentUser,
  hashPassword,
  normalizeRecoveryCode,
} from "@/lib/auth";
import {
  createUserRecord,
  findUserByUsername,
  listAllUsersWithStats,
  UserRole,
} from "@/lib/repo";

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,24}$/;

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (user.role !== "admin") {
    return NextResponse.json(
      { error: "Solo administradores pueden gestionar usuarios." },
      { status: 403 }
    );
  }

  const users = await listAllUsersWithStats();
  return NextResponse.json({ users });
}

export async function POST(request: Request) {
  const admin = await getCurrentUser();
  if (!admin) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (admin.role !== "admin") {
    return NextResponse.json(
      { error: "Solo administradores pueden crear usuarios." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const rawUsername =
      typeof body.username === "string" ? body.username.trim() : "";
    const rawDisplayName =
      typeof body.displayName === "string" ? body.displayName.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const role: UserRole = body.role === "admin" ? "admin" : "user";

    if (!USERNAME_REGEX.test(rawUsername)) {
      return NextResponse.json(
        {
          error:
            "El usuario debe tener entre 3 y 24 caracteres (solo letras, números, puntos, guiones o guion bajo).",
        },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: "La contraseña debe tener al menos 6 caracteres." },
        { status: 400 }
      );
    }

    const username = rawUsername.toLowerCase();
    const existing = await findUserByUsername(username);
    if (existing) {
      return NextResponse.json(
        { error: "Ese nombre de usuario ya está en uso." },
        { status: 409 }
      );
    }

    const displayName = rawDisplayName.slice(0, 48) || rawUsername;
    const recoveryCode = generateRecoveryCode();

    const created = await createUserRecord(
      username,
      displayName,
      hashPassword(password),
      {
        role,
        recoveryCodeHash: hashPassword(normalizeRecoveryCode(recoveryCode)),
      }
    );

    return NextResponse.json(
      {
        user: {
          ...created,
          entryCount: 0,
          hasRecoveryCode: true,
          hasSecurityQuestion: false,
        },
        recoveryCode,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Admin create user error:", error);
    return NextResponse.json(
      { error: "No se pudo crear el usuario." },
      { status: 500 }
    );
  }
}
