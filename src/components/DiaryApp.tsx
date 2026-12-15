"use client";

import {
  FormEvent,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlignJustify,
  Bookmark,
  Calendar as CalendarIcon,
  Camera,
  Check,
  Clock,
  Download,
  Eye,
  EyeOff,
  Feather,
  Folder,
  FolderOpen,
  FolderPlus,
  Hash,
  ImagePlus,
  Lock,
  LogOut,
  Maximize2,
  Mic,
  Minimize2,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Type,
  UserCog,
  Users,
  X,
} from "lucide-react";
import type { AuthUser } from "@/lib/auth";
import {
  DiaryAudio,
  DiaryEntry,
  DiaryFolder,
  DiaryPhoto,
  FOLDER_COLORS,
  MOOD_OPTIONS,
  MoodKey,
  formatLongSpanishDate,
  formatShortSpanishDate,
  getLocalTodayString,
} from "@/lib/entries";
import AccountModal from "./AccountModal";
import AmbientMusicControl from "./AmbientMusicControl";
import AudioRecorder, {
  AudioRecorderHandle,
  MAX_AUDIOS_PER_NOTE,
} from "./AudioRecorder";
import LockScreen from "./LockScreen";
import MiniCalendar from "./MiniCalendar";
import PhotoGallery, {
  MAX_PHOTOS_PER_NOTE,
  PhotoGalleryHandle,
} from "./PhotoGallery";

interface DiaryAppProps {
  user: AuthUser;
  initialEntries: DiaryEntry[];
  initialFolders: DiaryFolder[];
  initialLocked: boolean;
}

type ViewFilter = "all" | "favorites" | "hidden";

interface ContextMenuState {
  x: number;
  y: number;
  type: "sidebar" | "folder" | "entry";
  folder?: DiaryFolder;
  entry?: DiaryEntry;
}

type SaveStatus = "idle" | "saving" | "saved" | "error";
type DiaryFontKey =
  | "editorial"
  | "lora"
  | "handwriting"
  | "typewriter"
  | "modern";

const DIARY_FONT_OPTIONS: {
  key: DiaryFontKey;
  label: string;
  sample: string;
  fontClass: string;
  titleSizeClass: string;
  bodySizeClass: string;
}[] = [
  {
    key: "editorial",
    label: "Editorial",
    sample: "Newsreader",
    fontClass: "diary-font-editorial",
    titleSizeClass: "text-2xl sm:text-3xl",
    bodySizeClass: "text-[17px] sm:text-[18px]",
  },
  {
    key: "lora",
    label: "Clásica",
    sample: "Lora",
    fontClass: "diary-font-lora",
    titleSizeClass: "text-2xl sm:text-[28px]",
    bodySizeClass: "text-[16px] sm:text-[17px]",
  },
  {
    key: "handwriting",
    label: "Manuscrita",
    sample: "Caveat",
    fontClass: "diary-font-handwriting",
    titleSizeClass: "text-3xl sm:text-4xl",
    bodySizeClass: "text-[22px] sm:text-[23px]",
  },
  {
    key: "typewriter",
    label: "Máquina",
    sample: "IBM Plex Mono",
    fontClass: "diary-font-typewriter",
    titleSizeClass: "text-xl sm:text-2xl",
    bodySizeClass: "text-[15px] sm:text-[15.5px]",
  },
  {
    key: "modern",
    label: "Moderna",
    sample: "Inter",
    fontClass: "diary-font-modern",
    titleSizeClass: "text-2xl sm:text-[27px]",
    bodySizeClass: "text-[16px] sm:text-[16.5px]",
  },
];

const VALID_FONTS = new Set<string>(DIARY_FONT_OPTIONS.map((f) => f.key));

const AUTO_LOCK_OPTIONS = [
  { label: "Auto-bloqueo: No", value: 0 },
  { label: "Auto-bloqueo: 2 min", value: 2 },
  { label: "Auto-bloqueo: 5 min", value: 5 },
  { label: "Auto-bloqueo: 15 min", value: 15 },
];

