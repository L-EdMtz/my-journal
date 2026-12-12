import { NextResponse } from "next/server";
import { getCurrentUser, isSessionLocked } from "@/lib/auth";
import { deleteAudioForUser, getAudioBinaryForUser } from "@/lib/repo";

function parseId(raw: string): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export async function GET(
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
  const audioId = parseId(rawId);
  if (!audioId) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const result = await getAudioBinaryForUser(audioId, user.id);
  if (!result) {
    return NextResponse.json({ error: "Audio no encontrado." }, { status: 404 });
  }

  const total = result.buffer.length;
  const rangeHeader = request.headers.get("range");

  // Support HTTP Range requests (required for smooth playback on iOS Safari)
  if (rangeHeader) {
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? parseInt(match[2], 10) : total - 1;
      if (start >= 0 && start < total && end >= start && end < total) {
        const chunk = result.buffer.subarray(start, end + 1);
        return new NextResponse(new Uint8Array(chunk), {
          status: 206,
          headers: {
            "Content-Type": result.mimeType,
            "Content-Range": `bytes ${start}-${end}/${total}`,
            "Accept-Ranges": "bytes",
            "Content-Length": String(chunk.length),
            "Cache-Control": "private, max-age=3600",
          },
        });
      }
    }
  }

  return new NextResponse(new Uint8Array(result.buffer), {
    status: 200,
    headers: {
      "Content-Type": result.mimeType,
      "Content-Length": String(total),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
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
  const audioId = parseId(rawId);
  if (!audioId) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  const deleted = await deleteAudioForUser(audioId, user.id);
  if (!deleted) {
    return NextResponse.json({ error: "Audio no encontrado." }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
