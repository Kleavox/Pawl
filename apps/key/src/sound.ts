import { SOUND_GAIN, SOUND_MS } from "@pawl/ui/motion";

export type SoundName = "click" | "tick" | "thunk" | "thud" | "whirr" | "boing";

const KEY = "pawl.sound";

type Path = readonly (readonly [seconds: number, hertz: number])[];

let audio: AudioContext | undefined;

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

function context(): AudioContext | undefined {
  if (audio !== undefined) return audio;
  if (typeof AudioContext === "undefined") return undefined;
  if (navigator.userActivation?.isActive !== true) return undefined;
  audio = new AudioContext();
  return audio;
}

export function toggleSound(): boolean {
  const next = !soundOn();
  try {
    if (next) localStorage.setItem(KEY, "on");
    else localStorage.removeItem(KEY);
  } catch {
    return soundOn();
  }
  if (next) context();
  return next;
}

function burst(
  ctx: AudioContext,
  level: number,
  seconds: number,
  centre: number,
): void {
  const buffer = ctx.createBuffer(
    1,
    Math.ceil(ctx.sampleRate * seconds),
    ctx.sampleRate,
  );
  const samples = buffer.getChannelData(0);
  for (let at = 0; at < samples.length; at += 1) {
    samples[at] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = centre;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(level, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(0, ctx.currentTime + seconds);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start(ctx.currentTime);
}

function tone(
  ctx: AudioContext,
  type: OscillatorType,
  path: Path,
  level: number,
): void {
  const now = ctx.currentTime;
  const end = now + (path.at(-1)?.[0] ?? 0);
  const oscillator = ctx.createOscillator();
  oscillator.type = type;
  path.forEach(([seconds, hertz], at) => {
    if (at === 0) oscillator.frequency.setValueAtTime(hertz, now + seconds);
    else oscillator.frequency.linearRampToValueAtTime(hertz, now + seconds);
  });
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(level, now);
  gain.gain.linearRampToValueAtTime(0, end);
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start(now);
  oscillator.stop(end);
}

const seconds = (ms: number): number => ms / 1000;

const WOBBLE = [180, 260, 210, 250, 240] as const;

const VOICES: Record<SoundName, (ctx: AudioContext) => void> = {
  click: (ctx) => burst(ctx, SOUND_GAIN, seconds(SOUND_MS.burst), 3000),
  tick: (ctx) => burst(ctx, SOUND_GAIN / 2, seconds(SOUND_MS.burst), 3000),
  thunk: (ctx) =>
    tone(
      ctx,
      "sine",
      [
        [0, 90],
        [seconds(SOUND_MS.thunk), 90],
      ],
      SOUND_GAIN,
    ),
  thud: (ctx) => {
    tone(
      ctx,
      "sine",
      [
        [0, 70],
        [seconds(SOUND_MS.thud), 70],
      ],
      SOUND_GAIN / 2,
    );
    burst(ctx, SOUND_GAIN / 2, seconds(SOUND_MS.thud), 200);
  },
  whirr: (ctx) =>
    tone(
      ctx,
      "sawtooth",
      [
        [0, 220],
        [seconds(SOUND_MS.whirr), 60],
      ],
      SOUND_GAIN,
    ),
  boing: (ctx) =>
    tone(
      ctx,
      "sine",
      SOUND_MS.boing.map((at, step): [number, number] => [
        seconds(at),
        WOBBLE[step] ?? 0,
      ]),
      SOUND_GAIN,
    ),
};

export function play(name: SoundName): void {
  if (!soundOn()) return;
  const ctx = context();
  if (ctx === undefined) return;
  if (ctx.state === "suspended") ctx.resume().catch(reportError);
  VOICES[name](ctx);
}
