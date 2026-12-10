import { NEW_TAB } from "@pawl/ui";
import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { settledIn, stepping } from "../motion/parts";
import { STOPS, type Explore, type Stop } from "./useExplore";

const CHIP =
  "type-label box-border flex min-h-[24px] w-full items-center border border-rule-strong bg-paper-raised px-[3px] py-[2px] text-left tracking-normal text-ink-strong no-underline hover:bg-signal-soft aria-[current=true]:bg-ink-strong aria-[current=true]:text-paper-raised aria-pressed:bg-ink-strong aria-pressed:text-paper-raised";

const SHEETS = [
  { href: "/privacy", name: "SHEET 2 · PRIVACY" },
  { href: "/terms", name: "SHEET 3 · TERMS" },
] as const;

const NAME: Readonly<Record<Stop, string>> = Object.fromEntries(
  STOPS.map(({ stop, name }) => [stop, name]),
) as Record<Stop, string>;

const PAD = 6;

const KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

function useKeys(
  explore: Explore,
  list: HTMLElement | null,
  leave: () => void,
): void {
  const latest = useRef({ ...explore, leave });
  latest.current = { ...explore, leave };
  useEffect(() => {
    if (!explore.exploring || list === null) return;
    const press = (event: KeyboardEvent): void => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const { stop, go, leave } = latest.current;
      if (event.key === "Escape") {
        event.preventDefault();
        if (stop === "WHOLE") leave();
        else go("WHOLE");
        return;
      }
      if (!KEYS.has(event.key) || event.shiftKey) return;
      event.preventDefault();
      const items = [...list.querySelectorAll<HTMLElement>("button, a")];
      const at = items.indexOf(document.activeElement as HTMLElement);
      const step =
        event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
      const next =
        at < 0
          ? items.find((item) => item.getAttribute("aria-current") === "true")
          : items[Math.min(items.length - 1, Math.max(0, at + step))];
      next?.focus();
    };
    document.addEventListener("keydown", press, true);
    return () => document.removeEventListener("keydown", press, true);
  }, [explore.exploring, list]);
}

export function ExplorePanel(props: {
  explore: Explore;
  offered: boolean;
  signedIn: boolean;
}): ReactNode {
  const { explore } = props;
  const toggle = useRef<HTMLButtonElement>(null);
  const [list, setList] = useState<HTMLElement | null>(null);
  const leave = (): void => {
    explore.leave();
    toggle.current?.focus();
  };
  useKeys(explore, list, leave);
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
      className="fixed top-[12px] right-0 box-border flex max-h-[calc(100dvh-20px)] w-[104px] scroll-py-[4px] flex-col gap-[8px] overflow-y-auto p-[4px] max-[700px]:hidden"
    >
      <button
        ref={toggle}
        type="button"
        aria-label="View sheet"
        aria-pressed={explore.exploring}
        onClick={explore.exploring ? leave : explore.enter}
        className={CHIP}
      >
        VIEW SHEET <span aria-hidden="true">⤢</span>
      </button>
      {explore.exploring ? (
        <>
          <button type="button" onClick={leave} className={CHIP}>
            {props.signedIn ? (
              "Back to your key"
            ) : (
              <span>
                Back to <span className="whitespace-nowrap">sign-in</span>
              </span>
            )}
          </button>
          <nav ref={setList} aria-label="Views on the sheet">
            <ul className="m-0 flex list-none flex-col gap-[4px] p-0">
              {STOPS.map(({ stop, name }) => (
                <li key={stop}>
                  <button
                    type="button"
                    aria-current={explore.stop === stop ? "true" : undefined}
                    onClick={() => explore.go(stop)}
                    className={CHIP}
                  >
                    {name}
                  </button>
                </li>
              ))}
              {SHEETS.map(({ href, name }) => (
                <li key={href}>
                  <a href={href} {...NEW_TAB} className={CHIP}>
                    {name}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </>
      ) : null}
    </div>
  );
}

interface Box {
  stop: Stop;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function StopLabels(props: { go: (stop: Stop) => void }): ReactNode {
  const [boxes, setBoxes] = useState<readonly Box[]>([]);
  const here = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const world = here.current?.closest("[data-world]");
    const texts = world?.querySelectorAll<SVGTextElement>("text[data-stop]");
    setBoxes(
      [...(texts ?? [])].map((text) => {
        const { x, y, width, height } = text.getBBox();
        return {
          stop: text.dataset.stop as Stop,
          x: x - PAD,
          y: y - PAD,
          w: width + 2 * PAD,
          h: height + 2 * PAD,
        };
      }),
    );
  }, []);
  return (
    <div ref={here} data-stop-labels="" aria-hidden="true">
      {boxes.map(({ stop, x, y, w, h }) => (
        <button
          key={stop}
          type="button"
          tabIndex={-1}
          data-stop-label={stop}
          aria-label={NAME[stop]}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => props.go(stop)}
          className="pointer-events-auto absolute border-0 bg-transparent p-0 hover:bg-signal-base/15"
          style={{ left: x, top: y, width: w, height: h }}
        />
      ))}
    </div>
  );
}
