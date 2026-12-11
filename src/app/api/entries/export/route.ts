import { NextResponse } from "next/server";
import { getCurrentUser, isSessionLocked } from "@/lib/auth";
import { MOOD_OPTIONS, formatLongSpanishDate } from "@/lib/entries";
import { listEntriesForUser } from "@/lib/repo";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (await isSessionLocked()) {
    return NextResponse.json({ error: "Cuaderno bloqueado." }, { status: 423 });
  }

  const allEntries = await listEntriesForUser(user.id);
  const entries = allEntries.filter((e) => !e.hidden);
  const moodLabelMap = new Map(MOOD_OPTIONS.map((m) => [m.key, m.label]));

  const sections = entries.map((entry) => {
    const lines: string[] = [];
    lines.push(`## ${formatLongSpanishDate(entry.entryDate)}`);
    if (entry.title.trim()) {
      lines.push(`### ${entry.title.trim()}`);
    }
    const meta: string[] = [];
    if (entry.mood) {
      meta.push(`Ánimo: ${moodLabelMap.get(entry.mood) ?? entry.mood}`);
    }
    if (entry.tags.length > 0) {
      meta.push(`Etiquetas: ${entry.tags.map((t) => `#${t}`).join(", ")}`);
    }
    if (entry.favorite) meta.push("★ Favorito");
    if (meta.length > 0) {
      lines.push(`*${meta.join(" · ")}*`);
    }
    lines.push("");
    lines.push(entry.content.trim() || "_(Página en blanco)_");
    lines.push("");
    lines.push("---");
    return lines.join("\n");
  });

  const markdown = [
    `# Diario de ${user.displayName}`,
    `Exportado el ${new Date().toLocaleDateString("es-ES")}`,
    "",
    "---",
    "",
    ...sections,
  ].join("\n");

  return new NextResponse(markdown, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="diario-${user.username}.md"`,
    },
  });
}
