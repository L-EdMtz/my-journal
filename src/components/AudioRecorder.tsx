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
const TARGET_SAMPLE_RATE = 22050; // 22.05 kHz 16-bit mono WAV = ~44 KB/s
const MAX_RECORD_SECONDS = 85; // ~3.75 MB max (safely under 4 MB / Vercel 4.5 MB limit)

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Downsamples Float32 PCM cleanly using area averaging (anti-aliased),
 * applies gentle peak normalization without pumping noise, and encodes standard 16-bit PCM WAV.
 */
function encodeChunksToWav(
  chunks: Float32Array[],
  inputSampleRate: number,
  targetSampleRate: number
): Blob {
  let totalLength = 0;
  for (const chunk of chunks) totalLength += chunk.length;

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  // Area-averaged resampling to targetSampleRate
  let samples: Float32Array;
  if (inputSampleRate > targetSampleRate) {
    const ratio = inputSampleRate / targetSampleRate;
    const outLen = Math.max(1, Math.floor(merged.length / ratio));
    samples = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      const count = Math.max(1, end - start);
      for (let j = start; j < end; j++) {
        sum += merged[j];
      }
      samples[i] = sum / count;
    }
  } else {
    samples = merged;
  }

  // Gentle peak normalization (capped at 3x so quiet room tone isn't boosted into hiss)
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  const gain = peak > 0.01 ? Math.min(3.0, 0.88 / peak) : 1;

  // Build standard 44-byte RIFF/WAVE header + 16-bit signed little-endian PCM
  const numSamples = samples.length;
  const dataByteLength = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(pos + i, str.charCodeAt(i));
    }
  };

  const outRate =
    inputSampleRate > targetSampleRate ? targetSampleRate : inputSampleRate;

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // NumChannels = 1 (Mono)
  view.setUint32(24, outRate, true); // SampleRate
  view.setUint32(28, outRate * 2, true); // ByteRate = SampleRate * 1 * 2
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeStr(36, "data");
  view.setUint32(40, dataByteLength, true);

  let byteOffset = 44;
  for (let i = 0; i < numSamples; i++) {
    const scaled = Math.max(-1, Math.min(1, samples[i] * gain));
    view.setInt16(
      byteOffset,
      scaled < 0 ? scaled * 0x8000 : scaled * 0x7fff,
      true
    );
    byteOffset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export default function AudioRecorder({
  entryId,
  audios,
  onAudioAdded,
  onAudioDeleted,
}: AudioRecorderProps) {
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [level, setLevel] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Microphone selection (helps avoid Windows Bluetooth Hands-Free phone-call mic)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");

  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(48000);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);

  async function refreshDevices() {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const all = await navigator.mediaDevices.enumerateDevices();
      const mics = all.filter((d) => d.kind === "audioinput");
      setDevices(mics);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void refreshDevices();
  }, []);

  function teardownAudioGraph() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      processorRef.current?.disconnect();
      sourceRef.current?.disconnect();
      silentGainRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;
    sourceRef.current = null;
    silentGainRef.current = null;

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (ctxRef.current) {
      void ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    setLevel(0);
  }

  // Clean up on note switch or unmount
  useEffect(() => {
    return () => {
      pcmChunksRef.current = [];
      teardownAudioGraph();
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
      !navigator.mediaDevices?.getUserMedia
    ) {
      setError("Tu navegador no soporta grabación de audio.");
      return;
    }

    try {
      // Disable ALL WebRTC phone-call DSP (echoCancellation, noiseSuppression, autoGainControl)
      // so the browser captures raw, uninterrupted, full-bandwidth microphone audio.
      const baseAudioConstraints: MediaTrackConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
        ...(selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : {}),
      };

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: baseAudioConstraints,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      // Now that permission is granted, refresh mic labels so user can switch if needed
      void refreshDevices();

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      pcmChunksRef.current = [];
      sampleRateRef.current = ctx.sampleRate;

      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        const copy = new Float32Array(input.length);
        copy.set(input);
        pcmChunksRef.current.push(copy);

        // Compute live RMS level for visual VU meter
        let sumSq = 0;
        for (let i = 0; i < input.length; i += 4) {
          sumSq += input[i] * input[i];
        }
        const rms = Math.sqrt(sumSq / (input.length / 4));
        setLevel(Math.min(1, rms * 4.5));
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      ctxRef.current = ctx;
      streamRef.current = stream;
      sourceRef.current = source;
      processorRef.current = processor;
      silentGainRef.current = silentGain;

      startedAtRef.current = Date.now();
      setElapsedSec(0);
      setRecording(true);

      timerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setElapsedSec(secs);
        if (secs >= MAX_RECORD_SECONDS) {
          void stopAndSave();
        }
      }, 250);
    } catch {
      teardownAudioGraph();
      setRecording(false);
      setError(
        "No se pudo acceder al micrófono. Verifica los permisos del navegador."
      );
    }
  }

  async function stopAndSave() {
    if (!ctxRef.current) return;

    const durationSec = Math.max(
      1,
      Math.round((Date.now() - startedAtRef.current) / 1000)
    );
    const recordedChunks = [...pcmChunksRef.current];
    const inputRate = sampleRateRef.current;
    pcmChunksRef.current = [];

    teardownAudioGraph();
    setRecording(false);
    setElapsedSec(0);

    if (recordedChunks.length === 0) return;

    setUploading(true);
    try {
      const wavBlob = encodeChunksToWav(
        recordedChunks,
        inputRate,
        TARGET_SAMPLE_RATE
      );
      const file = new File([wavBlob], "nota-voz.wav", { type: "audio/wav" });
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
  }

  function cancelRecording() {
    pcmChunksRef.current = [];
    teardownAudioGraph();
    setRecording(false);
    setElapsedSec(0);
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

  const labeledDevices = devices.filter((d) => d.label.trim().length > 0);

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
          <div className="flex flex-wrap items-center gap-2">
            {/* Live mic level meter */}
            <div
              className="w-16 h-2 rounded-full overflow-hidden border"
              style={{
                backgroundColor: "var(--paper-sidebar)",
                borderColor: "var(--rule-color)",
              }}
              title="Nivel de entrada del micrófono"
            >
              <div
                className="h-full transition-all duration-75"
                style={{
                  width: `${Math.max(8, Math.round(level * 100))}%`,
                  backgroundColor: "var(--accent)",
                }}
              />
            </div>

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
              onClick={() => void stopAndSave()}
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
          <div className="flex flex-wrap items-center gap-2">
            {labeledDevices.length > 1 && (
              <select
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                aria-label="Seleccionar micrófono"
                title="Elige tu micrófono (evita micrófonos Bluetooth Hands-Free si suenan como llamada)"
                className="max-w-[175px] px-2 py-1.5 text-xs rounded-lg border bg-transparent outline-none truncate cursor-pointer"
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
                  Micrófono predeterminado
                </option>
                {labeledDevices.map((mic) => (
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
            )}

            {audios.length < MAX_AUDIOS && (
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
            )}
          </div>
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
