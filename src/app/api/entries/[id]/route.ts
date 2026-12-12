import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { VALID_MOODS, isValidDateString, sanitizeTags } from "@/lib/entries";
import {
  deleteEntryForUser,
  getEntryForUser,
  updateEntryForUser,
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

  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (!id) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const entry = await getEntryForUser(id, user.id);
  if (!entry) {
    return NextResponse.json(
      { error: "Entrada no encontrada." },
      { status: 404 }
    );
  }

  return NextResponse.json({ entry });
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
  const id = parseId(rawId);
  if (!id) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  try {
    const body = await request.json();
    const updated = await updateEntryForUser(id, user.id, {
      entryDate: isValidDateString(body.entryDate) ? body.entryDate : undefined,
      title:
        typeof body.title === "string" ? body.title.slice(0, 180) : undefined,
      content: typeof body.content === "string" ? body.content : undefined,
      mood:
        body.mood === null
          ? null
          : typeof body.mood === "string" && VALID_MOODS.has(body.mood)
            ? body.mood
            : undefined,
      tags: body.tags !== undefined ? sanitizeTags(body.tags) : undefined,
      favorite:
        typeof body.favorite === "boolean" ? body.favorite : undefined,
      hidden: typeof body.hidden === "boolean" ? body.hidden : undefined,
      folderId:
        body.folderId === null
          ? null
          : typeof body.folderId === "number" &&
              Number.isInteger(body.folderId) &&
              body.folderId > 0
            ? body.folderId
            : undefined,
    });

    if (!updated) {
      return NextResponse.json(
        { error: "Entrada no encontrada." },
        { status: 404 }
      );
    }

    return NextResponse.json({ entry: updated });
  } catch (error) {
    console.error("Update entry error:", error);
    return NextResponse.json(
      { error: "No se pudo guardar la entrada." },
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
  const id = parseId(rawId);
  if (!id) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const deleted = await deleteEntryForUser(id, user.id);
  if (!deleted) {
    return NextResponse.json(
      { error: "Entrada no encontrada." },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true });
}
