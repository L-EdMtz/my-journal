import { NextResponse } from "next/server";
import { createSession, hashPassword } from "@/lib/auth";
import { createUserRecord, findUserByUsername } from "@/lib/repo";

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,24}$/;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const rawUsername =
      typeof body.username === "string" ? body.username.trim() : "";
    const rawDisplayName =
      typeof body.displayName === "string" ? body.displayName.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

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
    const displayName = rawDisplayName.slice(0, 48) || rawUsername;

    const existing = await findUserByUsername(username);
    if (existing) {
      return NextResponse.json(
        { error: "Ese nombre de usuario ya está en uso." },
        { status: 409 }
      );
    }

    const passwordHash = hashPassword(password);
    const created = await createUserRecord(username, displayName, passwordHash);
    await createSession(created.id);

    return NextResponse.json(
      {
        user: {
          id: created.id,
          username: created.username,
          displayName: created.displayName,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Register error:", error);
    const detail = error instanceof Error ? error.message : "";
    const message = detail.includes("DATABASE_URL")
      ? detail
      : "No se pudo crear la cuenta. Revisa /api/health para ver el estado de la base de datos.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
