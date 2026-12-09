import type { ReactNode } from "react";

import { join } from "./classes";

export function CoffeeRing(props: {
  onWipe?: () => void;
  className?: string;
}): ReactNode {
  return (
    <svg
      data-part="ring"
      aria-hidden="true"
      viewBox="0 0 150 150"
      width={150}
      height={150}
      onClick={props.onWipe}
      className={join(
        "block shrink-0 origin-center [transform-box:fill-box]",
        props.className,
      )}
    >
      <circle
        cx={75}
        cy={75}
        r={62}
        className="fill-none stroke-state-warn/35"
        strokeWidth={7}
      />
      <circle
        cx={77}
        cy={73}
        r={58}
        className="fill-none stroke-state-warn/20"
        strokeWidth={3}
      />
      <path
        d="M20 98C30 120 60 140 96 136"
        className="fill-none stroke-state-warn/30"
        strokeWidth={10}
        strokeLinecap="round"
      />
    </svg>
  );
}
