export type MoodKey =
  | "radiante"
  | "sereno"
  | "pensativo"
  | "nostalgico"
  | "cansado";

export interface DiaryPhoto {
  id: number;
  entryId: number;
  url: string;
  originalName: string;
  caption: string;
  createdAt: string;
}

export interface DiaryAudio {
  id: number;
  entryId: number;
  url: string;
  mimeType: string;
  durationSec: number;
  createdAt: string;
}

export interface DiaryFolder {
  id: number;
  name: string;
  color: string;
  createdAt: string;
}

export const FOLDER_COLORS = [
  "#8F4A32", // Terracota
  "#5C7A67", // Salvia
  "#5E6B8A", // Pizarra
  "#B87D3B", // Ocre
  "#8E6375", // Ciruela
  "#7D736A", // Piedra
];

export interface DiaryEntry {
  id: number;
  entryDate: string;
  title: string;
  content: string;
  mood: MoodKey | null;
  tags: string[];
  favorite: boolean;
  hidden: boolean;
  folderId: number | null;
  photos: DiaryPhoto[];
  audios: DiaryAudio[];
  createdAt: string;
  updatedAt: string;
}

export const MOOD_OPTIONS: {
  key: MoodKey;
  label: string;
  symbol: string;
  accent: string;
}[] = [
  { key: "radiante", label: "Radiante", symbol: "☀", accent: "#B87D3B" },
  { key: "sereno", label: "Sereno", symbol: "◌", accent: "#5C7A67" },
  { key: "pensativo", label: "Pensativo", symbol: "☾", accent: "#5E6B8A" },
  { key: "nostalgico", label: "Nostálgico", symbol: "❦", accent: "#8E6375" },
  { key: "cansado", label: "Cansado", symbol: "≈", accent: "#7D736A" },
];

export const VALID_MOODS = new Set<string>(MOOD_OPTIONS.map((m) => m.key));

export interface EntryRow {
  id: number;
  user_id: number;
  entry_date: string;
  title: string;
  content: string;
  mood: string | null;
  tags: string;
  favorite: number;
  hidden?: number | boolean;
  folder_id?: number | null;
  created_at: string;
  updated_at: string;
}

export interface AudioRow {
  id: number;
  entry_id: number;
  user_id: number;
  mime_type: string;
  duration_sec: number;
  created_at: string;
}

export interface FolderRow {
  id: number;
  user_id: number;
  name: string;
  color: string;
  created_at: string;
}

export interface PhotoRow {
  id: number;
  entry_id: number;
  user_id: number;
  filename: string;
  original_name: string;
  mime_type: string;
  caption: string;
  created_at: string;
}

export function rowToPhoto(row: PhotoRow): DiaryPhoto {
  return {
    id: row.id,
    entryId: row.entry_id,
    url: `/api/photos/${row.id}`,
    originalName: row.original_name,
    caption: row.caption,
    createdAt: row.created_at,
  };
}

export function rowToAudio(row: AudioRow): DiaryAudio {
  return {
    id: Number(row.id),
    entryId: Number(row.entry_id),
    url: `/api/audios/${row.id}`,
    mimeType: row.mime_type,
    durationSec: Number(row.duration_sec ?? 0),
    createdAt: row.created_at,
  };
}

export function rowToFolder(row: FolderRow): DiaryFolder {
  return {
    id: Number(row.id),
    name: row.name,
    color: row.color || "#8F4A32",
    createdAt: row.created_at,
  };
}

export function rowToEntry(
  row: EntryRow,
  photos: DiaryPhoto[] = [],
  audios: DiaryAudio[] = []
): DiaryEntry {
  let parsedTags: string[] = [];
  try {
    const raw = JSON.parse(row.tags);
    if (Array.isArray(raw)) {
      parsedTags = raw.filter((t): t is string => typeof t === "string");
    }
  } catch {
    parsedTags = [];
  }

  return {
    id: row.id,
    entryDate: row.entry_date,
    title: row.title,
    content: row.content,
    mood: row.mood && VALID_MOODS.has(row.mood) ? (row.mood as MoodKey) : null,
    tags: parsedTags,
    favorite: Boolean(row.favorite),
    hidden: Boolean(row.hidden),
    folderId:
      row.folder_id !== null && row.folder_id !== undefined
        ? Number(row.folder_id)
        : null,
    photos,
    audios,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function sanitizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of tags) {
    if (typeof item !== "string") continue;
    const cleaned = item.trim().toLowerCase().slice(0, 32);
    if (cleaned && !seen.has(cleaned) && result.length < 10) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

export function isValidDateString(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function getLocalTodayString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatLongSpanishDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  if (!year || !month || !day) return dateStr;
  const date = new Date(year, month - 1, day);
  const formatted = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatShortSpanishDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  if (!year || !month || !day) return dateStr;
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}