export default function DiaryApp({
  user,
  initialEntries,
  initialFolders,
  initialLocked,
}: DiaryAppProps) {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<AuthUser>(user);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [entries, setEntries] = useState<DiaryEntry[]>(initialEntries);
  const [folders, setFolders] = useState<DiaryFolder[]>(initialFolders);
  const [activeId, setActiveId] = useState<number | null>(
    initialEntries.find((e) => !e.hidden)?.id ?? null
  );

  // Filters, Folders & Hidden Vault
  const [searchQuery, setSearchQuery] = useState("");
  const [viewFilter, setViewFilter] = useState<ViewFilter>("all");
  const [selectedFolderId, setSelectedFolderId] = useState<
    number | "unfiled" | null
  >(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [hiddenUnlocked, setHiddenUnlocked] = useState(false);
  const [hiddenPromptOpen, setHiddenPromptOpen] = useState(false);
  const [hiddenPassword, setHiddenPassword] = useState("");
  const [hiddenPromptErr, setHiddenPromptErr] = useState<string | null>(null);
  const [checkingHiddenPass, setCheckingHiddenPass] = useState(false);

  // Folder Modal & Right-Click Context Menu
  const [folderModal, setFolderModal] = useState<{
    mode: "create" | "rename";
    folder?: DiaryFolder;
  } | null>(null);
  const [folderNameDraft, setFolderNameDraft] = useState("");
  const [folderColorDraft, setFolderColorDraft] = useState(FOLDER_COLORS[0]);
  const [savingFolder, setSavingFolder] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  // Paper & Layout Preferences
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [ruledPaper, setRuledPaper] = useState(true);
  const [nightMode, setNightMode] = useState(false);
  const [diaryFont, setDiaryFont] = useState<DiaryFontKey>("editorial");
  const [fontMenuOpen, setFontMenuOpen] = useState(false);
  const [extraMenuOpen, setExtraMenuOpen] = useState(false);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState("");
  const [audioState, setAudioState] = useState({
    recording: false,
    uploading: false,
  });
  const [photoUploading, setPhotoUploading] = useState(false);

  // Quick Lock State (persisted via server HttpOnly cookie)
  const [isLocked, setIsLocked] = useState(initialLocked);
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(0);

  // Editor State
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [tagInput, setTagInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [creating, setCreating] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightSaveRef = useRef<Promise<void> | null>(null);
  const tagInputRef = useRef("");
  const pendingPatchRef = useRef<{
    id: number;
    payload: Partial<DiaryEntry>;
  } | null>(null);
  const fontMenuRef = useRef<HTMLDivElement | null>(null);
  const extraMenuRef = useRef<HTMLDivElement | null>(null);
  const audioRecorderRef = useRef<AudioRecorderHandle | null>(null);
  const photoGalleryRef = useRef<PhotoGalleryHandle | null>(null);

  // Restore theme, paper, font & lock preferences on mount
  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem("diario_theme");
      if (savedTheme === "night") {
        setNightMode(true);
        document.documentElement.setAttribute("data-theme", "night");
      }
      const savedRuled = localStorage.getItem("diario_ruled");
      if (savedRuled === "false") {
        setRuledPaper(false);
      }
      const savedFont = localStorage.getItem("diario_font");
      if (savedFont && VALID_FONTS.has(savedFont)) {
        setDiaryFont(savedFont as DiaryFontKey);
      }
      const savedAutoLock = Number(localStorage.getItem("diario_autolock") || "0");
      if ([0, 2, 5, 15].includes(savedAutoLock)) {
        setAutoLockMinutes(savedAutoLock);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Close font menu & extra options menu on outside click or Escape
  useEffect(() => {
    if (!fontMenuOpen && !extraMenuOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (
        fontMenuOpen &&
        fontMenuRef.current &&
        !fontMenuRef.current.contains(e.target as Node)
      ) {
        setFontMenuOpen(false);
      }
      if (
        extraMenuOpen &&
        extraMenuRef.current &&
        !extraMenuRef.current.contains(e.target as Node)
      ) {
        setExtraMenuOpen(false);
      }
    }
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") {
        setFontMenuOpen(false);
        setExtraMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [fontMenuOpen, extraMenuOpen]);

  function handleSelectFont(font: DiaryFontKey) {
    setDiaryFont(font);
    setFontMenuOpen(false);
    try {
      localStorage.setItem("diario_font", font);
    } catch {
      // ignore
    }
  }

  const activeFont = useMemo(
    () =>
      DIARY_FONT_OPTIONS.find((f) => f.key === diaryFont) ??
      DIARY_FONT_OPTIONS[0],
    [diaryFont]
  );

  function toggleTheme() {
    setNightMode((prev) => {
      const next = !prev;
      if (next) {
        document.documentElement.setAttribute("data-theme", "night");
      } else {
        document.documentElement.removeAttribute("data-theme");
      }
      try {
        localStorage.setItem("diario_theme", next ? "night" : "paper");
      } catch {
        // ignore
      }
      return next;
    });
  }

  function toggleRuledPaper() {
    setRuledPaper((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("diario_ruled", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  function handleAutoLockChange(minutes: number) {
    setAutoLockMinutes(minutes);
    try {
      localStorage.setItem("diario_autolock", String(minutes));
    } catch {
      // ignore
    }
  }

  const visibleEntries = useMemo(
    () => entries.filter((e) => !e.hidden),
    [entries]
  );

  const hiddenEntries = useMemo(
    () => entries.filter((e) => e.hidden),
    [entries]
  );

  const activeEntry = useMemo(() => {
    const found = entries.find((e) => e.id === activeId) ?? null;
    if (!found) return null;
    // Never show a hidden note outside the unlocked Hidden view
    if (found.hidden && (viewFilter !== "hidden" || !hiddenUnlocked)) {
      return null;
    }
    return found;
  }, [entries, activeId, viewFilter, hiddenUnlocked]);

  // All dates that have at least one entry in the current scope (for calendar dots)
  const scopedEntries = useMemo(
    () =>
      viewFilter === "hidden"
        ? hiddenUnlocked
          ? hiddenEntries
          : []
        : visibleEntries,
    [viewFilter, hiddenUnlocked, hiddenEntries, visibleEntries]
  );

  const entryDates = useMemo(() => {
    const set = new Set<string>();
    for (const e of scopedEntries) {
      set.add(e.entryDate);
    }
    return set;
  }, [scopedEntries]);

  // All unique tags in the current scope for tag filtering
  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of scopedEntries) {
      for (const tag of e.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [scopedEntries]);

  const folderMap = useMemo(() => {
    const map = new Map<number, DiaryFolder>();
    for (const f of folders) map.set(f.id, f);
    return map;
  }, [folders]);

  const folderCounts = useMemo(() => {
    const map = new Map<number, number>();
    let unfiled = 0;
    for (const e of scopedEntries) {
      if (e.folderId !== null && folderMap.has(e.folderId)) {
        map.set(e.folderId, (map.get(e.folderId) ?? 0) + 1);
      } else {
        unfiled += 1;
      }
    }
    return { byId: map, unfiled };
  }, [scopedEntries, folderMap]);

  // Filtered entries for sidebar list
  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedEntries.filter((entry) => {
      if (viewFilter === "favorites" && !entry.favorite) return false;
      if (selectedFolderId === "unfiled") {
        if (entry.folderId !== null) return false;
      } else if (typeof selectedFolderId === "number") {
        if (entry.folderId !== selectedFolderId) return false;
      }
      if (selectedTag && !entry.tags.includes(selectedTag)) return false;
      if (selectedDate && entry.entryDate !== selectedDate) return false;
      if (q) {
        const hay = `${entry.title} ${entry.content} ${entry.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    scopedEntries,
    searchQuery,
    viewFilter,
    selectedFolderId,
    selectedTag,
    selectedDate,
  ]);

  // Close custom right-click context menu on outside click / Escape / scroll
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [contextMenu]);

  // Persist pending patches strictly one at a time (prevents out-of-order overwrites)
  const flushSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (inFlightSaveRef.current) {
      await inFlightSaveRef.current;
      if (!pendingPatchRef.current) return;
    }

    const runQueue = async () => {
      while (pendingPatchRef.current) {
        const pending = pendingPatchRef.current;
        pendingPatchRef.current = null;

        setSaveStatus("saving");
        try {
          const res = await fetch(`/api/entries/${pending.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(pending.payload),
            keepalive: true,
          });

          if (!res.ok) {
            setSaveStatus("error");
            return;
          }

          const data = await res.json();
          const latestPending = pendingPatchRef.current as {
            id: number;
            payload: Partial<DiaryEntry>;
          } | null;

          if (data.entry) {
            const hasNewerLocalEdits = latestPending?.id === data.entry.id;
            setEntries((prev) => {
              const next = prev.map((item) => {
                if (item.id !== data.entry.id) return item;
                if (hasNewerLocalEdits) {
                  return { ...item, updatedAt: data.entry.updatedAt };
                }
                return {
                  ...item,
                  entryDate: data.entry.entryDate,
                  mood: data.entry.mood,
                  tags: data.entry.tags,
                  favorite: data.entry.favorite,
                  hidden: data.entry.hidden,
                  folderId: data.entry.folderId,
                  updatedAt: data.entry.updatedAt,
                };
              });
              if (pending.payload.entryDate !== undefined) {
                return next.sort((a, b) => {
                  if (a.entryDate !== b.entryDate) {
                    return b.entryDate.localeCompare(a.entryDate);
                  }
                  return b.id - a.id;
                });
              }
              return next;
            });
          }
          if (!latestPending) {
            setSaveStatus("saved");
          }
        } catch {
          setSaveStatus("error");
          return;
        }
      }
    };

    const promise = runQueue().finally(() => {
      if (inFlightSaveRef.current === promise) {
        inFlightSaveRef.current = null;
      }
    });
    inFlightSaveRef.current = promise;
    await promise;
  }, []);

  const lockNotebook = useCallback(async () => {
    // Lock UI immediately so nothing remains visible even on slow networks
    setMobileDrawerOpen(false);
    setHiddenUnlocked(false);
    setHiddenPromptOpen(false);
    setViewFilter("all");
    setIsLocked(true);

    // Persist lock on server HttpOnly cookie (survives closing tab/browser)
    const lockReq = fetch("/api/auth/lock", {
      method: "POST",
      keepalive: true,
    }).catch(() => {});

    await Promise.all([flushSave(), lockReq]);
  }, [flushSave]);

  const unlockNotebook = useCallback(async () => {
    // Reload entries & folders from server if the page originally rendered in locked SSR state
    if (entries.length === 0) {
      try {
        const [entriesRes, foldersRes] = await Promise.all([
          fetch("/api/entries"),
          fetch("/api/folders"),
        ]);
        if (entriesRes.ok) {
          const data = await entriesRes.json();
          const fetched: DiaryEntry[] = data.entries ?? [];
          setEntries(fetched);
          setActiveId(fetched.find((e) => !e.hidden)?.id ?? null);
        }
        if (foldersRes.ok) {
          const fData = await foldersRes.json();
          setFolders(fData.folders ?? []);
        }
      } catch {
        // ignore and let user retry
      }
    } else {
      const current = entries.find((e) => e.id === activeId);
      if (!current || current.hidden) {
        setActiveId(entries.find((e) => !e.hidden)?.id ?? null);
      }
    }
    setIsLocked(false);
  }, [entries, activeId]);

  // Auto-lock on inactivity
  useEffect(() => {
    if (autoLockMinutes <= 0 || isLocked) return;

    let idleTimer: ReturnType<typeof setTimeout>;
    const timeoutMs = autoLockMinutes * 60 * 1000;

    const resetTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        void lockNotebook();
      }, timeoutMs);
    };

    const events = ["pointerdown", "keydown", "scroll", "touchstart"];
    for (const ev of events) {
      window.addEventListener(ev, resetTimer, { passive: true });
    }
    resetTimer();

    return () => {
      clearTimeout(idleTimer);
      for (const ev of events) {
        window.removeEventListener(ev, resetTimer);
      }
    };
  }, [autoLockMinutes, isLocked, lockNotebook]);

  // Schedule debounced autosave
  const updateActiveEntry = useCallback(
    (patch: Partial<DiaryEntry>, immediate = false) => {
      if (!activeEntry) return;
      const targetId = activeEntry.id;

      setEntries((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? { ...item, ...patch, updatedAt: new Date().toISOString() }
            : item
        )
      );

      pendingPatchRef.current = {
        id: targetId,
        payload: {
          ...(pendingPatchRef.current?.id === targetId
            ? pendingPatchRef.current.payload
            : {}),
          ...patch,
        },
      };

      setSaveStatus("saving");

      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }

      if (immediate) {
        void flushSave();
      } else {
        saveTimerRef.current = setTimeout(() => {
          void flushSave();
        }, 650);
      }
    },
    [activeEntry, flushSave]
  );

  const commitTagInput = useCallback(() => {
    const raw = tagInputRef.current;
    if (!raw.trim() || !activeEntry) return;

    const parts = raw
      .split(",")
      .map((part) => part.trim().toLowerCase().replace(/^#/, "").slice(0, 32))
      .filter(Boolean);

    tagInputRef.current = "";
    setTagInput("");

    if (parts.length === 0) return;

    const nextTags = [...activeEntry.tags];
    let changed = false;
    for (const part of parts) {
      if (!nextTags.includes(part) && nextTags.length < 10) {
        nextTags.push(part);
        changed = true;
      }
    }

    if (changed) {
      updateActiveEntry({ tags: nextTags }, true);
    }
  }, [activeEntry, updateActiveEntry]);

  // Flush pending edits/tags when user switches tab or closes browser
  useEffect(() => {
    function handlePageLeave() {
      commitTagInput();
      if (pendingPatchRef.current) {
        void flushSave();
      }
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") {
        handlePageLeave();
      }
    }
    window.addEventListener("pagehide", handlePageLeave);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", handlePageLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [commitTagInput, flushSave]);

  // Keyboard shortcuts: Ctrl+S (save), Ctrl+Shift+L (quick lock)
  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        commitTagInput();
        void flushSave();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "l"
      ) {
        e.preventDefault();
        if (!isLocked) {
          commitTagInput();
          void lockNotebook();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commitTagInput, flushSave, isLocked, lockNotebook]);

  async function handleSelectEntry(id: number) {
    if (id === activeId) {
      setMobileDrawerOpen(false);
      return;
    }
    commitTagInput();
    await flushSave();
    setConfirmDelete(false);
    tagInputRef.current = "";
    setTagInput("");
    setActiveId(id);
    setSaveStatus("idle");
    setMobileDrawerOpen(false);
  }

  async function handleCreateEntry(customDate?: string) {
    if (creating) return;
    setCreating(true);
    commitTagInput();
    await flushSave();

    try {
      const targetDate = customDate || selectedDate || getLocalTodayString();
      const createAsHidden = viewFilter === "hidden" && hiddenUnlocked;
      const targetFolderId =
        typeof selectedFolderId === "number" ? selectedFolderId : null;
      const res = await fetch("/api/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entryDate: targetDate,
          title: "",
          content: "",
          hidden: createAsHidden,
          folderId: targetFolderId,
        }),
      });

      if (!res.ok) return;
      const data = await res.json();
      const created: DiaryEntry = data.entry;

      setEntries((prev) =>
        [created, ...prev].sort((a, b) => {
          if (a.entryDate !== b.entryDate) {
            return b.entryDate.localeCompare(a.entryDate);
          }
          return b.id - a.id;
        })
      );
      setActiveId(created.id);
      setConfirmDelete(false);
      setSaveStatus("idle");
      setMobileDrawerOpen(false);
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteActive() {
    if (!activeEntry) return;
    const idToDelete = activeEntry.id;

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingPatchRef.current = null;

    const res = await fetch(`/api/entries/${idToDelete}`, {
      method: "DELETE",
    });

    if (!res.ok) return;

    const remaining = entries.filter((e) => e.id !== idToDelete);
    setEntries(remaining);
    const nextInScope =
      viewFilter === "hidden" && hiddenUnlocked
        ? remaining.find((e) => e.hidden)
        : remaining.find((e) => !e.hidden);
    setActiveId(nextInScope?.id ?? null);
    setConfirmDelete(false);
    setSaveStatus("idle");
  }

  async function handleToggleHideActive() {
    if (!activeEntry) return;
    const nextHidden = !activeEntry.hidden;
    const currentId = activeEntry.id;

    updateActiveEntry({ hidden: nextHidden }, true);

    // Move smoothly to the next note remaining in the current view
    const nextInScope = entries.find(
      (e) => e.id !== currentId && (nextHidden ? !e.hidden : e.hidden)
    );
    setActiveId(nextInScope?.id ?? null);
    setConfirmDelete(false);
  }

  function handleSwitchFilter(next: ViewFilter) {
    if (next === "hidden") {
      if (hiddenUnlocked) {
        setViewFilter("hidden");
        setActiveId(hiddenEntries[0]?.id ?? null);
      } else {
        setHiddenPassword("");
        setHiddenPromptErr(null);
        setHiddenPromptOpen(true);
      }
      return;
    }

    // Leaving hidden section immediately re-locks it
    setViewFilter(next);
    setHiddenUnlocked(false);
    const nextPool =
      next === "favorites"
        ? visibleEntries.filter((e) => e.favorite)
        : visibleEntries;
    const currentStillVisible = nextPool.some((e) => e.id === activeId);
    if (!currentStillVisible) {
      setActiveId(nextPool[0]?.id ?? null);
    }
  }

  async function handleUnlockHiddenSubmit(e: FormEvent) {
    e.preventDefault();
    if (!hiddenPassword || checkingHiddenPass) return;
    setHiddenPromptErr(null);
    setCheckingHiddenPass(true);
    try {
      const res = await fetch("/api/auth/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: hiddenPassword, clearLock: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setHiddenPromptErr(data.error || "Contraseña incorrecta.");
        return;
      }
      setHiddenPassword("");
      setHiddenPromptOpen(false);
      setHiddenUnlocked(true);
      setViewFilter("hidden");
      setSelectedDate(null);
      setActiveId(hiddenEntries[0]?.id ?? null);
    } catch {
      setHiddenPromptErr("No se pudo verificar tu contraseña.");
    } finally {
      setCheckingHiddenPass(false);
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    commitTagInput();
    await flushSave();
    await fetch("/api/auth/logout", { method: "POST" });
    router.refresh();
  }

  function handleAddTag(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" && e.key !== ",") return;
    e.preventDefault();
    commitTagInput();
  }

  function handleRemoveTag(tagToRemove: string) {
    if (!activeEntry) return;
    updateActiveEntry(
      { tags: activeEntry.tags.filter((t) => t !== tagToRemove) },
      true
    );
  }

  function handleAudioAdded(audio: DiaryAudio) {
    setEntries((prev) =>
      prev.map((entry) =>
        entry.id === audio.entryId
          ? { ...entry, audios: [...entry.audios, audio] }
          : entry
      )
    );
  }

  function handleAudioDeleted(audioId: number) {
    setEntries((prev) =>
      prev.map((entry) => ({
        ...entry,
        audios: entry.audios.filter((a) => a.id !== audioId),
      }))
    );
  }

  function handlePhotoAdded(photo: DiaryPhoto) {
    setEntries((prev) =>
      prev.map((entry) =>
        entry.id === photo.entryId
          ? { ...entry, photos: [...entry.photos, photo] }
          : entry
      )
    );
  }

  function handlePhotoUpdated(photo: DiaryPhoto) {
    setEntries((prev) =>
      prev.map((entry) =>
        entry.id === photo.entryId
          ? {
              ...entry,
              photos: entry.photos.map((p) => (p.id === photo.id ? photo : p)),
            }
          : entry
      )
    );
  }

  function handlePhotoDeleted(photoId: number) {
    setEntries((prev) =>
      prev.map((entry) => ({
        ...entry,
        photos: entry.photos.filter((p) => p.id !== photoId),
      }))
    );
  }

  function openCreateFolderModal() {
    setContextMenu(null);
    setFolderNameDraft("");
    setFolderColorDraft(FOLDER_COLORS[folders.length % FOLDER_COLORS.length]);
    setFolderModal({ mode: "create" });
  }

  function openRenameFolderModal(folder: DiaryFolder) {
    setContextMenu(null);
    setFolderNameDraft(folder.name);
    setFolderColorDraft(folder.color || FOLDER_COLORS[0]);
    setFolderModal({ mode: "rename", folder });
  }

  async function handleSaveFolder(e: FormEvent) {
    e.preventDefault();
    if (!folderModal || savingFolder) return;
    const trimmed = folderNameDraft.trim();
    if (!trimmed) return;

    setSavingFolder(true);
    try {
      if (folderModal.mode === "create") {
        const res = await fetch("/api/folders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: trimmed, color: folderColorDraft }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.folder) {
          setFolders((prev) => [...prev, data.folder]);
        }
      } else if (folderModal.folder) {
        const res = await fetch(`/api/folders/${folderModal.folder.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: trimmed, color: folderColorDraft }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.folder) {
          setFolders((prev) =>
            prev.map((f) => (f.id === data.folder.id ? data.folder : f))
          );
        }
      }
      setFolderModal(null);
    } finally {
      setSavingFolder(false);
    }
  }

  async function handleDeleteFolder(folderId: number) {
    setContextMenu(null);
    const res = await fetch(`/api/folders/${folderId}`, { method: "DELETE" });
    if (!res.ok) return;
    setFolders((prev) => prev.filter((f) => f.id !== folderId));
    setEntries((prev) =>
      prev.map((e) => (e.folderId === folderId ? { ...e, folderId: null } : e))
    );
    if (selectedFolderId === folderId) {
      setSelectedFolderId(null);
    }
  }

  async function moveEntryToFolder(entryId: number, folderId: number | null) {
    setContextMenu(null);
    setEntries((prev) =>
      prev.map((e) => (e.id === entryId ? { ...e, folderId } : e))
    );
    await fetch(`/api/entries/${entryId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderId }),
    }).catch(() => {});
  }

  function openContextMenu(
    e: ReactMouseEvent,
    payload: Omit<ContextMenuState, "x" | "y">
  ) {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 210;
    const menuHeight = 230;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({
      x: Math.max(8, x),
      y: Math.max(8, y),
      ...payload,
    });
  }

  function handleCalendarSelect(date: string | null) {
    setSelectedDate(date);
    if (date) {
      const pool =
        viewFilter === "hidden" && hiddenUnlocked
          ? hiddenEntries
          : visibleEntries;
      const firstOnDate = pool.find((e) => e.entryDate === date);
      if (firstOnDate) {
        void handleSelectEntry(firstOnDate.id);
      }
    }
  }

  const wordCount = useMemo(() => {
    if (!activeEntry?.content.trim()) return 0;
    return activeEntry.content.trim().split(/\s+/).length;
  }, [activeEntry?.content]);

  // When locked, do not render private diary content in the DOM
  if (isLocked) {
    return (
      <LockScreen
        user={currentUser}
        onUnlock={() => void unlockNotebook()}
        onLogout={() => void handleLogout()}
      />
    );
  }

  const showSidebar = !focusMode && sidebarOpen;

  const sidebarContent = (
    <div
      className="h-full flex flex-col border-r"
      style={{
        backgroundColor: "var(--paper-sidebar)",
        borderColor: "var(--rule-color)",
      }}
    >
      {/* Notebook Owner Header */}
      <div
        className="px-4 pt-5 pb-4 border-b flex items-center justify-between gap-2"
        style={{ borderColor: "var(--rule-color)" }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Feather
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--accent)" }}
            />
            <h1
              className="font-serif-paper text-lg font-medium truncate"
              style={{ color: "var(--ink-primary)" }}
            >
              Cuaderno de {currentUser.displayName}
            </h1>
          </div>
          <p
            className="text-[11px] mt-0.5 truncate"
            style={{ color: "var(--ink-muted)" }}
          >
            @{currentUser.username} · {visibleEntries.length}{" "}
            {visibleEntries.length === 1 ? "página" : "páginas"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setMobileDrawerOpen(false)}
          className="lg:hidden p-2 rounded-md cursor-pointer"
          style={{ color: "var(--ink-secondary)" }}
          aria-label="Cerrar índice"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary CTA */}
      <div className="px-4 pt-3.5 pb-2">
        <button
          type="button"
          onClick={() => void handleCreateEntry()}
          disabled={creating}
          className="w-full py-2.5 px-3.5 rounded-lg text-sm sm:text-xs font-medium text-white flex items-center justify-center gap-2 transition-opacity cursor-pointer disabled:opacity-60 shadow-xs"
          style={{ backgroundColor: "var(--accent)" }}
        >
          <Plus className="w-4 h-4" />
          {creating ? "Abriendo hoja..." : "Nueva página"}
        </button>
      </div>

      {/* Calendar + Folders + Search + Tag Filter + List */}
      <div
        className="flex-1 overflow-y-auto px-4 py-2 space-y-3.5"
        onContextMenu={(e) => openContextMenu(e, { type: "sidebar" })}
      >
        <MiniCalendar
          entryDates={entryDates}
          selectedDate={selectedDate}
          onSelectDate={handleCalendarSelect}
        />

        {/* Folders Section (Right-click on PC or + Carpeta button on mobile) */}
        <div
          className="rounded-xl p-2.5 border space-y-2"
          style={{
            backgroundColor: "var(--paper-bg)",
            borderColor: "var(--rule-color)",
          }}
          onContextMenu={(e) => openContextMenu(e, { type: "sidebar" })}
        >
          <div className="flex items-center justify-between gap-2 px-1">
            <span
              className="text-[11px] font-medium flex items-center gap-1.5"
              style={{ color: "var(--ink-secondary)" }}
            >
              <Folder className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
              Carpetas
            </span>
            <button
              type="button"
              onClick={openCreateFolderModal}
              title="Crear carpeta nueva (también puedes usar clic derecho)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              <FolderPlus className="w-3 h-3" />
              <span>Nueva</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedFolderId(null)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer"
              style={
                selectedFolderId === null
                  ? {
                      backgroundColor: "var(--accent-soft)",
                      color: "var(--accent)",
                    }
                  : { color: "var(--ink-secondary)" }
              }
            >
              Todas
            </button>

            {folders.map((folder) => {
              const isPicked = selectedFolderId === folder.id;
              const count = folderCounts.byId.get(folder.id) ?? 0;
              return (
                <div
                  key={folder.id}
                  onContextMenu={(e) =>
                    openContextMenu(e, { type: "folder", folder })
                  }
                  className="inline-flex items-center rounded-lg border transition-colors"
                  style={{
                    backgroundColor: isPicked
                      ? "var(--accent-soft)"
                      : "var(--paper-sidebar)",
                    borderColor: isPicked
                      ? "var(--accent)"
                      : "var(--rule-color)",
                  }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedFolderId(isPicked ? null : folder.id)
                    }
                    className="pl-2 pr-1.5 py-1 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer max-w-[140px]"
                    style={{
                      color: isPicked
                        ? "var(--accent)"
                        : "var(--ink-primary)",
                    }}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: folder.color }}
                    />
                    <span className="truncate">{folder.name}</span>
                    <span
                      className="text-[10px]"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      {count}
                    </span>
                  </button>
                  {isPicked && (
                    <div className="flex items-center pr-1 gap-0.5">
                      <button
                        type="button"
                        onClick={() => openRenameFolderModal(folder)}
                        aria-label={`Renombrar carpeta ${folder.name}`}
                        title="Renombrar carpeta"
                        className="p-1 rounded hover:opacity-75 cursor-pointer"
                        style={{ color: "var(--ink-secondary)" }}
                      >
                        <Pencil className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteFolder(folder.id)}
                        aria-label={`Eliminar carpeta ${folder.name}`}
                        title="Eliminar carpeta (conserva sus notas)"
                        className="p-1 rounded hover:opacity-75 cursor-pointer"
                        style={{ color: "#9A342A" }}
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {folders.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSelectedFolderId(
                    selectedFolderId === "unfiled" ? null : "unfiled"
                  )
                }
                className="px-2 py-1 rounded-lg text-[11px] transition-colors cursor-pointer"
                style={
                  selectedFolderId === "unfiled"
                    ? {
                        backgroundColor: "var(--accent-soft)",
                        color: "var(--accent)",
                        fontWeight: 500,
                      }
                    : { color: "var(--ink-muted)" }
                }
              >
                Sin carpeta ({folderCounts.unfiled})
              </button>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2"
            style={{ color: "var(--ink-muted)" }}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar en tus páginas..."
            className="w-full pl-8 pr-8 py-2 text-base sm:text-xs rounded-lg border outline-none"
            style={{
              backgroundColor: "var(--paper-bg)",
              borderColor: "var(--rule-color)",
              color: "var(--ink-primary)",
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Limpiar búsqueda"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 cursor-pointer"
              style={{ color: "var(--ink-muted)" }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleSwitchFilter("all")}
            className="px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-full text-xs sm:text-[11px] font-medium transition-colors cursor-pointer"
            style={
              viewFilter === "all"
                ? {
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent)",
                  }
                : { color: "var(--ink-secondary)" }
            }
          >
            Todas
          </button>
          <button
            type="button"
            onClick={() => handleSwitchFilter("favorites")}
            className="px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-full text-xs sm:text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
            style={
              viewFilter === "favorites"
                ? {
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent)",
                  }
                : { color: "var(--ink-secondary)" }
            }
          >
            <Bookmark className="w-3 h-3" />
            Favoritas
          </button>
          <button
            type="button"
            onClick={() => handleSwitchFilter("hidden")}
            title="Ver notas ocultas (requiere contraseña)"
            className="px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-full text-xs sm:text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
            style={
              viewFilter === "hidden"
                ? {
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent)",
                  }
                : { color: "var(--ink-secondary)" }
            }
          >
            <EyeOff className="w-3 h-3" />
            Ocultas
          </button>
          {selectedDate && (
            <button
              type="button"
              onClick={() => setSelectedDate(null)}
              className="px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer border"
              style={{
                backgroundColor: "var(--paper-bg)",
                borderColor: "var(--rule-color)",
                color: "var(--ink-primary)",
              }}
            >
              {formatShortSpanishDate(selectedDate)}
              <X className="w-3 h-3" />
            </button>
          )}
          {selectedTag && (
            <button
              type="button"
              onClick={() => setSelectedTag(null)}
              className="px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer border"
              style={{
                backgroundColor: "var(--accent-soft)",
                borderColor: "var(--accent)",
                color: "var(--accent)",
              }}
            >
              #{selectedTag}
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Tag Filter Strip */}
        {availableTags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <Hash
              className="w-3 h-3 shrink-0"
              style={{ color: "var(--ink-muted)" }}
            />
            {availableTags.map(([tag, count]) => {
              const isPicked = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(isPicked ? null : tag)}
                  className="shrink-0 px-2 py-0.5 rounded-md text-[11px] border transition-colors cursor-pointer"
                  style={
                    isPicked
                      ? {
                          backgroundColor: "var(--accent-soft)",
                          borderColor: "var(--accent)",
                          color: "var(--accent)",
                          fontWeight: 500,
                        }
                      : {
                          backgroundColor: "var(--paper-bg)",
                          borderColor: "var(--rule-color)",
                          color: "var(--ink-secondary)",
                        }
                  }
                >
                  #{tag}{" "}
                  <span style={{ color: "var(--ink-muted)" }}>{count}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Entries Index */}
        <div className="space-y-1.5 pb-4">
          {filteredEntries.length === 0 ? (
            <div
              className="text-center py-6 px-3 rounded-xl border border-dashed"
              style={{ borderColor: "var(--rule-color)" }}
            >
              <p
                className="text-xs font-serif-paper italic"
                style={{ color: "var(--ink-secondary)" }}
              >
                {selectedDate
                  ? "No hay páginas en esta fecha."
                  : viewFilter === "hidden"
                    ? "No tienes notas ocultas todavía."
                    : searchQuery || viewFilter === "favorites"
                      ? "No encontramos páginas con ese filtro."
                      : "Tu cuaderno está listo para su primera página."}
              </p>
              {selectedDate && (
                <button
                  type="button"
                  onClick={() => void handleCreateEntry(selectedDate)}
                  className="mt-2.5 text-xs font-medium underline underline-offset-4 cursor-pointer"
                  style={{ color: "var(--accent)" }}
                >
                  Escribir en esta fecha
                </button>
              )}
            </div>
          ) : (
            filteredEntries.map((entry) => {
              const isSelected = entry.id === activeId;
              const moodInfo = entry.mood
                ? MOOD_OPTIONS.find((m) => m.key === entry.mood)
                : null;
              const entryFolder =
                entry.folderId !== null
                  ? folderMap.get(entry.folderId) ?? null
                  : null;
              const preview = entry.content.trim().replace(/\s+/g, " ").slice(0, 72);

              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => void handleSelectEntry(entry.id)}
                  onContextMenu={(e) =>
                    openContextMenu(e, { type: "entry", entry })
                  }
                  className="w-full text-left p-3 rounded-xl border transition-all cursor-pointer"
                  style={{
                    backgroundColor: isSelected
                      ? "var(--paper-bg)"
                      : "transparent",
                    borderColor: isSelected
                      ? "var(--rule-color)"
                      : "transparent",
                    boxShadow: isSelected
                      ? "0 2px 8px rgba(45, 34, 22, 0.06)"
                      : "none",
                  }}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span
                      className="text-[11px] font-medium"
                      style={{
                        color: isSelected
                          ? "var(--accent)"
                          : "var(--ink-muted)",
                      }}
                    >
                      {formatShortSpanishDate(entry.entryDate)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {entryFolder && (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor: "var(--paper-sidebar)",
                            color: "var(--ink-secondary)",
                          }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: entryFolder.color }}
                          />
                          <span className="max-w-[68px] truncate">
                            {entryFolder.name}
                          </span>
                        </span>
                      )}
                      {entry.photos.length > 0 && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[10px]"
                          style={{ color: "var(--ink-muted)" }}
                          title={`${entry.photos.length} foto(s)`}
                        >
                          <Camera className="w-3 h-3" />
                        </span>
                      )}
                      {entry.audios.length > 0 && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[10px]"
                          style={{ color: "var(--ink-muted)" }}
                          title={`${entry.audios.length} audio(s)`}
                        >
                          <Mic className="w-3 h-3" />
                        </span>
                      )}
                      {moodInfo && (
                        <span
                          className="text-xs"
                          title={moodInfo.label}
                          style={{ color: moodInfo.accent }}
                        >
                          {moodInfo.symbol}
                        </span>
                      )}
                      {entry.favorite && (
                        <Bookmark
                          className="w-3 h-3 fill-current"
                          style={{ color: "var(--accent)" }}
                        />
                      )}
                    </div>
                  </div>
                  <p
                    className="font-serif-paper text-sm font-medium truncate"
                    style={{ color: "var(--ink-primary)" }}
                  >
                    {entry.title.trim() || "Página sin título"}
                  </p>
                  {preview && (
                    <p
                      className="text-[11px] mt-0.5 line-clamp-2 leading-relaxed"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      {preview}
                    </p>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Auto-lock & Footer Actions */}
      <div
        className="px-4 pt-2.5 pb-safe border-t space-y-2.5"
        style={{ borderColor: "var(--rule-color)" }}
      >
        <label className="flex items-center gap-2 text-[11px]">
          <Clock
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: "var(--ink-muted)" }}
          />
          <select
            value={autoLockMinutes}
            onChange={(e) => handleAutoLockChange(Number(e.target.value))}
            aria-label="Tiempo de auto-bloqueo por inactividad"
            className="w-full bg-transparent outline-none text-xs sm:text-[11px] py-1 cursor-pointer"
            style={{ color: "var(--ink-secondary)" }}
          >
            {AUTO_LOCK_OPTIONS.map((opt) => (
              <option
                key={opt.value}
                value={opt.value}
                style={{
                  backgroundColor: "var(--paper-bg)",
                  color: "var(--ink-primary)",
                }}
              >
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              title={
                nightMode ? "Cambiar a papel crema" : "Cambiar a tinta nocturna"
              }
              className="p-2 rounded-lg transition-colors cursor-pointer hover:opacity-80"
              style={{ color: "var(--ink-secondary)" }}
            >
              {nightMode ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            <a
              href="/api/entries/export"
              download
              title="Exportar todo tu diario en Markdown (.md)"
              className="p-2 rounded-lg transition-colors hover:opacity-80"
              style={{ color: "var(--ink-secondary)" }}
            >
              <Download className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={() => void lockNotebook()}
              title="Bloquear cuaderno ahora (Ctrl+Shift+L)"
              className="p-2 rounded-lg transition-colors cursor-pointer hover:opacity-80"
              style={{ color: "var(--accent)" }}
            >
              <Lock className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileDrawerOpen(false);
                setAccountModalOpen(true);
              }}
              title={
                currentUser.role === "admin"
                  ? "Cuenta, recuperación y gestionar usuarios"
                  : "Mi cuenta y recuperación de contraseña"
              }
              className="p-2 rounded-lg transition-colors cursor-pointer hover:opacity-80"
              style={{ color: "var(--ink-secondary)" }}
            >
              {currentUser.role === "admin" ? (
                <Users className="w-4 h-4" />
              ) : (
                <UserCog className="w-4 h-4" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer hover:opacity-80"
            style={{ color: "var(--ink-secondary)" }}
          >
            <LogOut className="w-3.5 h-3.5" />
            {loggingOut ? "Saliendo..." : "Salir"}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh flex relative">
      {/* Desktop Sidebar */}
      {showSidebar && (
        <aside className="hidden lg:block w-80 shrink-0 h-dvh sticky top-0">
          {sidebarContent}
        </aside>
      )}

      {/* Mobile Drawer Overlay */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-80 max-w-[86vw] h-full shadow-2xl">
            {sidebarContent}
          </div>
          <button
            type="button"
            aria-label="Cerrar menú"
            onClick={() => setMobileDrawerOpen(false)}
            className="flex-1 bg-black/40 backdrop-blur-[1px]"
          />
        </div>
      )}

      {/* Main Writing Desk */}
      <main className="flex-1 min-w-0 flex flex-col">
        {/* Quiet Responsive Desk Toolbar */}
        <header
          className="sticky top-0 z-20 px-3 sm:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-2 backdrop-blur-md"
          style={{ backgroundColor: "color-mix(in srgb, var(--desk-bg) 82%, transparent)" }}
        >
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Mobile menu trigger */}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden h-9 w-9 flex items-center justify-center rounded-lg border cursor-pointer"
              style={{
                backgroundColor: "var(--paper-bg)",
                borderColor: "var(--rule-color)",
                color: "var(--ink-secondary)",
              }}
              aria-label="Abrir índice"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>

            {/* Mobile quick new page button */}
            <button
              type="button"
              onClick={() => void handleCreateEntry()}
              disabled={creating}
              className="lg:hidden h-9 w-9 flex items-center justify-center rounded-lg text-white cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: "var(--accent)" }}
              aria-label="Nueva página"
              title="Nueva página"
            >
              <Plus className="w-4 h-4" />
            </button>

            {/* Desktop sidebar toggle */}
            {!focusMode && (
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: "var(--paper-bg)",
                  borderColor: "var(--rule-color)",
                  color: "var(--ink-secondary)",
                }}
                title={sidebarOpen ? "Ocultar índice" : "Mostrar índice"}
              >
                {sidebarOpen ? (
                  <PanelLeftClose className="w-3.5 h-3.5" />
                ) : (
                  <PanelLeftOpen className="w-3.5 h-3.5" />
                )}
                <span>Índice</span>
              </button>
            )}

            {/* Ruled / Plain toggle */}
            {activeEntry && (
              <button
                type="button"
                onClick={toggleRuledPaper}
                className="h-9 sm:h-auto px-2.5 sm:py-1.5 flex items-center gap-1.5 rounded-lg text-xs border cursor-pointer transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: "var(--paper-bg)",
                  borderColor: "var(--rule-color)",
                  color: ruledPaper ? "var(--accent)" : "var(--ink-secondary)",
                }}
                title="Alternar entre papel rayado y papel liso"
              >
                <AlignJustify className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {ruledPaper ? "Rayado" : "Liso"}
                </span>
              </button>
            )}

            {/* Font Picker */}
            {activeEntry && (
              <div ref={fontMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setFontMenuOpen((v) => !v)}
                  aria-expanded={fontMenuOpen}
                  aria-haspopup="menu"
                  title="Cambiar fuente del diario"
                  className="h-9 sm:h-auto px-2.5 sm:py-1.5 flex items-center gap-1.5 rounded-lg text-xs border cursor-pointer transition-opacity hover:opacity-85"
                  style={{
                    backgroundColor: fontMenuOpen
                      ? "var(--accent-soft)"
                      : "var(--paper-bg)",
                    borderColor: fontMenuOpen
                      ? "var(--accent)"
                      : "var(--rule-color)",
                    color: fontMenuOpen
                      ? "var(--accent)"
                      : "var(--ink-secondary)",
                  }}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{activeFont.label}</span>
                </button>

                {fontMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Seleccionar fuente"
                    className="absolute left-0 mt-1.5 w-52 rounded-xl border p-1.5 shadow-xl z-30"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                    }}
                  >
                    <p
                      className="px-2.5 pt-1 pb-1.5 text-[10px] font-medium uppercase tracking-wider"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      Tipo de letra
                    </p>
                    {DIARY_FONT_OPTIONS.map((opt) => {
                      const isCurrent = opt.key === diaryFont;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isCurrent}
                          onClick={() => handleSelectFont(opt.key)}
                          className="w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer"
                          style={{
                            backgroundColor: isCurrent
                              ? "var(--accent-soft)"
                              : "transparent",
                            color: isCurrent
                              ? "var(--accent)"
                              : "var(--ink-primary)",
                          }}
                        >
                          <div className="min-w-0">
                            <div
                              className={`${opt.fontClass} text-sm leading-tight truncate`}
                            >
                              {opt.label}
                            </div>
                            <div
                              className="text-[10px] truncate"
                              style={{ color: "var(--ink-muted)" }}
                            >
                              {opt.sample}
                            </div>
                          </div>
                          {isCurrent && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Ambient Concentration Music Control */}
            <AmbientMusicControl />

            {/* Focus Mode (desktop) */}
            {activeEntry && (
              <button
                type="button"
                onClick={() => setFocusMode((v) => !v)}
                className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: "var(--paper-bg)",
                  borderColor: "var(--rule-color)",
                  color: focusMode ? "var(--accent)" : "var(--ink-secondary)",
                }}
                title="Modo enfoque sin distracciones"
              >
                {focusMode ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
                <span>{focusMode ? "Salir enfoque" : "Enfoque"}</span>
              </button>
            )}
          </div>

          {/* Right Status, Quick Lock & Entry Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {activeEntry && (
              <span
                className="text-[11px] flex items-center gap-1 px-1"
                style={{ color: "var(--ink-muted)" }}
              >
                {saveStatus === "saving" && (
                  <span className="hidden sm:inline">Guardando...</span>
                )}
                {saveStatus === "saved" && (
                  <>
                    <Check
                      className="w-3.5 h-3.5"
                      style={{ color: "var(--accent)" }}
                    />
                    <span className="hidden sm:inline">Guardado</span>
                  </>
                )}
                {saveStatus === "error" && (
                  <span style={{ color: "#9A342A" }}>Error</span>
                )}
              </span>
            )}

            {/* Quick Lock Button — always 1 tap away */}
            <button
              type="button"
              onClick={() => void lockNotebook()}
              aria-label="Bloqueo rápido"
              title="Bloqueo rápido (Ctrl+Shift+L)"
              className="h-9 sm:h-auto px-2.5 sm:py-1.5 flex items-center gap-1.5 rounded-lg text-xs border cursor-pointer transition-colors hover:opacity-85"
              style={{
                backgroundColor: "var(--paper-bg)",
                borderColor: "var(--rule-color)",
                color: "var(--accent)",
              }}
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden md:inline font-medium">Bloquear</span>
            </button>

            {activeEntry && (
              <>
                <button
                  type="button"
                  onClick={() => void handleToggleHideActive()}
                  aria-label={
                    activeEntry.hidden
                      ? "Dejar de ocultar nota"
                      : "Ocultar nota"
                  }
                  title={
                    activeEntry.hidden
                      ? "Dejar de ocultar (volver al diario normal)"
                      : "Ocultar esta nota"
                  }
                  className="h-9 w-9 sm:h-auto sm:w-auto sm:p-2 flex items-center justify-center rounded-lg border cursor-pointer transition-colors"
                  style={{
                    backgroundColor: activeEntry.hidden
                      ? "var(--accent-soft)"
                      : "var(--paper-bg)",
                    borderColor: "var(--rule-color)",
                    color: activeEntry.hidden
                      ? "var(--accent)"
                      : "var(--ink-secondary)",
                  }}
                >
                  {activeEntry.hidden ? (
                    <Eye className="w-4 h-4" />
                  ) : (
                    <EyeOff className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    updateActiveEntry({ favorite: !activeEntry.favorite }, true)
                  }
                  aria-label={
                    activeEntry.favorite
                      ? "Quitar de favoritas"
                      : "Marcar como favorita"
                  }
                  title={
                    activeEntry.favorite
                      ? "Quitar marcador"
                      : "Marcar página como favorita"
                  }
                  className="h-9 w-9 sm:h-auto sm:w-auto sm:p-2 flex items-center justify-center rounded-lg border cursor-pointer transition-colors"
                  style={{
                    backgroundColor: activeEntry.favorite
                      ? "var(--accent-soft)"
                      : "var(--paper-bg)",
                    borderColor: "var(--rule-color)",
                    color: activeEntry.favorite
                      ? "var(--accent)"
                      : "var(--ink-secondary)",
                  }}
                >
                  <Bookmark
                    className={`w-4 h-4 ${activeEntry.favorite ? "fill-current" : ""}`}
                  />
                </button>

                {confirmDelete ? (
                  <div
                    className="flex items-center gap-1 px-2 py-1 rounded-lg border text-xs"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "rgba(180, 62, 50, 0.35)",
                    }}
                  >
                    <span
                      className="hidden sm:inline mr-1 text-[11px]"
                      style={{ color: "#9A342A" }}
                    >
                      ¿Borrar?
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteActive()}
                      className="px-2 py-1 rounded text-[11px] font-medium text-white cursor-pointer"
                      style={{ backgroundColor: "#9A342A" }}
                    >
                      Sí
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2 py-1 rounded text-[11px] cursor-pointer"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    aria-label="Eliminar página"
                    title="Eliminar esta página"
                    className="h-9 w-9 sm:h-auto sm:w-auto sm:p-2 flex items-center justify-center rounded-lg border cursor-pointer transition-colors hover:opacity-80"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-secondary)",
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </>
            )}
          </div>
        </header>

        {/* Paper Sheet Container */}
        <div className="flex-1 px-2.5 sm:px-8 pb-10 sm:pb-12 pt-1 sm:pt-2 flex justify-center">
          {!activeEntry ? (
            /* Empty Notebook Welcome Page */
            <div className="w-full max-w-2xl my-auto">
              <div className="paper-sheet rounded-xl p-8 sm:p-14 text-center">
                <div
                  className="mx-auto mb-4 w-12 h-12 rounded-full flex items-center justify-center border"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--rule-color)",
                    color: "var(--accent)",
                  }}
                >
                  <Sparkles className="w-5 h-5" />
                </div>
                <h2
                  className="font-serif-paper text-2xl sm:text-3xl font-medium"
                  style={{ color: "var(--ink-primary)" }}
                >
                  Hola, {currentUser.displayName}
                </h2>
                <p
                  className="mt-2.5 max-w-md mx-auto text-sm font-serif-paper italic leading-relaxed"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Esta hoja está en blanco esperándote. Escribe sobre tu día,
                  una idea que quieras conservar o simplemente cómo te sientes
                  hoy.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCreateEntry()}
                  disabled={creating}
                  className="mt-7 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer transition-opacity disabled:opacity-60"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Feather className="w-4 h-4" />
                  {creating ? "Preparando hoja..." : "Escribir la página de hoy"}
                </button>
              </div>
            </div>
          ) : (
            /* Active Paper Sheet */
            <article
              className={`paper-sheet w-full max-w-3xl rounded-xl sm:rounded-r-2xl sm:rounded-l-md overflow-hidden flex flex-col ${
                ruledPaper ? "paper-margin-line" : ""
              }`}
            >
              {/* Bookmark Ribbon Visual Accent */}
              {activeEntry.favorite && (
                <div
                  className="absolute top-0 right-5 sm:right-8 w-4 sm:w-5 h-8 sm:h-9 rounded-b-sm shadow-xs pointer-events-none"
                  style={{ backgroundColor: "var(--accent)" }}
                />
              )}

              {activeEntry.hidden && (
                <div
                  className="px-4 sm:px-8 py-2 border-b flex items-center justify-between gap-2 text-xs"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--rule-color)",
                    color: "var(--accent)",
                  }}
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    <EyeOff className="w-3.5 h-3.5" />
                    Nota oculta (no aparece en tu diario normal ni en búsquedas)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleToggleHideActive()}
                    className="underline underline-offset-2 font-medium cursor-pointer shrink-0"
                  >
                    Mostrar de nuevo
                  </button>
                </div>
              )}

              <div
                className={`flex-1 py-6 sm:py-11 ${
                  ruledPaper
                    ? "pl-8 pr-4 sm:pl-16 sm:pr-12"
                    : "px-4 sm:px-14"
                }`}
              >
                {/* Date & Folder Row */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4 sm:mb-5 pr-6">
                  <label className="inline-flex items-center gap-2 cursor-pointer group">
                    <CalendarIcon
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: "var(--accent)" }}
                    />
                    <span
                      className="font-serif-paper text-sm sm:text-base italic"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      {formatLongSpanishDate(activeEntry.entryDate)}
                    </span>
                    <input
                      type="date"
                      value={activeEntry.entryDate}
                      onChange={(e) => {
                        if (e.target.value) {
                          updateActiveEntry({ entryDate: e.target.value }, true);
                        }
                      }}
                      className="sr-only"
                      aria-label="Cambiar fecha de la entrada"
                    />
                    <span
                      className="text-[11px] sm:opacity-0 sm:group-hover:opacity-100 transition-opacity underline"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      cambiar
                    </span>
                  </label>

                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center gap-1.5">
                      <FolderOpen
                        className="w-3.5 h-3.5 shrink-0"
                        style={{
                          color:
                            activeEntry.folderId !== null
                              ? folderMap.get(activeEntry.folderId)?.color ??
                                "var(--accent)"
                              : "var(--ink-muted)",
                        }}
                      />
                      <select
                        value={activeEntry.folderId ?? ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "__new__") {
                            openCreateFolderModal();
                            return;
                          }
                          updateActiveEntry(
                            { folderId: val ? Number(val) : null },
                            true
                          );
                        }}
                        aria-label="Carpeta de esta nota"
                        className="text-base sm:text-xs bg-transparent border rounded-md px-2 py-1 outline-none cursor-pointer"
                        style={{
                          borderColor: "var(--rule-color)",
                          color: "var(--ink-secondary)",
                        }}
                      >
                        <option
                          value=""
                          style={{
                            backgroundColor: "var(--paper-bg)",
                            color: "var(--ink-primary)",
                          }}
                        >
                          Sin carpeta
                        </option>
                        {folders.map((f) => (
                          <option
                            key={f.id}
                            value={f.id}
                            style={{
                              backgroundColor: "var(--paper-bg)",
                              color: "var(--ink-primary)",
                            }}
                          >
                            {f.name}
                          </option>
                        ))}
                        <option
                          value="__new__"
                          style={{
                            backgroundColor: "var(--paper-bg)",
                            color: "var(--accent)",
                          }}
                        >
                          + Crear carpeta...
                        </option>
                      </select>
                    </div>

                    {/* Extra Options Dropdown at Top of Note */}
                    <div ref={extraMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setExtraMenuOpen((v) => !v)}
                        aria-expanded={extraMenuOpen}
                        aria-haspopup="menu"
                        aria-label="Opciones extra de la nota"
                        title="Opciones extra"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs border cursor-pointer transition-colors hover:opacity-85"
                        style={{
                          backgroundColor: extraMenuOpen
                            ? "var(--accent-soft)"
                            : "transparent",
                          borderColor: extraMenuOpen
                            ? "var(--accent)"
                            : "var(--rule-color)",
                          color: extraMenuOpen
                            ? "var(--accent)"
                            : "var(--ink-secondary)",
                        }}
                      >
                        <MoreHorizontal className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Opciones</span>
                      </button>

                      {extraMenuOpen && (
                        <div
                          role="menu"
                          aria-label="Opciones extra"
                          className="absolute right-0 mt-1.5 w-60 rounded-xl border p-1.5 shadow-xl z-30 space-y-1 text-xs"
                          style={{
                            backgroundColor: "var(--paper-bg)",
                            borderColor: "var(--rule-color)",
                            color: "var(--ink-primary)",
                          }}
                        >
                          <p
                            className="px-2.5 pt-1 pb-1 text-[10px] font-medium uppercase tracking-wider"
                            style={{ color: "var(--ink-muted)" }}
                          >
                            Opciones extra
                          </p>

                          <button
                            type="button"
                            role="menuitem"
                            disabled={
                              photoUploading ||
                              activeEntry.photos.length >= MAX_PHOTOS_PER_NOTE
                            }
                            onClick={() => {
                              setExtraMenuOpen(false);
                              photoGalleryRef.current?.openFilePicker();
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 cursor-pointer hover:bg-black/5 disabled:opacity-50"
                          >
                            <span className="flex items-center gap-2 font-medium">
                              <ImagePlus
                                className="w-3.5 h-3.5"
                                style={{ color: "var(--accent)" }}
                              />
                              {photoUploading
                                ? "Subiendo foto..."
                                : "Añadir foto"}
                            </span>
                            {activeEntry.photos.length > 0 && (
                              <span
                                className="text-[10px]"
                                style={{ color: "var(--ink-muted)" }}
                              >
                                {activeEntry.photos.length}/{MAX_PHOTOS_PER_NOTE}
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            disabled={
                              audioState.recording ||
                              audioState.uploading ||
                              activeEntry.audios.length >= MAX_AUDIOS_PER_NOTE
                            }
                            onClick={() => {
                              setExtraMenuOpen(false);
                              audioRecorderRef.current?.startRecording();
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 cursor-pointer hover:bg-black/5 disabled:opacity-50"
                          >
                            <span className="flex items-center gap-2 font-medium">
                              <Mic
                                className="w-3.5 h-3.5"
                                style={{ color: "var(--accent)" }}
                              />
                              {audioState.recording
                                ? "Grabando audio..."
                                : audioState.uploading
                                  ? "Guardando audio..."
                                  : "Grabar nota de voz"}
                            </span>
                            {activeEntry.audios.length > 0 && (
                              <span
                                className="text-[10px]"
                                style={{ color: "var(--ink-muted)" }}
                              >
                                {activeEntry.audios.length}/{MAX_AUDIOS_PER_NOTE}
                              </span>
                            )}
                          </button>

                          {audioDevices.filter((d) => d.label.trim()).length >
                            1 && (
                            <div className="px-2.5 py-1.5 space-y-1">
                              <label
                                htmlFor="extra-mic-select"
                                className="block text-[10px]"
                                style={{ color: "var(--ink-muted)" }}
                              >
                                Micrófono
                              </label>
                              <select
                                id="extra-mic-select"
                                value={selectedMicId}
                                onChange={(e) =>
                                  setSelectedMicId(e.target.value)
                                }
                                className="w-full px-2 py-1 text-xs rounded-md border bg-transparent outline-none truncate cursor-pointer"
                                style={{
                                  borderColor: "var(--rule-color)",
                                  color: "var(--ink-secondary)",
                                }}
                              >
                                <option
                                  value=""
                                  style={{
                                    backgroundColor: "var(--paper-bg)",
                                    color: "var(--ink-primary)",
                                  }}
                                >
                                  Predeterminado
                                </option>
                                {audioDevices
                                  .filter((d) => d.label.trim())
                                  .map((mic) => (
                                    <option
                                      key={mic.deviceId}
                                      value={mic.deviceId}
                                      style={{
                                        backgroundColor: "var(--paper-bg)",
                                        color: "var(--ink-primary)",
                                      }}
                                    >
                                      {mic.label}
                                    </option>
                                  ))}
                              </select>
                            </div>
                          )}

                          <div
                            className="my-1 border-t"
                            style={{ borderColor: "var(--rule-color)" }}
                          />

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExtraMenuOpen(false);
                              updateActiveEntry(
                                { favorite: !activeEntry.favorite },
                                true
                              );
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-black/5"
                          >
                            <Bookmark
                              className={`w-3.5 h-3.5 ${activeEntry.favorite ? "fill-current" : ""}`}
                              style={{ color: "var(--accent)" }}
                            />
                            {activeEntry.favorite
                              ? "Quitar de favoritas"
                              : "Marcar como favorita"}
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExtraMenuOpen(false);
                              void handleToggleHideActive();
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-black/5"
                          >
                            {activeEntry.hidden ? (
                              <Eye className="w-3.5 h-3.5" style={{ color: "var(--ink-secondary)" }} />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" style={{ color: "var(--ink-secondary)" }} />
                            )}
                            {activeEntry.hidden
                              ? "Mostrar en diario normal"
                              : "Ocultar esta nota"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Collapsible Photos & Voice Notes Strips at Top of Note */}
                <PhotoGallery
                  ref={photoGalleryRef}
                  entryId={activeEntry.id}
                  photos={activeEntry.photos}
                  onUploadingChange={setPhotoUploading}
                  onPhotoAdded={handlePhotoAdded}
                  onPhotoUpdated={handlePhotoUpdated}
                  onPhotoDeleted={handlePhotoDeleted}
                />

                <AudioRecorder
                  ref={audioRecorderRef}
                  entryId={activeEntry.id}
                  audios={activeEntry.audios}
                  selectedDeviceId={selectedMicId}
                  onDevicesLoaded={setAudioDevices}
                  onRecordingStateChange={setAudioState}
                  onAudioAdded={handleAudioAdded}
                  onAudioDeleted={handleAudioDeleted}
                />

                {/* Mood Selector (horizontal scroll on mobile) */}
                <div className="flex items-center gap-1.5 mb-5 sm:mb-6 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5">
                  {MOOD_OPTIONS.map((m) => {
                    const isPicked = activeEntry.mood === m.key;
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() =>
                          updateActiveEntry(
                            { mood: isPicked ? null : (m.key as MoodKey) },
                            true
                          )
                        }
                        className="shrink-0 px-2.5 py-1.5 sm:py-1 rounded-full text-xs sm:text-[11px] flex items-center gap-1.5 border transition-all cursor-pointer"
                        style={
                          isPicked
                            ? {
                                backgroundColor: "var(--accent-soft)",
                                borderColor: "var(--accent)",
                                color: "var(--ink-primary)",
                                fontWeight: 500,
                              }
                            : {
                                backgroundColor: "transparent",
                                borderColor: "var(--rule-color)",
                                color: "var(--ink-secondary)",
                              }
                        }
                      >
                        <span style={{ color: m.accent }}>{m.symbol}</span>
                        {m.label}
                      </button>
                    );
                  })}
                </div>

                {/* Title Input */}
                <input
                  type="text"
                  value={activeEntry.title}
                  onChange={(e) =>
                    updateActiveEntry({ title: e.target.value })
                  }
                  placeholder="Título de esta página..."
                  className={`w-full ${activeFont.fontClass} ${activeFont.titleSizeClass} font-medium bg-transparent border-0 outline-none mb-3.5 sm:mb-4 placeholder:italic`}
                  style={{ color: "var(--ink-primary)" }}
                />

                {/* Tags Bar */}
                <div
                  className="flex flex-wrap items-center gap-1.5 pb-3.5 sm:pb-4 mb-4 sm:mb-5 border-b"
                  style={{ borderColor: "var(--rule-color)" }}
                >
                  {activeEntry.tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs sm:text-[11px]"
                      style={{
                        backgroundColor:
                          selectedTag === tag
                            ? "var(--accent-soft)"
                            : "var(--paper-sidebar)",
                        color:
                          selectedTag === tag
                            ? "var(--accent)"
                            : "var(--ink-secondary)",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedTag(selectedTag === tag ? null : tag)
                        }
                        title={`Filtrar por #${tag}`}
                        className="cursor-pointer hover:underline"
                      >
                        #{tag}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(tag)}
                        aria-label={`Quitar etiqueta ${tag}`}
                        className="hover:opacity-70 cursor-pointer p-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <div className="inline-flex items-center gap-1">
                    <Hash
                      className="w-3 h-3"
                      style={{ color: "var(--ink-muted)" }}
                    />
                    <input
                      type="text"
                      value={tagInput}
                      onChange={(e) => {
                        tagInputRef.current = e.target.value;
                        setTagInput(e.target.value);
                      }}
                      onKeyDown={handleAddTag}
                      onBlur={commitTagInput}
                      placeholder="Añadir etiqueta"
                      className="bg-transparent text-base sm:text-xs outline-none w-32 sm:w-36"
                      style={{ color: "var(--ink-secondary)" }}
                    />
                    {tagInput.trim() && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={commitTagInput}
                        aria-label="Agregar etiqueta"
                        className="px-1.5 py-0.5 rounded text-[11px] font-medium cursor-pointer"
                        style={{
                          backgroundColor: "var(--accent-soft)",
                          color: "var(--accent)",
                        }}
                      >
                        + Añadir
                      </button>
                    )}
                  </div>
                </div>

                {/* Main Diary Body — CSS Grid auto-grow prevents scroll jump */}
                <div className="grid">
                  <div
                    aria-hidden="true"
                    className={`invisible pointer-events-none select-none col-start-1 row-start-1 w-full min-h-[22rem] p-0 m-0 whitespace-pre-wrap break-words leading-8 ${activeFont.fontClass} ${activeFont.bodySizeClass}`}
                  >
                    {activeEntry.content + "\n "}
                  </div>
                  <textarea
                    value={activeEntry.content}
                    onChange={(e) =>
                      updateActiveEntry({ content: e.target.value })
                    }
                    placeholder="Querido diario..."
                    className={`col-start-1 row-start-1 w-full h-full min-h-[22rem] p-0 m-0 overflow-hidden bg-transparent border-0 outline-none resize-none break-words leading-8 placeholder:italic ${activeFont.fontClass} ${activeFont.bodySizeClass} ${
                      ruledPaper ? "paper-ruled-textarea" : ""
                    }`}
                    style={{ color: "var(--ink-primary)" }}
                  />
                </div>
              </div>

              {/* Subtle Paper Footer */}
              <footer
                className={`py-3.5 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                  ruledPaper
                    ? "pl-8 pr-4 sm:pl-16 sm:pr-12"
                    : "px-4 sm:px-14"
                }`}
                style={{
                  borderColor: "var(--rule-color)",
                  color: "var(--ink-muted)",
                }}
              >
                <span>
                  {wordCount} {wordCount === 1 ? "palabra" : "palabras"} ·{" "}
                  {Math.max(1, Math.ceil(wordCount / 200))} min de lectura
                </span>
                <span className="hidden sm:inline">
                  Autoguardado · Ctrl+S guardar · Ctrl+Shift+L bloquear
                </span>
              </footer>
            </article>
          )}
        </div>
      </main>
      {/* Account & User Management Modal */}
      {accountModalOpen && (
        <AccountModal
          user={currentUser}
          onClose={() => setAccountModalOpen(false)}
          onDisplayNameUpdated={(nextName) =>
            setCurrentUser((prev) => ({ ...prev, displayName: nextName }))
          }
        />
      )}

      {/* Right-Click Context Menu (Desktop) */}
      {contextMenu && (
        <div
          role="menu"
          className="fixed z-50 w-52 rounded-xl border p-1.5 shadow-2xl text-xs space-y-0.5"
          style={{
            left: contextMenu.x,
            top: contextMenu.y,
            backgroundColor: "var(--paper-bg)",
            borderColor: "var(--rule-color)",
            color: "var(--ink-primary)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.type === "sidebar" && (
            <>
              <button
                type="button"
                onClick={openCreateFolderModal}
                className="w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-black/5"
              >
                <FolderPlus className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                Nueva carpeta
              </button>
              <button
                type="button"
                onClick={() => {
                  setContextMenu(null);
                  void handleCreateEntry();
                }}
                className="w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-black/5"
              >
                <Plus className="w-3.5 h-3.5" style={{ color: "var(--ink-secondary)" }} />
                Nueva página
              </button>
            </>
          )}

          {contextMenu.type === "folder" && contextMenu.folder && (
            <>
              <button
                type="button"
                onClick={() => openRenameFolderModal(contextMenu.folder!)}
                className="w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-black/5"
              >
                <Pencil className="w-3.5 h-3.5" style={{ color: "var(--ink-secondary)" }} />
                Renombrar carpeta
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteFolder(contextMenu.folder!.id)}
                className="w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-black/5"
                style={{ color: "#9A342A" }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Eliminar carpeta
              </button>
            </>
          )}

          {contextMenu.type === "entry" && contextMenu.entry && (
            <>
              <p
                className="px-2.5 pt-1 pb-1 text-[10px] font-medium uppercase tracking-wider"
                style={{ color: "var(--ink-muted)" }}
              >
                Mover a carpeta
              </p>
              {folders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() =>
                    void moveEntryToFolder(contextMenu.entry!.id, folder.id)
                  }
                  className="w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 cursor-pointer hover:bg-black/5"
                >
                  <span className="flex items-center gap-2 truncate">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: folder.color }}
                    />
                    <span className="truncate">{folder.name}</span>
                  </span>
                  {contextMenu.entry!.folderId === folder.id && (
                    <Check className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                  )}
                </button>
              ))}
              {contextMenu.entry.folderId !== null && (
                <button
                  type="button"
                  onClick={() =>
                    void moveEntryToFolder(contextMenu.entry!.id, null)
                  }
                  className="w-full text-left px-2.5 py-1.5 rounded-lg cursor-pointer hover:bg-black/5"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Quitar de carpeta
                </button>
              )}
              <div
                className="my-1 border-t"
                style={{ borderColor: "var(--rule-color)" }}
              />
              <button
                type="button"
                onClick={openCreateFolderModal}
                className="w-full text-left px-2.5 py-1.5 rounded-lg flex items-center gap-2 cursor-pointer hover:bg-black/5"
              >
                <FolderPlus className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                Nueva carpeta...
              </button>
            </>
          )}
        </div>
      )}

      {/* Create / Rename Folder Modal */}
      {folderModal && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setFolderModal(null)}
          role="dialog"
          aria-modal="true"
          aria-label={
            folderModal.mode === "create" ? "Nueva carpeta" : "Renombrar carpeta"
          }
        >
          <div
            className="paper-sheet w-full max-w-sm rounded-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <FolderPlus
                  className="w-4 h-4"
                  style={{ color: "var(--accent)" }}
                />
                <h2
                  className="font-serif-paper text-lg font-medium"
                  style={{ color: "var(--ink-primary)" }}
                >
                  {folderModal.mode === "create"
                    ? "Nueva carpeta"
                    : "Editar carpeta"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setFolderModal(null)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg cursor-pointer"
                style={{ color: "var(--ink-muted)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveFolder} className="space-y-4">
              <div>
                <label
                  htmlFor="folder-name"
                  className="block text-xs font-medium mb-1.5"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Nombre de la carpeta
                </label>
                <input
                  id="folder-name"
                  type="text"
                  autoFocus
                  required
                  maxLength={48}
                  value={folderNameDraft}
                  onChange={(e) => setFolderNameDraft(e.target.value)}
                  placeholder="ej. Viajes, Ideas, Trabajo..."
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-lg border outline-none"
                  style={{
                    backgroundColor: "var(--paper-bg)",
                    borderColor: "var(--rule-color)",
                    color: "var(--ink-primary)",
                  }}
                />
              </div>

              <div>
                <span
                  className="block text-xs font-medium mb-2"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Color identificador
                </span>
                <div className="flex items-center gap-2.5">
                  {FOLDER_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setFolderColorDraft(color)}
                      aria-label={`Color ${color}`}
                      className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-transform"
                      style={{
                        backgroundColor: color,
                        transform:
                          folderColorDraft === color ? "scale(1.15)" : "scale(1)",
                        boxShadow:
                          folderColorDraft === color
                            ? "0 0 0 2px var(--paper-bg), 0 0 0 4px var(--ink-primary)"
                            : "none",
                      }}
                    >
                      {folderColorDraft === color && (
                        <Check className="w-3.5 h-3.5 text-white" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={savingFolder}
                className="w-full py-2.5 px-4 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: "var(--accent)" }}
              >
                {savingFolder
                  ? "Guardando..."
                  : folderModal.mode === "create"
                    ? "Crear carpeta"
                    : "Guardar cambios"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Password Prompt Modal for Hidden Notes */}
      {hiddenPromptOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setHiddenPromptOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Desbloquear notas ocultas"
        >
          <div
            className="paper-sheet w-full max-w-sm rounded-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <EyeOff
                  className="w-4 h-4"
                  style={{ color: "var(--accent)" }}
                />
                <h2
                  className="font-serif-paper text-lg font-medium"
                  style={{ color: "var(--ink-primary)" }}
                >
                  Notas ocultas
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setHiddenPromptOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg cursor-pointer"
                style={{ color: "var(--ink-muted)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p
              className="text-xs mb-4 leading-relaxed"
              style={{ color: "var(--ink-secondary)" }}
            >
              Ingresa tu contraseña para ver tus páginas ocultas. Al volver a
              &ldquo;Todas&rdquo; o bloquear tu cuaderno se ocultarán de nuevo.
            </p>
            <form onSubmit={handleUnlockHiddenSubmit} className="space-y-3">
              <input
                type="password"
                autoFocus
                required
                value={hiddenPassword}
                onChange={(e) => setHiddenPassword(e.target.value)}
                placeholder="Tu contraseña"
                className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-lg border outline-none"
                style={{
                  backgroundColor: "var(--paper-bg)",
                  borderColor: "var(--rule-color)",
                  color: "var(--ink-primary)",
                }}
              />
              {hiddenPromptErr && (
                <p
                  role="alert"
                  className="text-xs px-3 py-2 rounded-lg border"
                  style={{
                    backgroundColor: "rgba(180, 62, 50, 0.08)",
                    borderColor: "rgba(180, 62, 50, 0.25)",
                    color: "#9A342A",
                  }}
                >
                  {hiddenPromptErr}
                </p>
              )}
              <button
                type="submit"
                disabled={checkingHiddenPass}
                className="w-full py-2.5 px-4 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: "var(--accent)" }}
              >
                {checkingHiddenPass ? "Verificando..." : "Abrir notas ocultas"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
