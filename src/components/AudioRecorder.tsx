"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Mic,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type { DiaryAudio } from "@/lib/entries";

export interface AudioRecorderHandle {
  startRecording: () => void;
}

interface AudioRecorderProps {
  entryId: number;
  audios: DiaryAudio[];
  selectedDeviceId: string;
  onDevicesLoaded?: (devices: MediaDeviceInfo[]) => void;
  onRecordingStateChange?: (state: {
    recording: boolean;
    uploading: boolean;
  }) => void;
  onAudioAdded: (audio: DiaryAudio) => void;
  onAudioDeleted: (audioId: number) => void;
}

export const MAX_AUDIOS_PER_NOTE = 5;
const MAX_RECORD_SECONDS = 150; // 2.5 minutes at 128 kbps = ~2.4 MB (well under 4 MB limit)

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/mp4;codecs=mp4a.40.2",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/webm",
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore
    }
  }
  return "";
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Fetches the private audio clip once into a local Blob URL so HTML5 playback
 * streams straight from browser RAM without serverless HTTP Range delays.
 */
function VoiceClipPlayer({ url }: { url: string }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (url.startsWith("blob:")) {
      setBlobUrl(url);
      return;
    }

    let active = true;
    let createdObjectUrl: string | null = null;

    fetch(url)
      .then(async (res) => {
        if (!res.ok) throw new Error("fetch failed");
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        createdObjectUrl = URL.createObjectURL(blob);
        setBlobUrl(createdObjectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [url]);

  return (
    <audio
      controls
      preload="auto"
      src={blobUrl ?? (failed ? url : undefined)}
      className="w-full h-9"
    />
  );
}

const AudioRecorder = forwardRef<AudioRecorderHandle, AudioRecorderProps>(
  function AudioRecorder(
    {
      entryId,
      audios,
      selectedDeviceId,
      onDevicesLoaded,
      onRecordingStateChange,
      onAudioAdded,
      onAudioDeleted,
    },
    ref
  ) {
    const [recording, setRecording] = useState(false);
    const [elapsedSec, setElapsedSec] = useState(0);
    const [activeMicLabel, setActiveMicLabel] = useState<string>("");
    const [uploading, setUploading] = useState(false);
    const [deletingId, setDeletingId] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [expanded, setExpanded] = useState(false);

    const [localBlobUrls, setLocalBlobUrls] = useState<Record<number, string>>(
      {}
    );
    const localBlobUrlsRef = useRef<Record<number, string>>({});

    const recorderRef = useRef<MediaRecorder | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const chunksRef = useRef<Blob[]>([]);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const startedAtRef = useRef<number>(0);
    const cancelledRef = useRef<boolean>(false);

    async function refreshDevices() {
      try {
        if (!navigator.mediaDevices?.enumerateDevices) return;
        const all = await navigator.mediaDevices.enumerateDevices();
        const mics = all.filter((d) => d.kind === "audioinput");
        onDevicesLoaded?.(mics);
      } catch {
        // ignore
      }
    }

    useEffect(() => {
      void refreshDevices();
      return () => {
        for (const u of Object.values(localBlobUrlsRef.current)) {
          URL.revokeObjectURL(u);
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      onRecordingStateChange?.({ recording, uploading });
    }, [recording, uploading, onRecordingStateChange]);

    function cleanupStream() {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
      recorderRef.current = null;
      setActiveMicLabel("");
    }

    useEffect(() => {
      setError(null);
      setExpanded(false);
      return () => {
        cancelledRef.current = true;
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          try {
            recorderRef.current.stop();
          } catch {
            // ignore
          }
        }
        cleanupStream();
      };
    }, [entryId]);

    async function startRecording() {
      if (recording || uploading) return;
      setError(null);
      if (audios.length >= MAX_AUDIOS_PER_NOTE) {
        setError(`Máximo ${MAX_AUDIOS_PER_NOTE} notas de voz por página.`);
        return;
      }

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      ) {
        setError("Tu navegador no soporta grabación de audio.");
        return;
      }

      // Pause & suspend any background AudioContext BEFORE opening the mic
      window.dispatchEvent(new Event("diario:recording-start"));

      try {
        const audioConstraints: MediaTrackConstraints &
          Record<string, unknown> = {
          echoCancellation: { ideal: false },
          noiseSuppression: { ideal: false },
          autoGainControl: { ideal: false },
          voiceIsolation: { ideal: false },
          ...(selectedDeviceId
            ? { deviceId: { exact: selectedDeviceId } }
            : {}),
        };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: { ideal: false },
              noiseSuppression: { ideal: false },
              autoGainControl: { ideal: false },
            },
          });
        }

        streamRef.current = stream;
        chunksRef.current = [];
        cancelledRef.current = false;

        const track = stream.getAudioTracks()[0];
        if (track) {
          setActiveMicLabel(track.label || "");
        }
        void refreshDevices();

        const mimeType = pickSupportedAudioMime();
        const options: MediaRecorderOptions = {
          audioBitsPerSecond: 128000,
          ...(mimeType ? { mimeType } : {}),
        };

        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(stream, options);
        } catch {
          recorder = mimeType
            ? new MediaRecorder(stream, { mimeType })
            : new MediaRecorder(stream);
        }
        recorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = async () => {
          const wasCancelled = cancelledRef.current;
          const durationSec = Math.max(
            1,
            Math.round((Date.now() - startedAtRef.current) / 1000)
          );
          const actualMime = recorder.mimeType || mimeType || "audio/webm";
          const recordedChunks = [...chunksRef.current];
          chunksRef.current = [];

          cleanupStream();
          setRecording(false);
          setElapsedSec(0);

          if (wasCancelled || recordedChunks.length === 0) return;

          const blob = new Blob(recordedChunks, { type: actualMime });
          if (blob.size === 0) return;

          setUploading(true);
          try {
            const ext = actualMime.includes("mp4")
              ? "m4a"
              : actualMime.includes("ogg")
                ? "ogg"
                : "webm";
            const file = new File([blob], `nota-voz.${ext}`, {
              type: actualMime,
            });
            const formData = new FormData();
            formData.append("file", file);
            formData.append("durationSec", String(durationSec));

            const res = await fetch(`/api/entries/${entryId}/audios`, {
              method: "POST",
              body: formData,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              setError(data.error || "No se pudo guardar el audio.");
              return;
            }
            if (data.audio) {
              const created = data.audio as DiaryAudio;
              const ramUrl = URL.createObjectURL(blob);
              localBlobUrlsRef.current[created.id] = ramUrl;
              setLocalBlobUrls((prev) => ({ ...prev, [created.id]: ramUrl }));
              setExpanded(true);
              onAudioAdded(created);
            }
          } catch {
            setError("Error de conexión al guardar la nota de voz.");
          } finally {
            setUploading(false);
          }
        };

        startedAtRef.current = Date.now();
        setElapsedSec(0);
        setRecording(true);
        recorder.start();

        timerRef.current = setInterval(() => {
          const secs = Math.floor((Date.now() - startedAtRef.current) / 1000);
          setElapsedSec(secs);
          if (secs >= MAX_RECORD_SECONDS && recorder.state === "recording") {
            recorder.stop();
          }
        }, 300);
      } catch {
        cleanupStream();
        setRecording(false);
        setError(
          "No se pudo acceder al micrófono. Verifica los permisos del navegador."
        );
      }
    }

    useImperativeHandle(ref, () => ({
      startRecording: () => {
        void startRecording();
      },
    }));

    function stopAndSave() {
      const rec = recorderRef.current;
      if (rec && rec.state === "recording") {
        cancelledRef.current = false;
        setTimeout(() => {
          if (rec.state === "recording") {
            rec.stop();
          }
        }, 120);
      }
    }

    function cancelRecording() {
      cancelledRef.current = true;
      if (recorderRef.current && recorderRef.current.state === "recording") {
        recorderRef.current.stop();
      } else {
        cleanupStream();
        setRecording(false);
        setElapsedSec(0);
      }
    }

    async function handleDelete(audioId: number) {
      if (deletingId === audioId) return;
      setDeletingId(audioId);
      try {
        const res = await fetch(`/api/audios/${audioId}`, { method: "DELETE" });
        if (res.ok) {
          const ramUrl = localBlobUrlsRef.current[audioId];
          if (ramUrl) {
            URL.revokeObjectURL(ramUrl);
            delete localBlobUrlsRef.current[audioId];
          }
          onAudioDeleted(audioId);
        }
      } finally {
        setDeletingId(null);
      }
    }

    // Keep the paper sheet 100% clean when there are no audios and no active recording
    if (!recording && !uploading && !error && audios.length === 0) {
      return null;
    }

    const isBluetoothHandsFree = /hands-free|ag audio|headset|bluetooth/i.test(
      activeMicLabel
    );

    return (
      <section
        className="mb-5 p-3 rounded-xl border space-y-2.5"
        style={{
          backgroundColor: "var(--paper-sidebar)",
          borderColor: "var(--rule-color)",
        }}
      >
        {(recording || uploading) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {recording ? (
              <>
                <span
                  className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-full border"
                  style={{
                    backgroundColor: "rgba(180, 62, 50, 0.09)",
                    borderColor: "rgba(180, 62, 50, 0.3)",
                    color: "#9A342A",
                  }}
                >
                  <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                  Grabando · {formatDuration(elapsedSec)} /{" "}
                  {formatDuration(MAX_RECORD_SECONDS)}
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={stopAndSave}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer"
                    style={{ backgroundColor: "var(--accent)" }}
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Guardar
                  </button>
                  <button
                    type="button"
                    onClick={cancelRecording}
                    aria-label="Cancelar grabación"
                    title="Cancelar grabación"
                    className="p-1.5 rounded-lg border cursor-pointer"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-secondary)",
                    }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            ) : (
              <span
                className="inline-flex items-center gap-2 text-xs"
                style={{ color: "var(--ink-secondary)" }}
              >
                <Loader2
                  className="w-3.5 h-3.5 animate-spin"
                  style={{ color: "var(--accent)" }}
                />
                Guardando nota de voz...
              </span>
            )}
          </div>
        )}

        {recording && activeMicLabel && (
          <p
            className="text-[11px] px-2.5 py-1.5 rounded-lg border"
            style={{
              backgroundColor: isBluetoothHandsFree
                ? "rgba(180, 120, 40, 0.1)"
                : "var(--paper-bg)",
              borderColor: "var(--rule-color)",
              color: "var(--ink-secondary)",
            }}
          >
            Micrófono activo: <strong>{activeMicLabel}</strong>
            {isBluetoothHandsFree &&
              " — Los micrófonos Bluetooth usan perfil de llamada; cambia al micrófono interno en Opciones extra."}
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="text-xs px-3 py-2 rounded-lg border"
            style={{
              backgroundColor: "rgba(180, 62, 50, 0.08)",
              borderColor: "rgba(180, 62, 50, 0.25)",
              color: "#9A342A",
            }}
          >
            {error}
          </p>
        )}

        {audios.length > 0 && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="w-full flex items-center justify-between gap-2 px-1 py-0.5 text-left cursor-pointer hover:opacity-80"
            >
              <span
                className="inline-flex items-center gap-1.5 text-xs font-medium"
                style={{ color: "var(--ink-secondary)" }}
              >
                <Mic
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: "var(--accent)" }}
                />
                <span>
                  {audios.length === 1
                    ? "1 nota de voz"
                    : `${audios.length} notas de voz`}
                </span>
              </span>
              <span
                className="inline-flex items-center gap-1 text-[11px]"
                style={{ color: "var(--ink-muted)" }}
              >
                <span>{expanded ? "Recoger" : "Desplegar"}</span>
                {expanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </span>
            </button>

            {expanded && (
              <div className="space-y-2 pt-1">
                {audios.map((audio, idx) => (
                  <div
                    key={audio.id}
                    className="flex items-center gap-2 p-2 rounded-lg border"
                    style={{
                      backgroundColor: "var(--paper-bg)",
                      borderColor: "var(--rule-color)",
                    }}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-1 px-1">
                        <span
                          className="text-[11px] font-medium"
                          style={{ color: "var(--ink-secondary)" }}
                        >
                          Audio #{idx + 1}
                          {audio.durationSec > 0 && (
                            <span style={{ color: "var(--ink-muted)" }}>
                              {" "}
                              · {formatDuration(audio.durationSec)}
                            </span>
                          )}
                        </span>
                      </div>
                      <VoiceClipPlayer
                        url={localBlobUrls[audio.id] ?? audio.url}
                      />
                    </div>

                    <button
                      type="button"
                      disabled={deletingId === audio.id}
                      onClick={() => void handleDelete(audio.id)}
                      aria-label="Eliminar audio"
                      title="Eliminar nota de voz"
                      className="p-2 rounded-lg border shrink-0 cursor-pointer hover:opacity-75 disabled:opacity-50"
                      style={{
                        backgroundColor: "var(--paper-sidebar)",
                        borderColor: "var(--rule-color)",
                        color: "var(--ink-secondary)",
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    );
  }
);

export default AudioRecorder;
