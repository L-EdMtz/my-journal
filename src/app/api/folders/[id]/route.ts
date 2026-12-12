import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { FOLDER_COLORS } from "@/lib/entries";
import { deleteFolderForUser, updateFolderForUser } from "@/lib/repo";

function parseId(raw: string): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const { id: rawId } = await context.params;
  const folderId = parseId(rawId);
  if (!folderId) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const name =
      typeof body.name === "string"
        ? body.name.trim().slice(0, 48)
        : undefined;
    if (name !== undefined && !name) {
      return NextResponse.json(
        { error: "El nombre de la carpeta no puede estar vacío." },
        { status: 400 }
      );
    }
    const color =
      typeof body.color === "string" && FOLDER_COLORS.includes(body.color)
        ? body.color
        : undefined;

    const folder = await updateFolderForUser(folderId, user.id, {
      name,
      color,
    });
    if (!folder) {
      return NextResponse.json(
        { error: "Carpeta no encontrada." },
        { status: 404 }
      );
    }

    return NextResponse.json({ folder });
  } catch (error) {
    console.error("Update folder error:", error);
    return NextResponse.json(
      { error: "No se pudo actualizar la carpeta." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const { id: rawId } = await context.params;
  const folderId = parseId(rawId);
  if (!folderId) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const deleted = await deleteFolderForUser(folderId, user.id);
  if (!deleted) {
    return NextResponse.json(
      { error: "Carpeta no encontrada." },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true });
}
