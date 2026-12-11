import { NextResponse } from "next/server";
import { getCurrentUser, setLockCookie, verifyPassword } from "@/lib/auth";
import { findUserPasswordHashById } from "@/lib/repo";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const body = await request.json();
    const password = typeof body.password === "string" ? body.password : "";
    const clearLock = body.clearLock !== false;

    if (!password) {
      return NextResponse.json(
        { error: "Ingresa tu contraseña para desbloquear." },
        { status: 400 }
      );
    }

    const passwordHash = await findUserPasswordHashById(user.id);
    if (!passwordHash || !verifyPassword(password, passwordHash)) {
      return NextResponse.json(
        { error: "Contraseña incorrecta." },
        { status: 401 }
      );
    }

    if (clearLock) {
      await setLockCookie(false);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Verify password error:", error);
    return NextResponse.json(
      { error: "No se pudo verificar la contraseña." },
      { status: 500 }
    );
  }
}
