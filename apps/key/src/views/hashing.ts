import type { PassView } from "../flow";
import { wind } from "../motion";
import { sceneNow } from "../motion/scene";
import type { Pass } from "./context";

export async function whileHashing<T>(
  pass: Pass,
  view: PassView,
  work: () => Promise<T>,
): Promise<T> {
  const parts = sceneNow(view);
  const turning =
    parts === null
      ? null
      : wind(parts, {
          onStep: (count) => pass.dispatch({ type: "wind", count }),
        });
  await turning?.ready;
  try {
    return await work();
  } finally {
    turning?.stop();
    pass.dispatch({ type: "wind", count: 0 });
  }
}
