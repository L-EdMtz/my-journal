"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  Music,
  Pause,
  Play,
  Shuffle,
  SkipForward,
  Volume2,
} from "lucide-react";

type MelodyPreset =
  | "lofi_cafe"
  | "lofi_noche"
  | "lofi_guitarra_arpegio"
  | "lofi_guitarra_jazz"
  | "lluvia"
  | "brisa";

const MELODY_PRESETS: {
  key: MelodyPreset;
  label: string;
  desc: string;
}[] = [
  {
    key: "lofi_cafe",
    label: "Lo-Fi · Café y Vinilo",
    desc: "Rhodes jazz, vinilo suave y ritmo lento",
  },
  {
    key: "lofi_noche",
    label: "Lo-Fi · Noche Chill",
    desc: "Acordes nocturnos, eco cálido y beat muy suave",
  },
  {
    key: "lofi_guitarra_arpegio",
    label: "Guitarra · Arpegio Nocturno",
    desc: "Cuerdas punteadas estilo fingerstyle muy tranquilo",
  },
  {
    key: "lofi_guitarra_jazz",
    label: "Guitarra · Jazz Lo-Fi",
    desc: "Acordes jazz de guitarra con arpegios y groove",
  },
  {
    key: "lluvia",
    label: "Lluvia en papel",
    desc: "Sonido suave de lluvia filtrada",
  },
  {
    key: "brisa",
    label: "Brisa nocturna",
    desc: "Acordes suaves de concentración",
  },
];

const ALL_PRESET_KEYS: MelodyPreset[] = MELODY_PRESETS.map((p) => p.key);
const VALID_PRESETS = new Set<string>(ALL_PRESET_KEYS);
const SHUFFLE_ROTATE_MS = 90_000; // 1.5 min per track in shuffle mode

const DRONE_CHORDS = [
  [146.83, 220.0, 293.66, 369.99], // Dmaj7
  [123.47, 185.0, 246.94, 329.63], // Bm7
  [196.0, 246.94, 293.66, 369.99], // Gmaj7
  [164.81, 220.0, 277.18, 329.63], // A6/E
];

function pickNextRandomPreset(current: MelodyPreset): MelodyPreset {
  const candidates = ALL_PRESET_KEYS.filter((k) => k !== current);
  return candidates[Math.floor(Math.random() * candidates.length)] ?? current;
}

// Shared Web Audio helpers for authentic warm Lo-Fi synthesis
function createNoiseBuffer(ctx: AudioContext, seconds = 2, withCrackle = false) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;

  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    let sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
    b6 = white * 0.115926;

    if (withCrackle && Math.random() < 0.00028) {
      sample += (Math.random() * 2 - 1) * 0.24;
    }
    data[i] = sample;
  }
  return buffer;
}

/**
 * Karplus-Strong physical plucked guitar string synthesizer.
 */
function createGuitarStringBuffer(
  ctx: AudioContext,
  freq: number,
  style: "nylon" | "jazz",
  durationSec = 2.6
): AudioBuffer {
  const sr = ctx.sampleRate;
  const totalSamples = Math.floor(sr * durationSec);
  const buffer = ctx.createBuffer(1, totalSamples, sr);
  const out = buffer.getChannelData(0);

  const periodFloat = sr / freq;
  const period = Math.max(2, Math.floor(periodFloat));
  const frac = periodFloat - period;

  const raw = new Float32Array(period);
  let lp = 0;
  const smooth = style === "nylon" ? 0.35 : 0.42;
  for (let i = 0; i < period; i++) {
    const noise = Math.random() * 2 - 1;
    lp = lp + smooth * (noise - lp);
    raw[i] = lp;
  }

  const pickDelay = Math.max(
    1,
    Math.floor(period * (style === "nylon" ? 0.28 : 0.36))
  );
  for (let i = 0; i < period; i++) {
    const delayed = i >= pickDelay ? raw[i - pickDelay] : 0;
    out[i] = (raw[i] - 0.65 * delayed) * 0.85;
  }

  const damping = style === "nylon" ? 0.9942 : 0.9928;
  const blend = style === "nylon" ? 0.38 : 0.32;

  for (let i = period; i < totalSamples; i++) {
    const idxA = i - period;
    const idxB = idxA - 1 >= 0 ? idxA - 1 : 0;
    const idxC = idxB - 1 >= 0 ? idxB - 1 : 0;

    const delayed = out[idxA] * (1 - frac) + out[idxB] * frac;
    const prevDelayed = out[idxB] * (1 - frac) + out[idxC] * frac;
    out[i] = damping * (delayed * blend + prevDelayed * (1 - blend));
  }

  const fadeLen = Math.min(Math.floor(sr * 0.08), totalSamples);
  for (let i = 0; i < fadeLen; i++) {
    out[totalSamples - 1 - i] *= i / fadeLen;
  }

  return buffer;
}

