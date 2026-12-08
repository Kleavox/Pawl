import { moveTo } from "@pawl/ui";
import { BAR, DUR } from "@pawl/ui/motion";

import {
  bar,
  begin,
  flip,
  framingOf,
  rotor,
  some,
  sound,
  viewportOf,
  RIDE,
  TOOTH,
  type MotionParts,
} from "./parts";
import { stampIn } from "./stamp";

function handOff(parts: MotionParts, tail: number): Animation[] {
  const bars = BAR.engage;
  const { world } = parts;
  const camera = moveTo(
    world,
    framingOf(world),
    "WHOLE",
    viewportOf(world),
    bars.camera + tail,
  );
  const holder = world.querySelector('[data-cell="holder"] [data-value]');
  const stamp = world.querySelector('[data-part="stamp"][data-kind="signed"]');
  return [
    ...some(camera),
    ...(holder
      ? [
          bar(
            holder,
            [{ opacity: 0 }, { opacity: 1 }],
            [bars.holder[0] + tail, bars.holder[1]],
            "linear",
            { id: "holder" },
          ),
        ]
      : []),
    ...(stamp ? stampIn(stamp, bars.stamp + tail) : []),
  ];
}

export function engage(
  parts: MotionParts,
  { passkey = false }: { passkey?: boolean } = {},
): Animation[] {
  begin(parts, ["hub"]);
  const wheel = rotor(parts.wheel);
  const pawl = rotor(parts.pawl);
  if (!passkey) {
    const bars = BAR.engage;
    const animations = [
      wheel.by(TOOTH, bars.wheel, "click", "wheel"),
      pawl.kick(RIDE, bars.pawl, "linear", "pawl"),
      ...flip(parts.hub, bars.hub),
      ...handOff(parts, 0),
    ];
    sound(parts.pawl, "click", bars.pawl[0]);
    return animations;
  }
  const bars = BAR.passkey;
  const edge = Math.round(wheel.rest / TOOTH) * TOOTH;
  const rack = [...(parts.rack?.querySelectorAll('[data-part="tooth"]') ?? [])];
  const animations = [
    wheel.by(
      edge + bars.clicks.length * TOOTH - wheel.rest,
      bars.sweep,
      "linear",
      "wheel",
    ),
    ...bars.clicks.map((at) =>
      pawl.kick(RIDE, [at, DUR.tick], "linear", "pawl"),
    ),
    ...rack.map((tooth, at) =>
      bar(
        tooth,
        [{ transform: "scale(.6)" }, { transform: "scale(1)" }],
        [bars.clicks[at] ?? bars.sweep[1], bars.rack],
        "click",
        { id: "rack" },
      ),
    ),
    ...flip(parts.hub, bars.hub),
    ...handOff(parts, bars.tail),
  ];
  for (const at of bars.clicks) sound(parts.pawl, "click", at);
  return animations;
}
