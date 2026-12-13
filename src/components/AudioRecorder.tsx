"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square, Trash2, X } from "lucide-react";
import type { DiaryAudio } from "@/lib/entries";

interface AudioRecorderProps {
  entryId: number;
  audios: DiaryAudio[];
  onAudioAdded: (audio: DiaryAudio) => void;
  onAudioDeleted: (audioId: number) => void;
}

const MAX_AUDIOS = 5;
const MAX_RECORD_SECONDS = 180; // 3 minutes max per clip

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function AudioRecorder({
  entryId,
  audios,
  onAudioAdded,
  onAudioDeleted,
}: AudioRecorderProps) {
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);
  const cancelledRef = useRef<boolean>(false);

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
  }

  // Stop active recording cleanly when switching notes or unmounting
  useEffect(() => {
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
    setError(null);
    if (audios.length >= MAX_AUDIOS) {
      setError(`Máximo ${MAX_AUDIOS} notas de voz por página.`);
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

    try {
      // Disable aggressive phone-call echo cancellation / noise gating that causes
      // choppy voice & narrowband "phone call" interference, with graceful fallback.
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: true,
            channelCount: 1,
            sampleRate: 48000,
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      streamRef.current = stream;
      chunksRef.current = [];
      cancelledRef.current = false;

      const mimeType = pickSupportedAudioMime();
      const options: MediaRecorderOptions = {
        audioBitsPerSecond: 96000,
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
        const actualMime =
          recorder.mimeType || mimeType || "audio/webm";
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
            onAudioAdded(data.audio as DiaryAudio);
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
      // Record as one continuous container (no small timeslice) to avoid choppy gaps/glitches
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

  function stopAndSave() {
    if (recorderRef.current && recorderRef.current.state === "recording") {
      cancelledRef.current = false;
      recorderRef.current.stop();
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
        onAudioDeleted(audioId);
      }
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section
      className="mt-7 pt-5 border-t"
      style={{ borderColor: "var(--rule-color)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Mic className="w-4 h-4" style={{ color: "var(--accent)" }} />
          <h3
            className="font-serif-paper text-sm font-medium"
            style={{ color: "var(--ink-secondary)" }}
          >
            Notas de voz{" "}
            {audios.length > 0 && (
              <span style={{ color: "var(--ink-muted)" }}>
                ({audios.length}/{MAX_AUDIOS})
              </span>
            )}
          </h3>
        </div>

        {recording ? (
          <div className="flex items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-full border"
              style={{
                backgroundColor: "rgba(180, 62, 50, 0.09)",
                borderColor: "rgba(180, 62, 50, 0.3)",
                color: "#9A342A",
              }}
            >
              <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
              {formatDuration(elapsedSec)} / {formatDuration(MAX_RECORD_SECONDS)}
            </span>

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
                borderColor: "var(--rule-color)",
                color: "var(--ink-secondary)",
              }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          audios.length < MAX_AUDIOS && (
            <button
              type="button"
              disabled={uploading}
              onClick={() => void startRecording()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-60"
              style={{
                backgroundColor: "var(--paper-sidebar)",
                borderColor: "var(--rule-color)",
                color: "var(--ink-primary)",
              }}
            >
              {uploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Mic
                  className="w-3.5 h-3.5"
                  style={{ color: "var(--accent)" }}
                />
              )}
              <span>{uploading ? "Guardando audio..." : "Grabar audio"}</span>
            </button>
          )
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="text-xs mb-3 px-3 py-2 rounded-lg border"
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
          {audios.map((audio, idx) => (
            <div
              key={audio.id}
              className="flex items-center gap-2.5 p-2.5 rounded-xl border"
              style={{
                backgroundColor: "var(--paper-sidebar)",
                borderColor: "var(--rule-color)",
              }}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1 px-1">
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
                <audio
                  controls
                  preload="metadata"
                  src={audio.url}
                  className="w-full h-9"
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
                  backgroundColor: "var(--paper-bg)",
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
    </section>
  );
}