function triggerGuitarPluck(
  ctx: AudioContext,
  cache: Map<string, AudioBuffer>,
  dest: AudioNode,
  freq: number,
  style: "nylon" | "jazz",
  time: number,
  gainAmount = 0.24,
  durationSec = 2.4
) {
  const key = `${style}:${freq.toFixed(2)}`;
  let buf = cache.get(key);
  if (!buf) {
    buf = createGuitarStringBuffer(ctx, freq, style, 2.7);
    cache.set(key, buf);
  }

  const src = ctx.createBufferSource();
  src.buffer = buf;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(gainAmount, time + 0.006);
  env.gain.setValueAtTime(gainAmount, time + Math.max(0.05, durationSec - 0.2));
  env.gain.exponentialRampToValueAtTime(0.0008, time + durationSec);

  src.connect(env);
  env.connect(dest);
  src.start(time);
  src.stop(time + durationSec + 0.05);
}

function triggerGuitarStrum(
  ctx: AudioContext,
  cache: Map<string, AudioBuffer>,
  dest: AudioNode,
  freqs: number[],
  style: "nylon" | "jazz",
  time: number,
  direction: "down" | "up",
  gainAmount = 0.2,
  durationSec = 2.2,
  strumSpreadSec = 0.024
) {
  const ordered = direction === "down" ? freqs : [...freqs].reverse();
  ordered.forEach((freq, idx) => {
    const start = time + idx * strumSpreadSec;
    const humanGain =
      gainAmount * (direction === "up" ? 0.8 : 1) * (0.9 + (idx % 3) * 0.06);
    triggerGuitarPluck(
      ctx,
      cache,
      dest,
      freq,
      style,
      start,
      humanGain,
      durationSec
    );
  });
}

function triggerSoftKick(
  ctx: AudioContext,
  dest: AudioNode,
  time: number,
  gainAmount = 0.42
) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(115, time);
  osc.frequency.exponentialRampToValueAtTime(44, time + 0.11);

  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(gainAmount, time + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0008, time + 0.28);

  osc.connect(env);
  env.connect(dest);
  osc.start(time);
  osc.stop(time + 0.3);
}

function triggerSoftSnare(
  ctx: AudioContext,
  noiseBuffer: AudioBuffer,
  dest: AudioNode,
  time: number,
  gainAmount = 0.16,
  rimOnly = false
) {
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = rimOnly ? 1400 : 1800;
  bp.Q.value = rimOnly ? 2.4 : 1.1;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(gainAmount, time + 0.005);
  env.gain.exponentialRampToValueAtTime(
    0.0008,
    time + (rimOnly ? 0.075 : 0.16)
  );

  noise.connect(bp);
  bp.connect(env);
  env.connect(dest);
  noise.start(time, Math.random() * 0.5);
  noise.stop(time + 0.19);

  const body = ctx.createOscillator();
  const bodyEnv = ctx.createGain();
  body.type = "triangle";
  body.frequency.setValueAtTime(rimOnly ? 320 : 185, time);
  body.frequency.exponentialRampToValueAtTime(rimOnly ? 190 : 115, time + 0.05);
  bodyEnv.gain.setValueAtTime(gainAmount * 0.55, time);
  bodyEnv.gain.exponentialRampToValueAtTime(0.0008, time + 0.07);

  body.connect(bodyEnv);
  bodyEnv.connect(dest);
  body.start(time);
  body.stop(time + 0.09);
}

function triggerSoftHat(
  ctx: AudioContext,
  noiseBuffer: AudioBuffer,
  dest: AudioNode,
  time: number,
  gainAmount = 0.05
) {
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 5200;

  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 9000;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(gainAmount, time + 0.003);
  env.gain.exponentialRampToValueAtTime(0.0005, time + 0.045);

  noise.connect(hp);
  hp.connect(lp);
  lp.connect(env);
  env.connect(dest);
  noise.start(time, Math.random() * 0.7);
  noise.stop(time + 0.06);
}

