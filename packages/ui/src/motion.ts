export const EASE = {
  draft: "cubic-bezier(.65,0,.35,1)",
  click: "cubic-bezier(.2,.9,.1,1.15)",
  out: "cubic-bezier(.16,1,.3,1)",
  in: "cubic-bezier(.7,0,.84,0)",
  free: "cubic-bezier(.1,.7,.2,1)",
  spin: "cubic-bezier(.3,0,.2,1)",
} as const;

export const DUR = {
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
} as const;

export const MOVE = {
  pairs: {
    "A>A2": 640,
    "A2>A": 560,
    "A>C": 700,
    "A2>C": 700,
    "OFF>A": 560,
    "A>B": 560,
    "B>A": 640,
    "B>TABLE": 560,
    "TABLE>B": 560,
  },
  from: { N: 560 },
  into: { WHOLE: 700, N: 640, OFF: 560 },
} as const;

export const NAV_HOLD = 240;
export const NAV_HOLD_PASSKEY = 480;
export const NAV_HOLD_LEAVE = 120;
export const NAV_HOLD_ALLOW = 260;
export const NAV_HOLD_RELEASE = 300;

export const SOUND_GAIN = 0.125893;

export const CELL_GAP = 30;

export const BAR = {
  tooth: {
    lift: [0, DUR.flick],
    wheel: [40, DUR.tooth],
    drop: [220, DUR.tick],
    hub: [140, DUR.in],
    out: [0, DUR.out],
    in: [80, DUR.in],
    rack: [240, 140],
    focus: [240, 10],
    tick: 280,
  },
  push: {
    out: [200, DUR.out],
    in: [320, DUR.in],
    cells: 360,
    focus: [520, 10],
    back: [480, 10],
    dial: [360, 60_000],
  },
  digit: {
    pop: [0, DUR.flick],
    wheel: [0, 120],
    pawl: [120, DUR.tick],
    click: 120,
  },
  backspace: {
    lift: [0, DUR.tick],
    wheel: [DUR.tick, 120],
    drop: [180, DUR.tick],
  },
  paste: { wheel: [0, 220], pawl: [220, DUR.tick], click: 220 },
  engage: {
    wheel: [0, DUR.tooth],
    pawl: [DUR.tooth, DUR.tick],
    hub: [0, DUR.in],
    camera: 120,
    holder: [200, 60],
    stamp: 360,
  },
  passkey: {
    sweep: [0, 420],
    clicks: [140, 280, 420],
    rack: 140,
    hub: [420, DUR.in],
    tail: 240,
  },
  slip: {
    wobble: [0, 70, 150, 220, 300],
    shake: [0, 280],
    cloud: [60, 140],
    delta: [160, DUR.tooth],
    banner: [120, DUR.in],
    digits: [420, DUR.out],
    focus: [420, 10],
  },
  leave: { pawl: [0, DUR.pawl], dim: [0, DUR.out] },
  lock: { hang: 160 },
  consent: {
    cut: [0, DUR.cut],
    hatch: [200, 200],
    arrows: [300, DUR.in],
    rows: [420, DUR.in],
    buttons: [600, DUR.in],
    stamp: [0, DUR.stamp],
    sent: [DUR.tick, DUR.out],
    sentApart: 40,
    retract: [120, DUR.pawl],
  },
  fault: {
    cloud: [0, 140],
    delta: [140, DUR.tooth],
    note: [0, 260],
    tear: [0, 420],
    test: [0, DUR.pawl],
  },
  release: {
    pawl: [0, DUR.pawl],
    spring: [0, DUR.pawl],
    camera: 60,
    wheel: [60, DUR.coast],
    hub: [120, DUR.in],
    strike: [120, DUR.in],
    whirr: 60,
  },
  tab: { pawl: 150, hub: [0, DUR.in], out: [0, DUR.out], in: [80, DUR.in] },
  wait: {
    lift: [0, DUR.flick],
    creep: [0, 300],
    tap: DUR.flick,
    gap: 300,
    taps: 10,
  },
  cancel: { pawl: [0, DUR.in], wheel: [0, 200] },
  pin: { in: [0, DUR.tooth], hub: [0, DUR.in], out: [0, DUR.in] },
  tag: {
    string: [0, DUR.out],
    swing: [DUR.out, 900],
    hold: [DUR.out, 600],
    drop: [0, DUR.pawl],
    lift: [0, 200],
  },
  rows: { strike: 200, fold: 220, gap: 60, deny: DUR.in },
  grind: { tooth: [0, 400], pawl: [200, 200], camera: 400 },
  loose: { pawl: [0, DUR.slip] },
  stamp: { thud: DUR.out },
  key: { fill: [0, 100], empty: [0, DUR.flick] },
  check: { free: [0, DUR.out] },
  listen: { tap: [0, DUR.in], every: 1200, poll: 5000 },
  land: { pawl: [80, DUR.tick] },
  reseat: { rack: [0, DUR.out] },
  wind: {
    teeth: 8,
    every: 220,
    wheel: [0, DUR.tooth],
    pawl: [150, DUR.tick],
    ready: 120,
  },
  command: {
    rise: [0, 200],
    drop: [0, DUR.in],
    caret: [0, 6000],
    beat: 500,
    typing: 1500,
  },
  regen: { sweep: 600, each: 200 },
  hand: {
    snap: [0, DUR.flick],
    knock: [0, DUR.out],
    stamp: [0, DUR.stamp],
    say: [0, DUR.in],
    unsay: [0, DUR.out],
    hold: 2500,
  },
  fatigue: {
    flick: [0, DUR.out],
    sag: [0, DUR.slip],
    loose: [0, DUR.slip],
    snap: [0, DUR.cut],
    taps: 7,
    within: 3000,
    rest: 4000,
    retry: 250,
  },
  coffee: { idle: 180_000, soak: [0, 2000], wipe: [0, 260], times: 2 },
  proj: { slide: [0, 400] },
  spin: { lift: [0, 200], wheel: [200, 1400], drop: [1600, DUR.tick] },
  window: { shrink: [0, 200] },
} as const;

export const SOUND_MS = {
  burst: 4,
  thunk: 60,
  thud: 80,
  whirr: DUR.coast,
  boing: [0, 80, 140, 200, 260],
} as const;
