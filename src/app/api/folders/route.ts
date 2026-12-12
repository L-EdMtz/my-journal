import { NextResponse } from "next/server";
import { getCurrentUser, isSessionLocked } from "@/lib/auth";
import { FOLDER_COLORS } from "@/lib/entries";
import { createFolderForUser, listFoldersForUser } from "@/lib/repo";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (await isSessionLocked()) {
    return NextResponse.json({ error: "Cuaderno bloqueado." }, { status: 423 });
  }

  const folders = await listFoldersForUser(user.id);
  return NextResponse.json({ folders });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const body = await request.json();
    const name =
      typeof body.name === "string" ? body.name.trim().slice(0, 48) : "";
    if (!name) {
      return NextResponse.json(
        { error: "Escribe un nombre para la carpeta." },
        { status: 400 }
      );
    }

    const rawColor = typeof body.color === "string" ? body.color.trim() : "";
    const color = FOLDER_COLORS.includes(rawColor)
      ? rawColor
      : FOLDER_COLORS[0];

    const folder = await createFolderForUser(user.id, name, color);
    return NextResponse.json({ folder }, { status: 201 });
  } catch (error) {
    console.error("Create folder error:", error);
    return NextResponse.json(
      { error: "No se pudo crear la carpeta." },
      { status: 500 }
    );
  }
}