function triggerRhodesChord(
  ctx: AudioContext,
  dest: AudioNode,
  freqs: number[],
  time: number,
  duration: number,
  gainPerVoice = 0.11,
  strumSec = 0.025
) {
  freqs.forEach((freq, idx) => {
    const start = time + idx * strumSec;
    const osc = ctx.createOscillator();
    const tine = ctx.createOscillator();
    const tineGain = ctx.createGain();
    const env = ctx.createGain();

    const detuneCents = (idx % 2 === 0 ? 1 : -1) * 3.5;
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, start);
    osc.detune.setValueAtTime(detuneCents, start);

    tine.type = "triangle";
    tine.frequency.setValueAtTime(freq * 2, start);
    tineGain.gain.setValueAtTime(0.16, start);
    tineGain.gain.exponentialRampToValueAtTime(0.015, start + 0.45);

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gainPerVoice, start + 0.035);
    env.gain.exponentialRampToValueAtTime(
      gainPerVoice * 0.48,
      start + duration * 0.55
    );
    env.gain.exponentialRampToValueAtTime(0.0008, start + duration);

    osc.connect(env);
    tine.connect(tineGain);
    tineGain.connect(env);
    env.connect(dest);

    osc.start(start);
    tine.start(start);
    osc.stop(start + duration + 0.08);
    tine.stop(start + duration + 0.08);
  });
}

function triggerWarmBass(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  time: number,
  duration: number,
  gainAmount = 0.22
) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, time);

  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(gainAmount, time + 0.03);
  env.gain.exponentialRampToValueAtTime(0.0008, time + duration);

  osc.connect(env);
  env.connect(dest);
  osc.start(time);
  osc.stop(time + duration + 0.05);
}

function triggerPluckNote(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  time: number,
  gainAmount = 0.09
) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(freq, time);

  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(gainAmount, time + 0.015);
  env.gain.exponentialRampToValueAtTime(0.0008, time + 1.15);

  osc.connect(env);
  env.connect(dest);
  osc.start(time);
  osc.stop(time + 1.25);
}

