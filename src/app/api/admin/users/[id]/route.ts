import { NextResponse } from "next/server";
import {
  generateRecoveryCode,
  getCurrentUser,
  hashPassword,
  normalizeRecoveryCode,
} from "@/lib/auth";
import {
  countAdmins,
  deleteUserCompletely,
  getUserRoleById,
  updateUserPassword,
  updateUserRecoveryCodeHash,
  updateUserRole,
  UserRole,
} from "@/lib/repo";

function parseId(raw: string): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const admin = await getCurrentUser();
  if (!admin) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (admin.role !== "admin") {
    return NextResponse.json(
      { error: "Permisos de administrador requeridos." },
      { status: 403 }
    );
  }

  const { id: rawId } = await context.params;
  const targetId = parseId(rawId);
  if (!targetId) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "reset_password") {
      const newPassword =
        typeof body.newPassword === "string" ? body.newPassword : "";
      if (newPassword.length < 6) {
        return NextResponse.json(
          { error: "La contraseña debe tener al menos 6 caracteres." },
          { status: 400 }
        );
      }
      await updateUserPassword(targetId, hashPassword(newPassword), true);
      return NextResponse.json({ ok: true });
    }

    if (action === "regenerate_code") {
      const recoveryCode = generateRecoveryCode();
      await updateUserRecoveryCodeHash(
        targetId,
        hashPassword(normalizeRecoveryCode(recoveryCode))
      );
      return NextResponse.json({ ok: true, recoveryCode });
    }

    if (action === "role") {
      const nextRole: UserRole = body.role === "admin" ? "admin" : "user";
      const currentRole = await getUserRoleById(targetId);
      if (!currentRole) {
        return NextResponse.json(
          { error: "Usuario no encontrado." },
          { status: 404 }
        );
      }
      if (currentRole === "admin" && nextRole === "user") {
        const admins = await countAdmins();
        if (admins <= 1) {
          return NextResponse.json(
            { error: "Debe quedar al menos un administrador en el sistema." },
            { status: 400 }
          );
        }
      }
      await updateUserRole(targetId, nextRole);
      return NextResponse.json({ ok: true, role: nextRole });
    }

    return NextResponse.json({ error: "Acción no válida." }, { status: 400 });
  } catch (error) {
    console.error("Admin update user error:", error);
    return NextResponse.json(
      { error: "No se pudo actualizar el usuario." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const admin = await getCurrentUser();
  if (!admin) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (admin.role !== "admin") {
    return NextResponse.json(
      { error: "Permisos de administrador requeridos." },
      { status: 403 }
    );
  }

  const { id: rawId } = await context.params;
  const targetId = parseId(rawId);
  if (!targetId) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  if (targetId === admin.id) {
    return NextResponse.json(
      { error: "No puedes eliminar tu propia cuenta activa." },
      { status: 400 }
    );
  }

  const targetRole = await getUserRoleById(targetId);
  if (!targetRole) {
    return NextResponse.json(
      { error: "Usuario no encontrado." },
      { status: 404 }
    );
  }

  if (targetRole === "admin") {
    const admins = await countAdmins();
    if (admins <= 1) {
      return NextResponse.json(
        { error: "No puedes eliminar al último administrador." },
        { status: 400 }
      );
    }
  }

  await deleteUserCompletely(targetId);
  return NextResponse.json({ ok: true });
}
