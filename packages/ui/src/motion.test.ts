import { describe, expect, it } from "vitest";

import {
  BAR,
  CELL_GAP,
  DUR,
  EASE,
  MOVE,
  NAV_HOLD,
  NAV_HOLD_ALLOW,
  NAV_HOLD_LEAVE,
  NAV_HOLD_PASSKEY,
  NAV_HOLD_RELEASE,
  SOUND_GAIN,
  SOUND_MS,
} from "./motion";

describe("the motion tokens", () => {
  it("holds the six easings of the drawing, curve for curve", () => {
    expect(EASE).toEqual({
      draft: "cubic-bezier(.65,0,.35,1)",
      click: "cubic-bezier(.2,.9,.1,1.15)",
      out: "cubic-bezier(.16,1,.3,1)",
      in: "cubic-bezier(.7,0,.84,0)",
      free: "cubic-bezier(.1,.7,.2,1)",
      spin: "cubic-bezier(.3,0,.2,1)",
    });
  });

  it("holds the durations of the drawing, in milliseconds", () => {
    expect(DUR).toEqual({
      tick: 60,
      flick: 80,
      out: 120,
      in: 160,
      tooth: 180,
      stamp: 220,
      pawl: 240,
      slip: 300,
      cut: 360,
      panMin: 560,
      panMax: 700,
      coast: 900,
    });
  });

  it("holds the camera moves the drawing names, in milliseconds", () => {
    expect(MOVE.pairs).toEqual({
      "A>A2": 640,
      "A2>A": 560,
      "A>C": 700,
      "A2>C": 700,
      "OFF>A": 560,
      "A>B": 560,
      "B>A": 640,
      "B>TABLE": 560,
      "TABLE>B": 560,
    });
    expect(MOVE.from).toEqual({ N: 560 });
    expect(MOVE.into).toEqual({ WHOLE: 700, N: 640, OFF: 560 });
    for (const ms of [
      ...Object.values(MOVE.pairs),
      ...Object.values(MOVE.from),
      ...Object.values(MOVE.into),
    ]) {
      expect(ms).toBeGreaterThanOrEqual(DUR.panMin);
      expect(ms).toBeLessThanOrEqual(DUR.panMax);
    }
  });

  it("holds navigation for decoration no longer than 240 ms, bar four fixed exceptions", () => {
    expect(NAV_HOLD).toBe(240);
    expect(NAV_HOLD_PASSKEY).toBe(480);
    expect(NAV_HOLD_LEAVE).toBe(120);
    expect(NAV_HOLD_ALLOW).toBe(260);
    expect(NAV_HOLD_RELEASE).toBe(300);
  });

  it("sets every sound at minus eighteen decibels", () => {
    expect(SOUND_GAIN).toBe(0.125893);
    expect(20 * Math.log10(SOUND_GAIN)).toBeCloseTo(-18, 4);
  });

  it("keeps no bar for a paste's pawl: a paste winds the wheel and pops the cells, and the pawl falls by the cam", () => {
    expect(Object.keys(BAR.paste)).toEqual(["wheel"]);
  });

  it("names every bar of the timelines by purpose, tying each to a token where one fits", () => {
    expect(CELL_GAP).toBe(30);
    expect(BAR.tooth.lift).toEqual([0, DUR.flick]);
    expect(BAR.tooth.wheel).toEqual([40, DUR.tooth]);
    expect(BAR.tooth.drop).toEqual([220, DUR.tick]);
    expect(BAR.tooth.hub).toEqual([140, DUR.in]);
    expect(BAR.latch.lift).toEqual([0, DUR.pawl]);
    expect(BAR.latch.seat).toEqual([0, DUR.tooth]);
    expect(BAR.latch.fall).toEqual([DUR.tooth, DUR.tick]);
    expect(BAR.engage.lift[0]).toBe(BAR.engage.wheel[1] + DUR.tick);
    expect(BAR.passkey.lift[0]).toBe(BAR.passkey.sweep[1] + DUR.tick);
    expect(BAR.consent.cut).toEqual([0, DUR.cut]);
    expect(BAR.push.dial[1]).toBe(60_000);
    expect(BAR.passkey.clicks).toEqual([140, 280, 420]);
    expect(BAR.slip.wobble.at(-1)).toBe(DUR.slip);
    expect(BAR.rows.gap).toBe(60);
    expect(BAR.rows.deny).toBe(DUR.in);
    expect(BAR.grind.tooth).toEqual([0, 400]);
    expect(BAR.grind.pawl).toEqual([200, 200]);
    expect(BAR.grind.camera).toBe(BAR.grind.tooth[1]);
    expect(BAR.loose.pawl).toEqual([0, DUR.slip]);
    expect(BAR.key.fill).toEqual([0, 100]);
    expect(BAR.key.empty).toEqual([0, DUR.flick]);
    expect(BAR.check.free).toEqual([0, DUR.out]);
    expect(BAR.listen.every).toBe(1200);
    expect(BAR.listen.poll).toBe(5000);
  });

  it("holds the length of each sound, in milliseconds", () => {
    expect(SOUND_MS.burst).toBe(4);
    expect(SOUND_MS.thunk).toBe(60);
    expect(SOUND_MS.thud).toBe(80);
    expect(SOUND_MS.whirr).toBe(DUR.coast);
    expect(SOUND_MS.boing[0]).toBe(0);
    expect(SOUND_MS.boing.at(-1)).toBeLessThanOrEqual(DUR.slip);
  });
});
