import { STOP_REGIONS } from "@pawl/ui";
import { useEffect, useReducer, useRef, type ReactNode } from "react";

import { settledIn, stepping } from "../motion/parts";
import { REGIONS, type Explore } from "./useExplore";

const CHIP =
  "type-label box-border flex min-h-[24px] w-full items-center border border-rule-strong px-[3px] py-[2px] text-left tracking-normal text-balance no-underline";

const IDLE = `${CHIP} bg-paper-raised text-ink-strong hover:bg-signal-soft`;

const WHOLE = `${CHIP} bg-ink-strong text-paper-raised`;

const TAG =
  "type-label pointer-events-none absolute left-0 box-border px-[4px] py-[2px] whitespace-nowrap";

function focusZoom(): void {
  document.querySelector<HTMLElement>("[data-zoom]")?.focus();
}

function back(explore: Explore): void {
  explore.leave();
  focusZoom();
}

export function ExplorePanel(props: {
  explore: Explore;
  offered: boolean;
  signedIn: boolean;
}): ReactNode {
  const { explore } = props;
  const latest = useRef(explore);
  latest.current = explore;
  useEffect(() => {
    if (!explore.exploring) return;
    const press = (event: KeyboardEvent): void => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        return;
      }
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (latest.current.stop === "WHOLE") back(latest.current);
      else latest.current.go("WHOLE");
    };
    document.addEventListener("keydown", press, true);
    return () => document.removeEventListener("keydown", press, true);
  }, [explore.exploring]);

  const still = !stepping();
  const [, wake] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const wait = settledIn();
    if (wait === 0) {
      if (!still) wake();
      return;
    }
    if (still) {
      wake();
      return;
    }
    const timer = setTimeout(wake, wait);
    return () => clearTimeout(timer);
  });
  if (!(props.offered && still) && !explore.exploring) return null;
  return (
    <div
      data-explore=""
      className="fixed top-[12px] right-0 box-border flex w-[104px] flex-col gap-[8px] p-[4px] phone:hidden"
    >
      <button
        type="button"
        data-zoom=""
        aria-label="Zoom out"
        onClick={explore.enter}
        className={explore.stop === "WHOLE" ? WHOLE : IDLE}
      >
        <span>
          ZOOM OUT <span aria-hidden="true">⤢</span>
        </span>
      </button>
      {explore.exploring ? (
        <button
          type="button"
          aria-label={props.signedIn ? "Back to your key" : "Back to sign-in"}
          onClick={() => back(explore)}
          className={IDLE}
        >
          {props.signedIn ? (
            "BACK TO YOUR KEY"
          ) : (
            <span>
              BACK TO <span className="whitespace-nowrap">SIGN-IN</span>
            </span>
          )}
        </button>
      ) : null}
    </div>
  );
}

export function Regions(props: {
  explore: Explore;
  signedIn: boolean;
}): ReactNode {
  const { explore, signedIn } = props;
  const own = signedIn ? "B" : "A";
  const to = signedIn ? "your key" : "the sign-in";
  useEffect(() => {
    if (explore.came === null) return;
    document
      .querySelector<HTMLElement>(`[data-region="${explore.came}"]`)
      ?.focus();
  }, []);
  return (
    <>
      {REGIONS.map(({ stop, name }) => {
        const { x, y, w, h } = STOP_REGIONS[stop];
        const mine = stop === own;
        return (
          <button
            key={stop}
            type="button"
            data-region={stop}
            data-own={mine ? "" : undefined}
            aria-label={name}
            aria-description={mine ? `Returns to ${to}` : undefined}
            onClick={() => {
              if (mine) back(explore);
              else {
                explore.go(stop);
                focusZoom();
              }
            }}
            className={`pointer-events-auto absolute m-0 box-border border-0 p-0 ${stop === "MAIN" ? "touch-pinch-zoom" : ""}`}
            style={{ left: x, top: y, width: w, height: h }}
          >
            <span
              data-tag=""
              aria-hidden="true"
              className={
                mine
                  ? `${TAG} top-0 bg-ink-strong text-paper-raised`
                  : `${TAG} bottom-full bg-signal-base text-ink-strong`
              }
            >
              {mine
                ? signedIn
                  ? "BACK TO YOUR KEY ←"
                  : "BACK TO SIGN-IN ←"
                : `GO TO ${name.toUpperCase()} →`}
            </span>
          </button>
        );
      })}
    </>
  );
}
