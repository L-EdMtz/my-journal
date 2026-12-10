import { NextResponse } from "next/server";
import { createSession, verifyPassword } from "@/lib/auth";
import { findUserByUsername } from "@/lib/repo";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const username =
      typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!username || !password) {
      return NextResponse.json(
        { error: "Ingresa tu usuario y contraseña." },
        { status: 400 }
      );
    }

    const user = await findUserByUsername(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json(
        { error: "Usuario o contraseña incorrectos." },
        { status: 401 }
      );
    }

    await createSession(user.id);

    return NextResponse.json({
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    const detail = error instanceof Error ? error.message : "";
    const message = detail.includes("DATABASE_URL")
      ? detail
      : "No se pudo iniciar sesión. Revisa /api/health para ver el estado de la base de datos.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
