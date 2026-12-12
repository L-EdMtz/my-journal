import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  ALLOWED_AUDIO_MIME_PREFIXES,
  MAX_AUDIO_BYTES,
  MAX_AUDIOS_PER_ENTRY,
  addAudioToEntry,
  countAudiosForEntry,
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

  const count = await countAudiosForEntry(entryId, user.id);
  if (count >= MAX_AUDIOS_PER_ENTRY) {
    return NextResponse.json(
      {
        error: `Puedes grabar hasta ${MAX_AUDIOS_PER_ENTRY} notas de voz por página.`,
      },
      { status: 400 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const durationRaw = formData.get("durationSec");
    const durationSec = Number(durationRaw) || 0;

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "No se recibió el audio grabado." },
        { status: 400 }
      );
    }

    const baseMime = (file.type || "audio/webm").split(";")[0].trim().toLowerCase();
    const isAllowed = ALLOWED_AUDIO_MIME_PREFIXES.some((prefix) =>
      baseMime.startsWith(prefix)
    );
    if (!isAllowed) {
      return NextResponse.json(
        { error: "Formato de audio no compatible." },
        { status: 400 }
      );
    }

    if (file.size === 0 || file.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        {
          error:
            "El audio supera el límite de 4 MB (aprox. 3 minutos por nota de voz).",
        },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const audio = await addAudioToEntry(
      entryId,
      user.id,
      buffer,
      baseMime,
      durationSec
    );

    return NextResponse.json({ audio }, { status: 201 });
  } catch (error) {
    console.error("Audio upload error:", error);
    return NextResponse.json(
      { error: "No se pudo guardar el audio." },
      { status: 500 }
    );
  }
}
