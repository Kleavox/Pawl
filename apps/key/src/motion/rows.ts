import { BAR, DUR } from "@pawl/ui/motion";

import { bar, begin, calm, rotor } from "./parts";

const NOD = 3;

export interface Folding {
  onFolded?: () => void;
  pawl?: Element | null;
  after?: number;
}

function folds(
  rows: readonly HTMLElement[],
  gap: number,
  { onFolded, pawl, after = 0 }: Folding,
): Animation[] {
  if (rows.length === 0) return [];
  begin();
  const { strike, fold } = BAR.rows;
  const foldAt = after + gap * (rows.length - 1) + strike;
  const taps = pawl ? rotor(pawl) : undefined;
  const animations: Animation[] = [];
  rows.forEach((row, at) => {
    const line = row.querySelector('[data-part="strike"]');
    if (line) {
      animations.push(
        bar(
          line,
          [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
          [after + gap * at, strike],
          "out",
          { id: "strike" },
        ),
      );
    }
    if (taps)
      animations.push(taps.nod(-NOD, [after + gap * at, DUR.flick], "tap"));
  });
  const folding = rows.map((row) => {
    row.style.transformOrigin = "top";
    return bar(
      row,
      [{ transform: "scaleY(0)", opacity: 0 }],
      [foldAt, fold],
      "in",
      { id: "fold", hold: true },
    );
  });
  const lifted = new Map<HTMLElement, number>();
  for (const row of rows) {
    for (
      let next = row.nextElementSibling;
      next !== null;
      next = next.nextElementSibling
    ) {
      if (next instanceof HTMLElement && !rows.includes(next)) {
        lifted.set(next, (lifted.get(next) ?? 0) + row.offsetHeight);
      }
    }
  }
  const sliding = [...lifted].map(([sibling, height]) =>
    bar(
      sibling,
      [{ transform: `translateY(${-height}px)` }],
      [foldAt, fold],
      "in",
      { id: "slide", keep: false, hold: true },
    ),
  );
  const putBack = (): void => {
    for (const sibling of lifted.keys()) calm(sibling);
  };
  let finished = false;
  folding[0]?.addEventListener("finish", () => {
    finished = true;
    try {
      onFolded?.();
    } finally {
      putBack();
      for (const row of rows) calm(row);
    }
  });
  folding[0]?.addEventListener("cancel", () => {
    if (!finished) putBack();
  });
  return [...animations, ...folding, ...sliding];
}

export function strikeFold(row: HTMLElement, opts: Folding = {}): Animation[] {
  return folds([row], 0, opts);
}

export function strikeFoldAll(
  rows: readonly HTMLElement[],
  opts: Folding = {},
): Animation[] {
  return folds(rows, BAR.rows.gap, opts);
}
