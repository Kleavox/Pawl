import { durationOf, moveTo, setFraming, type Framing } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

import {
  catchIn,
  catchOut,
  engage,
  grind,
  leave,
  lock,
  loose,
  lower,
  mend,
  passkeyCancel,
  passkeyWait,
  pullBack,
  pushIn,
  rackIn,
  release,
  setAngle,
  tab,
  tooth,
  type MotionParts,
} from "./motion";
import { framingOf, restAngle, TOOTH, viewportOf } from "./motion/parts";
import { sceneOf } from "./motion/scene";

export interface Pose {
  view: string;
  framing: Framing;
  angle: number;
  section: number | null;
  passkey?: boolean;
}

export interface Camera {
  turnTab: (from: number, to: number) => void;
  hold: () => void;
}

type Later = (run: () => void, ms: number) => void;

type Step = (parts: MotionParts, later: Later) => void;

const LAST_TOOTH = 30;

function glide(parts: MotionParts, from: Pose, to: Pose): void {
  if (from.framing !== to.framing) {
    moveTo(
      parts.world,
      framingOf(parts.world, from.framing),
      to.framing,
      viewportOf(parts.world),
    );
  }
  if (from.angle !== to.angle) setAngle(parts.wheel, to.angle);
}

export function stepFor(from: Pose, to: Pose): Step | null {
  const a = from.view;
  const b = to.view;
  if (b === "engaged") {
    return (parts, later) => {
      const passkey = to.passkey === true;
      if (a === "code") setAngle(parts.wheel, from.angle);
      if (a === "loading") setAngle(parts.wheel, LAST_TOOTH);
      if (a === "loading" && restAngle(parts.pawl) > 0) {
        lower(parts);
        later(
          () => engage(parts, { passkey }),
          BAR.land.pawl[0] + BAR.land.pawl[1],
        );
        return;
      }
      engage(parts, { passkey });
    };
  }
  if (b === "catch") {
    return (parts) => {
      const here = framingOf(parts.world, from.framing);
      catchIn(parts, here === to.framing ? 0 : durationOf(here, to.framing));
      glide(parts, from, to);
    };
  }
  if (b === "slipped") {
    return (parts) => {
      if (a === "catch") {
        catchOut(parts);
        loose(parts, BAR.pin.out[0] + BAR.pin.out[1]);
      } else loose(parts);
      glide(parts, from, to);
    };
  }
  if (a === "catch") {
    return (parts) => {
      catchOut(parts);
      glide(parts, from, to);
    };
  }
  if (b === "released") return (parts) => void release(parts);
  if (b === "gone") return (parts) => void grind(parts);
  if (a === "released" || a === "gone") {
    return (parts) => {
      mend(parts);
      lower(parts);
      tooth(parts, {
        from: restAngle(parts.wheel) / TOOTH,
        to: to.angle / TOOTH,
      });
      glide(parts, { ...from, angle: to.angle }, to);
    };
  }
  if (b === "away") return (parts) => void leave(parts);
  if (a === "away") return (parts) => void lower(parts);
  if (b === "offer") {
    return (parts) =>
      void moveTo(
        parts.world,
        framingOf(parts.world, from.framing),
        to.framing,
        viewportOf(parts.world),
      );
  }
  if (a === "offer") return (parts) => setAngle(parts.wheel, to.angle);
  if (a === "methods" && b === "register") {
    return (parts) => {
      tooth(parts, { from: 1, to: 2 });
      rackIn(parts);
    };
  }
  if (a === "register" && b === "register-key") {
    return (parts) => void tooth(parts, { from: 1, to: 2 });
  }
  if (a === "register-key" && b === "register") {
    return (parts) => void tooth(parts, { from: 2, to: 1 });
  }
  if (a === "register" && b === "methods") {
    return (parts) => void tooth(parts, { from: 2, to: 1 });
  }
  if (a === "waiting" && (b === "password" || b === "register")) {
    return (parts) => void tooth(parts, { from: 2, to: 1 });
  }
  if ((a === "methods" || a === "passkey-off") && b === "email") {
    return (parts) => void tooth(parts, { from: 1, to: 2 });
  }
  if (a === "email" && b === "methods") {
    return (parts) => void tooth(parts, { from: 2, to: 1 });
  }
  if (a === "email" && b === "code") return (parts) => void pushIn(parts);
  if (a === "code" && b === "email") {
    return (parts) => void pullBack(parts, { to: to.angle });
  }
  if ((a === "methods" || a === "passkey-off") && b === "passkey") {
    return (parts) => void passkeyWait(parts);
  }
  if (a === "passkey" && (b === "methods" || b === "passkey-off")) {
    return (parts) => void passkeyCancel(parts);
  }
  if (a === "code" && b === "locked") {
    return (parts) => {
      setAngle(parts.wheel, to.angle);
      lock(parts);
    };
  }
  if (
    from.section !== null &&
    from.section === to.section &&
    from.angle !== to.angle
  ) {
    const teeth = { from: from.angle / TOOTH, to: to.angle / TOOTH };
    return (parts) => {
      if (Math.abs(teeth.to - teeth.from) > 1) tab(parts, teeth);
      else tooth(parts, teeth);
    };
  }
  return null;
}

export function useCamera(
  root: RefObject<HTMLElement | null>,
  pose: Pose,
): Camera {
  const last = useRef<Pose | null>(null);
  const turning = useRef<{ from: number; to: number } | null>(null);
  const holding = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(
    () => () => {
      for (const timer of timers.current) clearTimeout(timer);
      timers.current = [];
    },
    [],
  );

  useEffect(() => {
    const box = root.current;
    if (box === null) return;
    const keep = (): void => {
      if (box.scrollTop !== 0) box.scrollTop = 0;
      if (box.scrollLeft !== 0) box.scrollLeft = 0;
    };
    box.addEventListener("scroll", keep);
    return () => box.removeEventListener("scroll", keep);
  }, [root]);

  useLayoutEffect(() => {
    const box = root.current;
    if (box === null) return;
    const before = last.current;
    last.current = pose;
    const parts = sceneOf(box, before?.view ?? pose.view, pose.view);
    const turn = turning.current;
    const still = holding.current || before === null;
    turning.current = null;
    holding.current = false;
    if (still) {
      if (before?.view === "catch" && pose.view !== "catch") catchOut(parts);
      setFraming(parts.world, pose.framing);
      setAngle(parts.wheel, pose.angle);
      return;
    }
    if (turn !== null && turn.from !== turn.to) {
      tab(parts, turn);
      return;
    }
    const step = stepFor(before, pose);
    if (step !== null) {
      step(parts, (run, ms) => {
        timers.current.push(setTimeout(run, ms));
      });
      return;
    }
    if (before.framing !== pose.framing) {
      moveTo(
        parts.world,
        framingOf(parts.world, before.framing),
        pose.framing,
        viewportOf(parts.world),
      );
    }
    if (before.angle !== pose.angle) setAngle(parts.wheel, pose.angle);
  }, [root, pose.view, pose.framing, pose.angle, pose.section]);

  return {
    turnTab: (from, to) => {
      turning.current = { from, to };
    },
    hold: () => {
      holding.current = true;
    },
  };
}
