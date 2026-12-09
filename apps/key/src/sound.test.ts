import { SOUND_GAIN } from "@pawl/ui/motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Call = readonly [method: string, ...args: number[]];

class Param {
  value = 0;
  calls: Call[] = [];
  setValueAtTime(value: number, at: number): this {
    this.calls.push(["set", value, at]);
    return this;
  }
  linearRampToValueAtTime(value: number, at: number): this {
    this.calls.push(["ramp", value, at]);
    return this;
  }
}

class Node {
  kind = "";
  type = "";
  buffer: { length: number } | null = null;
  frequency = new Param();
  gain = new Param();
  Q = new Param();
  started: number[] = [];
  stopped: number[] = [];
  into: Node | object | null = null;
  constructor(context: Context, kind: string) {
    this.kind = kind;
    context.nodes.push(this);
  }
  connect<T extends Node | object>(target: T): T {
    this.into = target;
    return target;
  }
  start(at = 0): void {
    this.started.push(at);
  }
  stop(at = 0): void {
    this.stopped.push(at);
  }
}

class Context {
  static made: Context[] = [];
  nodes: Node[] = [];
  currentTime = 1;
  sampleRate = 1000;
  state = "running";
  destination = {};
  constructor() {
    Context.made.push(this);
  }
  createOscillator = (): Node => new Node(this, "oscillator");
  createGain = (): Node => new Node(this, "gain");
  createBiquadFilter = (): Node => new Node(this, "filter");
  createBufferSource = (): Node => new Node(this, "source");
  createBuffer = (_channels: number, length: number) => ({
    length,
    getChannelData: () => new Float32Array(length),
  });
  resume = (): Promise<void> => Promise.resolve();
}

async function load() {
  vi.resetModules();
  return import("./sound");
}

function kinds(context: Context, kind: string): Node[] {
  return context.nodes.filter((node) => node.kind === kind);
}

function activate(active: boolean): void {
  Object.defineProperty(navigator, "userActivation", {
    value: { isActive: active },
    configurable: true,
  });
}

beforeEach(() => {
  Context.made = [];
  vi.stubGlobal("AudioContext", Context);
  localStorage.clear();
  activate(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "userActivation");
});