export default function AmbientMusicControl() {
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [preset, setPreset] = useState<MelodyPreset>("lofi_cafe");
  const [shuffleMode, setShuffleMode] = useState(false);
  const [volume, setVolume] = useState(0.4);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const stopNodesRef = useRef<(() => void) | null>(null);
  const guitarCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const volumeRef = useRef(volume);
  const presetRef = useRef(preset);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    presetRef.current = preset;
  }, [preset]);

  // Load saved music preferences
  useEffect(() => {
    try {
      const savedPreset = localStorage.getItem("diario_music_preset");
      if (savedPreset && VALID_PRESETS.has(savedPreset)) {
        setPreset(savedPreset as MelodyPreset);
      }
      const savedVol = Number(localStorage.getItem("diario_music_vol"));
      if (!Number.isNaN(savedVol) && savedVol >= 0.05 && savedVol <= 1) {
        setVolume(savedVol);
      }
      if (localStorage.getItem("diario_music_shuffle") === "true") {
        setShuffleMode(true);
      }
    } catch {
      // ignore
    }
  }, []);

  // Close popover on outside click / Escape
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function stopSoundEngine() {
    if (stopNodesRef.current) {
      stopNodesRef.current();
      stopNodesRef.current = null;
    }
    const ctx = ctxRef.current;
    if (ctx && masterGainRef.current) {
      const now = ctx.currentTime;
      try {
        masterGainRef.current.gain.cancelScheduledValues(now);
        masterGainRef.current.gain.setTargetAtTime(0.0001, now, 0.08);
      } catch {
        // ignore
      }
      // Suspend AudioContext completely so OS never stays in duplex VoIP/call mode during mic recording
      setTimeout(() => {
        if (!stopNodesRef.current && ctx.state === "running") {
          void ctx.suspend().catch(() => {});
        }
      }, 220);
    }
  }

  function startSoundEngine(selectedPreset: MelodyPreset, vol: number) {
    stopSoundEngine();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    if (!ctxRef.current) {
      ctxRef.current = new AudioCtx();
    }
    const ctx = ctxRef.current;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    if (!masterGainRef.current) {
      const mg = ctx.createGain();
      mg.gain.value = 0.0001;
      mg.connect(ctx.destination);
      masterGainRef.current = mg;
    }

    const master = masterGainRef.current;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
    master.gain.linearRampToValueAtTime(vol * 0.55, now + 0.45);

    const gCache = guitarCacheRef.current;

    /* ---------- LO-FI: Café y Vinilo (74 BPM, Rhodes jazz) ---------- */
    if (selectedPreset === "lofi_cafe") {
      const lofiBus = ctx.createBiquadFilter();
      lofiBus.type = "lowpass";
      lofiBus.frequency.value = 1450;
      lofiBus.Q.value = 0.6;

      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.405;
      const fb = ctx.createGain();
      fb.gain.value = 0.25;
      const wet = ctx.createGain();
      wet.gain.value = 0.22;

      lofiBus.connect(master);
      const keysBus = ctx.createGain();
      keysBus.connect(lofiBus);
      keysBus.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(lofiBus);

      const vinylBuf = createNoiseBuffer(ctx, 3, true);
      const vinyl = ctx.createBufferSource();
      vinyl.buffer = vinylBuf;
      vinyl.loop = true;
      const vinylHp = ctx.createBiquadFilter();
      vinylHp.type = "highpass";
      vinylHp.frequency.value = 500;
      const vinylGain = ctx.createGain();
      vinylGain.gain.value = 0.16;
      vinyl.connect(vinylHp);
      vinylHp.connect(vinylGain);
      vinylGain.connect(master);
      vinyl.start();

      const drumNoise = createNoiseBuffer(ctx, 1.5, false);

      const chords = [
        { root: 87.31, notes: [174.61, 220.0, 261.63, 329.63, 392.0] }, // Fmaj9
        { root: 82.41, notes: [164.81, 196.0, 246.94, 293.66, 392.0] }, // Em7
        { root: 73.42, notes: [146.83, 174.61, 220.0, 261.63, 329.63] }, // Dm9
        { root: 65.41, notes: [130.81, 164.81, 196.0, 246.94, 293.66] }, // Cmaj9
      ];
      const topMelody = [
        523.25, null, 440.0, null, 392.0, null, null, 329.63,
        392.0, null, null, 329.63, 293.66, null, null, null,
        329.63, null, 392.0, null, 440.0, null, 392.0, null,
        329.63, null, null, 293.66, 261.63, null, null, null,
      ];

      const bpm = 74;
      const eighthSec = 60 / bpm / 2;
      let step = 0;

      const tick = () => {
        const t = ctx.currentTime + 0.04;
        const barStep = step % 8;
        const swingOffset = barStep % 2 === 1 ? eighthSec * 0.16 : 0;
        const time = t + swingOffset;
        const chord = chords[Math.floor(step / 8) % chords.length];

        if (barStep === 0) {
          triggerRhodesChord(ctx, keysBus, chord.notes, time, eighthSec * 7.6, 0.095, 0.03);
          triggerWarmBass(ctx, lofiBus, chord.root, time, eighthSec * 3.6, 0.24);
        } else if (barStep === 5) {
          triggerWarmBass(ctx, lofiBus, chord.root * 1.5, time, eighthSec * 2.5, 0.16);
        }

        if (barStep === 0 || barStep === 5) {
          triggerSoftKick(ctx, lofiBus, time, barStep === 0 ? 0.42 : 0.3);
        }
        if (barStep === 2 || barStep === 6) {
          triggerSoftSnare(ctx, drumNoise, lofiBus, time, 0.15, false);
        }
        triggerSoftHat(
          ctx,
          drumNoise,
          lofiBus,
          time,
          barStep % 2 === 0 ? 0.055 : 0.032
        );

        const melodyFreq = topMelody[step % topMelody.length];
        if (melodyFreq) {
          triggerPluckNote(ctx, keysBus, melodyFreq, time, 0.055);
        }

        step += 1;
      };

      tick();
      const interval = setInterval(tick, eighthSec * 1000);

      stopNodesRef.current = () => {
        clearInterval(interval);
        try {
          vinyl.stop();
          vinyl.disconnect();
          vinylHp.disconnect();
          vinylGain.disconnect();
          keysBus.disconnect();
          lofiBus.disconnect();
          delay.disconnect();
          fb.disconnect();
          wet.disconnect();
        } catch {
          // ignore
        }
      };
      return;
    }

    /* ---------- LO-FI: Noche Chill (66 BPM, nocturnal keys) ---------- */
    if (selectedPreset === "lofi_noche") {
      const warmFilter = ctx.createBiquadFilter();
      warmFilter.type = "lowpass";
      warmFilter.frequency.value = 1050;
      warmFilter.Q.value = 0.7;

      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.455;
      const fb = ctx.createGain();
      fb.gain.value = 0.36;
      const wet = ctx.createGain();
      wet.gain.value = 0.3;

      warmFilter.connect(master);
      const keysBus = ctx.createGain();
      keysBus.connect(warmFilter);
      keysBus.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(warmFilter);

      const nightNoise = createNoiseBuffer(ctx, 3, true);
      const bed = ctx.createBufferSource();
      bed.buffer = nightNoise;
      bed.loop = true;
      const bedLp = ctx.createBiquadFilter();
      bedLp.type = "lowpass";
      bedLp.frequency.value = 850;
      const bedGain = ctx.createGain();
      bedGain.gain.value = 0.24;
      bed.connect(bedLp);
      bedLp.connect(bedGain);
      bedGain.connect(master);
      bed.start();

      const drumNoise = createNoiseBuffer(ctx, 1.5, false);

      const chords = [
        { root: 65.41, notes: [130.81, 155.56, 196.0, 233.08, 293.66] }, // Cm9
        { root: 103.83, notes: [155.56, 207.65, 246.94, 311.13, 392.0] }, // Abmaj9
        { root: 87.31, notes: [174.61, 207.65, 261.63, 311.13, 392.0] }, // Fm9
        { root: 98.0, notes: [146.83, 196.0, 233.08, 311.13, 349.23] }, // G7sus/alt
      ];
      const nightStars = [
        587.33, null, null, 523.25, null, null, 466.16, null,
        392.0, null, null, null, 466.16, null, null, null,
        523.25, null, null, 392.0, null, 349.23, null, null,
        311.13, null, null, null, 293.66, null, null, null,
      ];

      const bpm = 66;
      const eighthSec = 60 / bpm / 2;
      let step = 0;

      const tick = () => {
        const t = ctx.currentTime + 0.04;
        const barStep = step % 8;
        const swingOffset = barStep % 2 === 1 ? eighthSec * 0.14 : 0;
        const time = t + swingOffset;
        const chord = chords[Math.floor(step / 8) % chords.length];

        if (barStep === 0) {
          triggerRhodesChord(ctx, keysBus, chord.notes, time, eighthSec * 7.8, 0.09, 0.045);
          triggerWarmBass(ctx, warmFilter, chord.root, time, eighthSec * 7.2, 0.22);
        }

        if (barStep === 0 || barStep === 3) {
          triggerSoftKick(ctx, warmFilter, time, barStep === 0 ? 0.34 : 0.2);
        }
        if (barStep === 4) {
          triggerSoftSnare(ctx, drumNoise, warmFilter, time, 0.12, true);
        }
        if (barStep % 2 === 0) {
          triggerSoftHat(ctx, drumNoise, warmFilter, time, 0.032);
        }

        const starFreq = nightStars[step % nightStars.length];
        if (starFreq) {
          triggerPluckNote(ctx, keysBus, starFreq, time, 0.045);
        }

        step += 1;
      };

      tick();
      const interval = setInterval(tick, eighthSec * 1000);

      stopNodesRef.current = () => {
        clearInterval(interval);
        try {
          bed.stop();
          bed.disconnect();
          bedLp.disconnect();
          bedGain.disconnect();
          keysBus.disconnect();
          warmFilter.disconnect();
          delay.disconnect();
          fb.disconnect();
          wet.disconnect();
        } catch {
          // ignore
        }
      };
      return;
    }

    /* ---------- GUITARRA: Arpegio Nocturno (68 BPM, nylon fingerstyle) ---------- */
    if (selectedPreset === "lofi_guitarra_arpegio") {
      const nylonLp = ctx.createBiquadFilter();
      nylonLp.type = "lowpass";
      nylonLp.frequency.value = 1850;
      nylonLp.Q.value = 0.6;

      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.44;
      const fb = ctx.createGain();
      fb.gain.value = 0.34;
      const wet = ctx.createGain();
      wet.gain.value = 0.28;

      nylonLp.connect(master);
      const guitarBus = ctx.createGain();
      guitarBus.connect(nylonLp);
      guitarBus.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(nylonLp);

      const nightBed = createNoiseBuffer(ctx, 3, true);
      const bed = ctx.createBufferSource();
      bed.buffer = nightBed;
      bed.loop = true;
      const bedLp = ctx.createBiquadFilter();
      bedLp.type = "lowpass";
      bedLp.frequency.value = 780;
      const bedGain = ctx.createGain();
      bedGain.gain.value = 0.2;
      bed.connect(bedLp);
      bedLp.connect(bedGain);
      bedGain.connect(master);
      bed.start();

      const drumNoise = createNoiseBuffer(ctx, 1.5, false);

      const chords = [
        { bass: 82.41, arp: [164.81, 196.0, 246.94, 369.99, 246.94, 329.63, 246.94, 196.0] }, // Em9
        { bass: 65.41, arp: [130.81, 196.0, 246.94, 329.63, 246.94, 392.0, 329.63, 246.94] }, // Cmaj7
        { bass: 98.0, arp: [146.83, 196.0, 246.94, 369.99, 293.66, 329.63, 246.94, 196.0] }, // Gmaj9
        { bass: 73.42, arp: [146.83, 185.0, 220.0, 329.63, 246.94, 293.66, 220.0, 185.0] }, // D6
      ];

      const bpm = 68;
      const eighthSec = 60 / bpm / 2;
      let step = 0;

      const tick = () => {
        const t = ctx.currentTime + 0.04;
        const barStep = step % 8;
        const swingOffset = barStep % 2 === 1 ? eighthSec * 0.1 : 0;
        const time = t + swingOffset;
        const chord = chords[Math.floor(step / 8) % chords.length];

        if (barStep === 0 || barStep === 4) {
          triggerGuitarPluck(
            ctx,
            gCache,
            guitarBus,
            chord.bass * 2,
            "nylon",
            time,
            barStep === 0 ? 0.24 : 0.17,
            2.4
          );
          if (barStep === 0) {
            triggerWarmBass(ctx, nylonLp, chord.bass, time, eighthSec * 6.5, 0.16);
          }
        }

        const noteFreq = chord.arp[barStep];
        const accent = barStep === 0 || barStep === 3 || barStep === 5 ? 0.23 : 0.16;
        triggerGuitarPluck(ctx, gCache, guitarBus, noteFreq, "nylon", time, accent, 2.1);

        if (barStep === 0) {
          triggerSoftKick(ctx, nylonLp, time, 0.24);
        }
        if (barStep === 4) {
          triggerSoftSnare(ctx, drumNoise, nylonLp, time, 0.08, true);
        }

        step += 1;
      };

      tick();
      const interval = setInterval(tick, eighthSec * 1000);

      stopNodesRef.current = () => {
        clearInterval(interval);
        try {
          bed.stop();
          bed.disconnect();
          bedLp.disconnect();
          bedGain.disconnect();
          guitarBus.disconnect();
          nylonLp.disconnect();
          delay.disconnect();
          fb.disconnect();
          wet.disconnect();
        } catch {
          // ignore
        }
      };
      return;
    }

    /* ---------- GUITARRA: Jazz Lo-Fi (75 BPM, strums + fills) ---------- */
    if (selectedPreset === "lofi_guitarra_jazz") {
      const jazzLp = ctx.createBiquadFilter();
      jazzLp.type = "lowpass";
      jazzLp.frequency.value = 1650;
      jazzLp.Q.value = 0.65;

      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.4;
      const fb = ctx.createGain();
      fb.gain.value = 0.26;
      const wet = ctx.createGain();
      wet.gain.value = 0.22;

      jazzLp.connect(master);
      const guitarBus = ctx.createGain();
      guitarBus.connect(jazzLp);
      guitarBus.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(jazzLp);

      const vinylBuf = createNoiseBuffer(ctx, 3, true);
      const vinyl = ctx.createBufferSource();
      vinyl.buffer = vinylBuf;
      vinyl.loop = true;
      const vinylGain = ctx.createGain();
      vinylGain.gain.value = 0.15;
      vinyl.connect(vinylGain);
      vinylGain.connect(master);
      vinyl.start();

      const drumNoise = createNoiseBuffer(ctx, 1.5, false);

      const chords = [
        {
          root: 73.42,
          strings: [146.83, 174.61, 220.0, 261.63, 329.63],
          fill: [392.0, 440.0, 329.63],
        }, // Dm9
        {
          root: 98.0,
          strings: [146.83, 174.61, 220.0, 246.94, 329.63],
          fill: [349.23, 329.63, 293.66],
        }, // G13
        {
          root: 65.41,
          strings: [130.81, 164.81, 196.0, 246.94, 293.66],
          fill: [329.63, 392.0, 493.88],
        }, // Cmaj9
        {
          root: 110.0,
          strings: [138.59, 196.0, 246.94, 311.13, 392.0],
          fill: [392.0, 349.23, 329.63],
        }, // A7alt
      ];

      const bpm = 75;
      const eighthSec = 60 / bpm / 2;
      let step = 0;

      const tick = () => {
        const t = ctx.currentTime + 0.04;
        const barStep = step % 8;
        const swingOffset = barStep % 2 === 1 ? eighthSec * 0.17 : 0;
        const time = t + swingOffset;
        const chord = chords[Math.floor(step / 8) % chords.length];

        if (barStep === 0) {
          triggerGuitarStrum(ctx, gCache, guitarBus, chord.strings, "jazz", time, "down", 0.24, 2.2, 0.022);
          triggerWarmBass(ctx, jazzLp, chord.root, time, eighthSec * 3.8, 0.24);
        } else if (barStep === 3) {
          triggerGuitarStrum(ctx, gCache, guitarBus, chord.strings.slice(1), "jazz", time, "up", 0.16, 1.3, 0.018);
        } else if (barStep === 5) {
          triggerWarmBass(ctx, jazzLp, chord.root * 1.498, time, eighthSec * 2.4, 0.17);
          triggerGuitarPluck(ctx, gCache, guitarBus, chord.fill[0], "jazz", time, 0.2, 1.4);
        } else if (barStep === 6) {
          triggerGuitarPluck(ctx, gCache, guitarBus, chord.fill[1], "jazz", time, 0.18, 1.4);
        } else if (barStep === 7) {
          triggerGuitarPluck(ctx, gCache, guitarBus, chord.fill[2], "jazz", time, 0.19, 1.5);
        }

        if (barStep === 0 || barStep === 5) {
          triggerSoftKick(ctx, jazzLp, time, barStep === 0 ? 0.4 : 0.28);
        }
        if (barStep === 2 || barStep === 6) {
          triggerSoftSnare(ctx, drumNoise, jazzLp, time, 0.14, false);
        }
        triggerSoftHat(ctx, drumNoise, jazzLp, time, barStep % 2 === 0 ? 0.05 : 0.028);

        step += 1;
      };

      tick();
      const interval = setInterval(tick, eighthSec * 1000);

      stopNodesRef.current = () => {
        clearInterval(interval);
        try {
          vinyl.stop();
          vinyl.disconnect();
          vinylGain.disconnect();
          guitarBus.disconnect();
          jazzLp.disconnect();
          delay.disconnect();
          fb.disconnect();
          wet.disconnect();
        } catch {
          // ignore
        }
      };
      return;
    }

    /* ---------- Lluvia en papel ---------- */
    if (selectedPreset === "lluvia") {
      const noiseBuffer = createNoiseBuffer(ctx, 3, false);
      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 720;

      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 140;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(master);
      source.start();

      stopNodesRef.current = () => {
        try {
          source.stop();
          source.disconnect();
          highpass.disconnect();
          lowpass.disconnect();
        } catch {
          // ignore
        }
      };
      return;
    }

    /* ---------- Brisa nocturna ---------- */
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 640;
    filter.connect(master);

    let chordIdx = 0;
    const playChord = () => {
      if (!ctxRef.current) return;
      const t = ctx.currentTime;
      const chord = DRONE_CHORDS[chordIdx % DRONE_CHORDS.length];
      chordIdx += 1;

      for (const freq of chord) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, t);

        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(0.12, t + 2.4);
        env.gain.linearRampToValueAtTime(0.0001, t + 6.4);

        osc.connect(env);
        env.connect(filter);
        osc.start(t);
        osc.stop(t + 6.6);
      }
    };

    playChord();
    const interval = setInterval(playChord, 5800);

    stopNodesRef.current = () => {
      clearInterval(interval);
      try {
        filter.disconnect();
      } catch {
        // ignore
      }
    };
  }

  // Auto-rotate to another random track every 90s when Shuffle is active & playing
  useEffect(() => {
    if (!playing || !shuffleMode) return;
    const timer = setInterval(() => {
      const next = pickNextRandomPreset(presetRef.current);
      setPreset(next);
      startSoundEngine(next, volumeRef.current);
    }, SHUFFLE_ROTATE_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, shuffleMode]);

  // Pause & suspend AudioContext automatically whenever voice recording starts
  useEffect(() => {
    function onVoiceRecordStart() {
      stopSoundEngine();
      setPlaying(false);
      if (ctxRef.current && ctxRef.current.state === "running") {
        void ctxRef.current.suspend().catch(() => {});
      }
    }
    window.addEventListener("diario:recording-start", onVoiceRecordStart);
    return () => {
      window.removeEventListener("diario:recording-start", onVoiceRecordStart);
    };
  }, []);

  // Stop & release audio context cleanly when component unmounts (e.g. Lock Screen)
  useEffect(() => {
    return () => {
      if (stopNodesRef.current) {
        stopNodesRef.current();
        stopNodesRef.current = null;
      }
      if (ctxRef.current) {
        void ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, []);

  function togglePlay() {
    if (playing) {
      stopSoundEngine();
      setPlaying(false);
    } else {
      const target = shuffleMode ? pickNextRandomPreset(preset) : preset;
      if (target !== preset) setPreset(target);
      startSoundEngine(target, volume);
      setPlaying(true);
    }
  }

  function toggleShuffleMode() {
    const nextShuffle = !shuffleMode;
    setShuffleMode(nextShuffle);
    try {
      localStorage.setItem("diario_music_shuffle", String(nextShuffle));
    } catch {
      // ignore
    }
    if (nextShuffle && !playing) {
      const nextTrack = pickNextRandomPreset(preset);
      setPreset(nextTrack);
      startSoundEngine(nextTrack, volume);
      setPlaying(true);
    }
  }

  function playNextRandomNow() {
    const nextTrack = pickNextRandomPreset(preset);
    setPreset(nextTrack);
    startSoundEngine(nextTrack, volume);
    setPlaying(true);
  }

  function handleSelectPreset(next: MelodyPreset) {
    setPreset(next);
    try {
      localStorage.setItem("diario_music_preset", next);
    } catch {
      // ignore
    }
    if (playing) {
      startSoundEngine(next, volume);
    }
  }

  function handleVolumeChange(nextVol: number) {
    setVolume(nextVol);
    try {
      localStorage.setItem("diario_music_vol", String(nextVol));
    } catch {
      // ignore
    }
    if (ctxRef.current && masterGainRef.current && playing) {
      masterGainRef.current.gain.setTargetAtTime(
        nextVol * 0.55,
        ctxRef.current.currentTime,
        0.08
      );
    }
  }

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={
          playing
            ? shuffleMode
              ? "Música en modo aleatorio"
              : "Melodía de concentración activa"
            : "Activar melodía suave de concentración"
        }
        className="h-9 sm:h-auto px-2.5 sm:py-1.5 flex items-center gap-1.5 rounded-lg text-xs border cursor-pointer transition-opacity hover:opacity-85"
        style={{
          backgroundColor: playing
            ? "var(--accent-soft)"
            : "var(--paper-bg)",
          borderColor: playing ? "var(--accent)" : "var(--rule-color)",
          color: playing ? "var(--accent)" : "var(--ink-secondary)",
        }}
      >
        {playing ? (
          <Volume2 className="w-3.5 h-3.5 animate-pulse" />
        ) : (
          <Music className="w-3.5 h-3.5" />
        )}
        <span className="hidden md:inline">
          {playing ? (shuffleMode ? "Aleatorio" : "Sonando") : "Música"}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Melodía suave de concentración"
          className="absolute right-0 sm:left-0 sm:right-auto mt-1.5 w-76 max-w-[calc(100vw-1.5rem)] rounded-xl border p-3 shadow-xl z-30 space-y-3"
          style={{
            backgroundColor: "var(--paper-bg)",
            borderColor: "var(--rule-color)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-xs font-medium"
              style={{ color: "var(--ink-primary)" }}
            >
              Melodía de concentración
            </span>
            <button
              type="button"
              onClick={togglePlay}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-white cursor-pointer"
              style={{ backgroundColor: "var(--accent)" }}
            >
              {playing ? (
                <>
                  <Pause className="w-3 h-3" />
                  Pausar
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current" />
                  Sonar
                </>
              )}
            </button>
          </div>

          {/* Shuffle Bar */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleShuffleMode}
              className="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              style={
                shuffleMode
                  ? {
                      backgroundColor: "var(--accent-soft)",
                      borderColor: "var(--accent)",
                      color: "var(--accent)",
                    }
                  : {
                      backgroundColor: "var(--paper-sidebar)",
                      borderColor: "var(--rule-color)",
                      color: "var(--ink-secondary)",
                    }
              }
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>
                {shuffleMode ? "Aleatorio activo" : "Reproducir en aleatorio"}
              </span>
            </button>

            <button
              type="button"
              onClick={playNextRandomNow}
              title="Cambiar a otra pista al azar ahora"
              aria-label="Siguiente pista aleatoria"
              className="p-1.5 rounded-lg border cursor-pointer hover:opacity-80"
              style={{
                backgroundColor: "var(--paper-sidebar)",
                borderColor: "var(--rule-color)",
                color: "var(--ink-secondary)",
              }}
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-1 max-h-60 overflow-y-auto pr-0.5">
            {MELODY_PRESETS.map((item) => {
              const active = preset === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSelectPreset(item.key)}
                  className="w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active
                      ? "var(--accent-soft)"
                      : "transparent",
                    color: active ? "var(--accent)" : "var(--ink-primary)",
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium">{item.label}</div>
                    <div
                      className="text-[10px] truncate"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      {item.desc}
                    </div>
                  </div>
                  {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>

          <div
            className="pt-2 border-t flex items-center gap-2.5"
            style={{ borderColor: "var(--rule-color)" }}
          >
            <Volume2
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: "var(--ink-muted)" }}
            />
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="Volumen de la melodía"
              className="w-full accent-[var(--accent)] cursor-pointer"
            />
          </div>
        </div>
      )}
    </div>
  );
}
