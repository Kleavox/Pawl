import type { ReactNode } from "react";

const TICKS = Array.from({ length: 60 }, (_, index) => index);

export function CooldownDial(props: { angle?: number }): ReactNode {
  return (
    <svg
      data-part="dial"
      aria-hidden="true"
      viewBox="0 0 56 56"
      width={56}
      height={56}
      className="block shrink-0"
    >
      <circle
        cx={28}
        cy={28}
        r={26}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={1.25}
      />
      {TICKS.map((tick) => {
        const major = tick % 5 === 0;
        return (
          <line
            key={tick}
            x1={28}
            y1={28 - (major ? 19 : 22)}
            x2={28}
            y2={3}
            transform={`rotate(${tick * 6} 28 28)`}
            className="stroke-ink-strong"
            strokeWidth={major ? 1.25 : 0.75}
          />
        );
      })}
      <g
        data-part="needle"
        style={{
          transformBox: "view-box",
          transformOrigin: "28px 28px",
          transform: `rotate(${props.angle ?? 0}deg)`,
        }}
      >
        <line
          x1={28}
          y1={28}
          x2={28}
          y2={7}
          className="stroke-signal-base"
          strokeWidth={2}
          strokeLinecap="round"
        />
      </g>
      <circle cx={28} cy={28} r={3} className="fill-ink-strong" />
    </svg>
  );
}