describe("sound", () => {
  it("is silent unless the device has switched it on", async () => {
    const { play } = await load();
    play("click");
    play("whirr");
    expect(Context.made).toHaveLength(0);
    localStorage.setItem("pawl.sound", "off");
    play("thud");
    expect(Context.made).toHaveLength(0);
  });

  it("makes no audio context outside a user gesture, then one for good", async () => {
    localStorage.setItem("pawl.sound", "on");
    activate(false);
    const { play } = await load();
    play("click");
    expect(Context.made).toHaveLength(0);
    activate(true);
    play("click");
    activate(false);
    play("tick");
    expect(Context.made).toHaveLength(1);
  });

  it("makes none when the browser cannot say whether a gesture happened", async () => {
    localStorage.setItem("pawl.sound", "on");
    Reflect.deleteProperty(navigator, "userActivation");
    const { play } = await load();
    play("click");
    expect(Context.made).toHaveLength(0);
  });

  it("resumes a suspended context, and reports it when that fails", async () => {
    localStorage.setItem("pawl.sound", "on");
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const { play } = await load();
    play("click");
    const [context] = Context.made;
    context!.state = "suspended";
    const resume = vi.fn(() => Promise.reject(new Error("closed")));
    context!.resume = resume;
    play("click");
    expect(resume).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(reported).toHaveBeenCalledTimes(1);
    context!.state = "running";
    play("click");
    expect(resume).toHaveBeenCalledTimes(1);
  });

  it("plays a click as a 4 ms noise burst through a 3 kHz band-pass at minus 18 dB", async () => {
    localStorage.setItem("pawl.sound", "on");
    const { play } = await load();
    play("click");
    const [context] = Context.made;
    const [source] = kinds(context!, "source");
    const [filter] = kinds(context!, "filter");
    const [gain] = kinds(context!, "gain");
    expect(source!.buffer!.length).toBe(4);
    expect(filter!.type).toBe("bandpass");
    expect(filter!.frequency.value).toBe(3000);
    expect(gain!.gain.calls[0]).toEqual(["set", SOUND_GAIN, 1]);
    expect(source!.started).toHaveLength(1);
    expect(20 * Math.log10(SOUND_GAIN)).toBeCloseTo(-18, 3);
  });

  it("plays a tick as the same burst at half the level", async () => {
    localStorage.setItem("pawl.sound", "on");
    const { play } = await load();
    play("tick");
    const [context] = Context.made;
    const [filter] = kinds(context!, "filter");
    const [gain] = kinds(context!, "gain");
    expect(filter!.frequency.value).toBe(3000);
    expect(gain!.gain.calls[0]).toEqual(["set", SOUND_GAIN / 2, 1]);
  });

  it("plays a thunk as a 90 Hz sine for 60 ms", async () => {
    localStorage.setItem("pawl.sound", "on");
    const { play } = await load();
    play("thunk");
    const [context] = Context.made;
    const [tone] = kinds(context!, "oscillator");
    expect(tone!.type).toBe("sine");
    expect(tone!.frequency.calls).toEqual([
      ["set", 90, 1],
      ["ramp", 90, 1.06],
    ]);
    expect(tone!.stopped[0]).toBeCloseTo(1.06, 6);
  });

  it("plays a thud as a 70 Hz sine with noise for 80 ms", async () => {
    localStorage.setItem("pawl.sound", "on");
    const { play } = await load();
    play("thud");
    const [context] = Context.made;
    const [tone] = kinds(context!, "oscillator");
    expect(tone!.frequency.calls[0]).toEqual(["set", 70, 1]);
    expect(tone!.stopped[0]).toBeCloseTo(1.08, 6);
    expect(kinds(context!, "source")).toHaveLength(1);
    expect(kinds(context!, "source")[0]!.buffer!.length).toBe(80);
  });

  it("plays a whirr as a sawtooth falling from 220 to 60 Hz over 900 ms, fading out", async () => {
    localStorage.setItem("pawl.sound", "on");
    const { play } = await load();
    play("whirr");
    const [context] = Context.made;
    const [tone] = kinds(context!, "oscillator");
    const [gain] = kinds(context!, "gain");
    expect(tone!.type).toBe("sawtooth");
    expect(tone!.frequency.calls[0]).toEqual(["set", 220, 1]);
    expect(tone!.frequency.calls.at(-1)![1]).toBe(60);
    expect(tone!.frequency.calls.at(-1)![2]).toBeCloseTo(1.9, 6);
    expect(gain!.gain.calls.at(-1)).toEqual(["ramp", 0, 1.9]);
  });

  it("plays a boing rising from 180 to 260 Hz with a wobble", async () => {
    localStorage.setItem("pawl.sound", "on");
    const { play } = await load();
    play("boing");
    const [context] = Context.made;
    const [tone] = kinds(context!, "oscillator");
    const pitches = tone!.frequency.calls.map((call) => call[1]);
    expect(pitches[0]).toBe(180);
    expect(Math.max(...pitches!.map(Number))).toBe(260);
    expect(pitches.length).toBeGreaterThan(3);
    expect(pitches.at(-1)).toBeGreaterThan(180);
  });

  it("sets every sound at no more than minus 18 dB", async () => {
    localStorage.setItem("pawl.sound", "on");
    const { play } = await load();
    for (const name of [
      "click",
      "tick",
      "thunk",
      "thud",
      "whirr",
      "boing",
    ] as const) {
      play(name);
    }
    const [context] = Context.made;
    for (const gain of kinds(context!, "gain")) {
      for (const call of gain.gain.calls) {
        expect(call[1]).toBeLessThanOrEqual(SOUND_GAIN);
      }
    }
  });

  it("flips the switch, remembers it, and says which way it went", async () => {
    const { soundOn, toggleSound } = await load();
    expect(soundOn()).toBe(false);
    expect(toggleSound()).toBe(true);
    expect(localStorage.getItem("pawl.sound")).toBe("on");
    expect(soundOn()).toBe(true);
    expect(toggleSound()).toBe(false);
    expect(localStorage.getItem("pawl.sound")).not.toBe("on");
    expect(soundOn()).toBe(false);
  });

  it("makes its audio context in the click that switches it on", async () => {
    const { toggleSound } = await load();
    toggleSound();
    expect(Context.made).toHaveLength(1);
  });

  it("stays quiet when the browser refuses storage or has no audio", async () => {
    vi.stubGlobal("AudioContext", undefined);
    localStorage.setItem("pawl.sound", "on");
    const { play } = await load();
    expect(() => play("click")).not.toThrow();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const second = await load();
    expect(second.soundOn()).toBe(false);
    expect(() => second.play("click")).not.toThrow();
  });
});
