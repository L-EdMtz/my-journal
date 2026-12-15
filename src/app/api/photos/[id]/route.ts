import { NextResponse } from "next/server";
import { getCurrentUser, isSessionLocked } from "@/lib/auth";
import {
  deletePhotoForUser,
  getPhotoBinaryForUser,
  updatePhotoCaptionForUser,
} from "@/lib/repo";

function parseId(raw: string): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (await isSessionLocked()) {
    return NextResponse.json({ error: "Cuaderno bloqueado." }, { status: 423 });
  }

  const { id: rawId } = await context.params;
  const photoId = parseId(rawId);
  if (!photoId) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const result = await getPhotoBinaryForUser(photoId, user.id);
  if (!result) {
    return NextResponse.json({ error: "Foto no encontrada." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(result.buffer), {
    headers: {
      "Content-Type": result.mimeType,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (await isSessionLocked()) {
    return NextResponse.json({ error: "Cuaderno bloqueado." }, { status: 423 });
  }

  const { id: rawId } = await context.params;
  const photoId = parseId(rawId);
  if (!photoId) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const caption =
      typeof body.caption === "string" ? body.caption.trim().slice(0, 140) : "";

    const updated = await updatePhotoCaptionForUser(photoId, user.id, caption);
    if (!updated) {
      return NextResponse.json(
        { error: "Foto no encontrada." },
        { status: 404 }
      );
    }

    return NextResponse.json({ photo: updated });
  } catch (error) {
    console.error("Update photo caption error:", error);
    return NextResponse.json(
      { error: "No se pudo guardar el pie de foto." },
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
  if (await isSessionLocked()) {
    return NextResponse.json({ error: "Cuaderno bloqueado." }, { status: 423 });
  }

  const { id: rawId } = await context.params;
  const photoId = parseId(rawId);
  if (!photoId) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const deleted = await deletePhotoForUser(photoId, user.id);
  if (!deleted) {
    return NextResponse.json({ error: "Foto no encontrada." }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
