import { NextResponse } from "next/server";
import {
  generateRecoveryCode,
  getCurrentUser,
  hashPassword,
  normalizeRecoveryCode,
  normalizeSecurityAnswer,
  verifyPassword,
} from "@/lib/auth";
import {
  findUserPasswordHashById,
  getUserSecurityMeta,
  updateUserDisplayName,
  updateUserPassword,
  updateUserRecoveryCodeHash,
  updateUserSecurityQuestion,
} from "@/lib/repo";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const security = await getUserSecurityMeta(user.id);
  return NextResponse.json({ user, security });
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const body = await request.json();
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "profile") {
      const displayName =
        typeof body.displayName === "string"
          ? body.displayName.trim().slice(0, 48)
          : "";
      if (!displayName) {
        return NextResponse.json(
          { error: "Escribe un nombre para mostrar." },
          { status: 400 }
        );
      }
      await updateUserDisplayName(user.id, displayName);
      return NextResponse.json({ ok: true, displayName });
    }

    if (action === "password") {
      const currentPassword =
        typeof body.currentPassword === "string" ? body.currentPassword : "";
      const newPassword =
        typeof body.newPassword === "string" ? body.newPassword : "";

      if (newPassword.length < 6) {
        return NextResponse.json(
          { error: "La nueva contraseña debe tener al menos 6 caracteres." },
          { status: 400 }
        );
      }

      const storedHash = await findUserPasswordHashById(user.id);
      if (!storedHash || !verifyPassword(currentPassword, storedHash)) {
        return NextResponse.json(
          { error: "Tu contraseña actual no es correcta." },
          { status: 401 }
        );
      }

      await updateUserPassword(user.id, hashPassword(newPassword), false);
      return NextResponse.json({ ok: true });
    }

    if (action === "regenerate_code") {
      const recoveryCode = generateRecoveryCode();
      await updateUserRecoveryCodeHash(
        user.id,
        hashPassword(normalizeRecoveryCode(recoveryCode))
      );
      return NextResponse.json({ ok: true, recoveryCode });
    }

    if (action === "security_question") {
      const question =
        typeof body.securityQuestion === "string"
          ? body.securityQuestion.trim().slice(0, 140)
          : "";
      const answer =
        typeof body.securityAnswer === "string"
          ? body.securityAnswer.trim()
          : "";

      if (!question) {
        await updateUserSecurityQuestion(user.id, null, null);
        return NextResponse.json({ ok: true, securityQuestion: null });
      }

      if (answer.length < 2) {
        return NextResponse.json(
          { error: "Escribe una respuesta de al menos 2 caracteres." },
          { status: 400 }
        );
      }

      await updateUserSecurityQuestion(
        user.id,
        question,
        hashPassword(normalizeSecurityAnswer(answer))
      );
      return NextResponse.json({ ok: true, securityQuestion: question });
    }

    return NextResponse.json({ error: "Acción no válida." }, { status: 400 });
  } catch (error) {
    console.error("Account update error:", error);
    return NextResponse.json(
      { error: "No se pudo actualizar tu cuenta." },
      { status: 500 }
    );
  }
}
