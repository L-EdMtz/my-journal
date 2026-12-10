import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  ALLOWED_IMAGE_MIMES,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS_PER_ENTRY,
  addPhotoToEntry,
  countPhotosForEntry,
  getEntryForUser,
} from "@/lib/repo";

function parseId(raw: string): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const { id: rawId } = await context.params;
  const entryId = parseId(rawId);
  if (!entryId) {
    return NextResponse.json(
      { error: "ID de entrada inválido." },
      { status: 400 }
    );
  }

  const entry = await getEntryForUser(entryId, user.id);
  if (!entry) {
    return NextResponse.json(
      { error: "Entrada no encontrada." },
      { status: 404 }
    );
  }

  const count = await countPhotosForEntry(entryId, user.id);
  if (count >= MAX_PHOTOS_PER_ENTRY) {
    return NextResponse.json(
      {
        error: `Puedes adjuntar hasta ${MAX_PHOTOS_PER_ENTRY} fotos por página.`,
      },
      { status: 400 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const rawCaption = formData.get("caption");
    const caption =
      typeof rawCaption === "string" ? rawCaption.trim().slice(0, 140) : "";

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Selecciona una imagen válida." },
        { status: 400 }
      );
    }

    const ext = ALLOWED_IMAGE_MIMES[file.type];
    if (!ext) {
      return NextResponse.json(
        { error: "Formato no permitido. Usa JPG, PNG, WebP, GIF o AVIF." },
        { status: 400 }
      );
    }

    if (file.size === 0 || file.size > MAX_PHOTO_BYTES) {
      return NextResponse.json(
        { error: "La imagen debe pesar máximo 8 MB." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const originalName = (file.name || `foto${ext}`).slice(0, 140);

    const photo = await addPhotoToEntry(
      entryId,
      user.id,
      buffer,
      file.type,
      ext,
      originalName,
      caption
    );

    return NextResponse.json({ photo }, { status: 201 });
  } catch (error) {
    console.error("Photo upload error:", error);
    return NextResponse.json(
      { error: "No se pudo subir la foto." },
      { status: 500 }
    );
  }
}
