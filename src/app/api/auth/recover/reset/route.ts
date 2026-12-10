import { NextResponse } from "next/server";
import {
  createSession,
  generateRecoveryCode,
  hashPassword,
  normalizeRecoveryCode,
  normalizeSecurityAnswer,
  verifyPassword,
} from "@/lib/auth";
import {
  findUserRecoveryInfoByUsername,
  updateUserPassword,
  updateUserRecoveryCodeHash,
} from "@/lib/repo";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const username =
      typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const method = body.method === "question" ? "question" : "code";
    const secret = typeof body.secret === "string" ? body.secret : "";
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword : "";

    if (!username || !secret.trim()) {
      return NextResponse.json(
        { error: "Completa tu usuario y el dato de verificación." },
        { status: 400 }
      );
    }

    if (newPassword.length < 6) {
      return NextResponse.json(
        { error: "La nueva contraseña debe tener al menos 6 caracteres." },
        { status: 400 }
      );
    }

    const info = await findUserRecoveryInfoByUsername(username);
    if (!info) {
      return NextResponse.json(
        { error: "Usuario o verificación incorrectos." },
        { status: 401 }
      );
    }

    let verified = false;
    if (method === "code") {
      if (info.recoveryCodeHash) {
        verified = verifyPassword(
          normalizeRecoveryCode(secret),
          info.recoveryCodeHash
        );
      }
    } else {
      if (info.securityAnswerHash) {
        verified = verifyPassword(
          normalizeSecurityAnswer(secret),
          info.securityAnswerHash
        );
      }
    }

    if (!verified) {
      return NextResponse.json(
        {
          error:
            method === "code"
              ? "El código de recuperación no es válido."
              : "La respuesta de seguridad no coincide.",
        },
        { status: 401 }
      );
    }

    // Update password, invalidate old sessions, rotate recovery code
    const newPasswordHash = hashPassword(newPassword);
    await updateUserPassword(info.id, newPasswordHash, true);

    const newRecoveryCode = generateRecoveryCode();
    await updateUserRecoveryCodeHash(
      info.id,
      hashPassword(normalizeRecoveryCode(newRecoveryCode))
    );

    await createSession(info.id);

    return NextResponse.json({
      ok: true,
      newRecoveryCode,
    });
  } catch (error) {
    console.error("Recovery reset error:", error);
    return NextResponse.json(
      { error: "No se pudo restablecer la contraseña." },
      { status: 500 }
    );
  }
}
