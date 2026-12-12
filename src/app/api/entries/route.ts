import { NextResponse } from "next/server";
import { getCurrentUser, isSessionLocked } from "@/lib/auth";
import {
  VALID_MOODS,
  getLocalTodayString,
  isValidDateString,
  sanitizeTags,
} from "@/lib/entries";
import { createEntryForUser, listEntriesForUser } from "@/lib/repo";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (await isSessionLocked()) {
    return NextResponse.json({ error: "Cuaderno bloqueado." }, { status: 423 });
  }

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim() || "";
  const rawDate = searchParams.get("date")?.trim() || "";
  const date = rawDate && isValidDateString(rawDate) ? rawDate : "";
  const favorite = searchParams.get("favorite") === "true";

  const entries = await listEntriesForUser(user.id, { q, date, favorite });
  return NextResponse.json({ entries });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (await isSessionLocked()) {
    return NextResponse.json({ error: "Cuaderno bloqueado." }, { status: 423 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const entryDate = isValidDateString(body.entryDate)
      ? body.entryDate
      : getLocalTodayString();
    const title =
      typeof body.title === "string" ? body.title.slice(0, 180) : "";
    const content = typeof body.content === "string" ? body.content : "";
    const mood =
      typeof body.mood === "string" && VALID_MOODS.has(body.mood)
        ? body.mood
        : null;
    const tags = sanitizeTags(body.tags);
    const favorite = Boolean(body.favorite);
    const hidden = Boolean(body.hidden);
    const folderId =
      typeof body.folderId === "number" && Number.isInteger(body.folderId) && body.folderId > 0
        ? body.folderId
        : null;

    const entry = await createEntryForUser(user.id, {
      entryDate,
      title,
      content,
      mood,
      tags,
      favorite,
      hidden,
      folderId,
    });

    return NextResponse.json({ entry }, { status: 201 });
  } catch (error) {
    console.error("Create entry error:", error);
    return NextResponse.json(
      { error: "No se pudo crear la entrada." },
      { status: 500 }
    );
  }
}
