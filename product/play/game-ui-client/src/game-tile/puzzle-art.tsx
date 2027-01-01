import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

const slate = 'var(--ui-color-game-sokoban-canvas)';
const porcelain = 'var(--ui-color-game-sokoban-ink)';
const mint = 'var(--ui-color-game-sokoban-two)';
const amber = 'var(--ui-color-game-sokoban-one)';
const pine = 'var(--ui-color-game-sokoban-accent)';

function Porter(): JSX.Element {
  return (
    <g data-warehouse="porter" fill={porcelain}>
      <path d="M18 4h4v8h-4z" />
      <circle cx="20" cy="5" r="4" fill={amber} />
      <rect x="1" y="17" width="38" height="12" rx="4" fill={amber} />
      <path d="M9 31h9v5a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3zm13 0h9v5a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3z" />
      <rect x="5" y="10" width="30" height="24" rx="9" />
      <rect x="8" y="15" width="24" height="14" rx="6" fill={slate} />
      <path
        d="M15 21v3m10-3v3"
        stroke={mint}
        stroke-width="4"
        stroke-linecap="round"
      />
    </g>
  );
}

function Freight(): JSX.Element {
  return (
    <g data-warehouse="freight">
      <rect
        x="1"
        y="1"
        width="38"
        height="38"
        rx="6"
        data-frame=""
        fill={amber}
      />
      <rect
        x="6"
        y="6"
        width="28"
        height="28"
        rx="2"
        fill={slate}
        data-panel=""
        fill-opacity=".52"
      />

      <path
        data-delivered=""
        display="none"
        d="m11 20 6 6 12-13"
        fill="none"
        stroke={mint}
        stroke-width="5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />

      <path
        data-brace=""
        d="M6 6l28 28M6 34 34 6"
        stroke={pine}
        stroke-width="5"
      />
    </g>
  );
}

function Dock(): JSX.Element {
  return (
    <g data-warehouse="dock" fill={mint}>
      <circle
        cx="20"
        cy="20"
        r="13"
        fill="none"
        stroke={mint}
        stroke-width="4"
        stroke-dasharray="14.42 6"
        transform="rotate(13 20 20)"
      />
      <path d="m20 14 6 6-6 6-6-6z" />
    </g>
  );
}

export const sokobanSymbols = { Dock, Freight, Porter } as const;

export const TRAIL_PALETTE = {
  deck: 'var(--ui-color-game-light-cycles-canvas)',
  rim: 'var(--ui-color-game-light-cycles-surface)',
  riders: [
    'var(--ui-color-game-light-cycles-accent)',
    'var(--ui-color-game-light-cycles-one)',
    'var(--ui-color-game-light-cycles-two)',
    'var(--ui-color-game-light-cycles-ink)',
  ],
} as const;

type Paint = { index: 0 | 1 | 2 | 3 };

/** Solid, slash, porthole and inset square. Every occupied cell has a continuous base. */
export function TrailPattern(
  props: Paint & { id: string; scale?: number }
): JSX.Element {
  return (
    <pattern
      id={props.id}
      data-rider={props.index}
      width="1"
      height="1"
      patternUnits="userSpaceOnUse"
      patternTransform={props.scale ? `scale(${props.scale})` : undefined}
    >
      <rect width="1" height="1" fill={TRAIL_PALETTE.riders[props.index]} />
      <g fill={TRAIL_PALETTE.deck} opacity=".66">
        <Show when={props.index === 1}>
          <path d="M0 .8L.8 0H1V.2L.2 1H0ZM0 0H.2L0 .2ZM1 1H.8L1 .8Z" />
        </Show>
        <Show when={props.index === 2}>
          <circle cx=".5" cy=".5" r=".29" />
        </Show>
        <Show when={props.index === 3}>
          <path d="M.18 .18H.82V.82H.18Z M.4 .4V.6H.6V.4Z" />
        </Show>
      </g>
    </pattern>
  );
}

/** Twin skids and swept nose, in cell units facing up. Leave the cockpit clear for a seat letter. */
export function CycleHull(props: Paint): JSX.Element {
  return (
    <g
      fill={TRAIL_PALETTE.riders[props.index]}
      stroke={TRAIL_PALETTE.deck}
      stroke-linejoin="round"
    >
      <path
        stroke-width=".16"
        d="M0 -1.6L.86 -.85V-.44L1.09 -.19V1.06H.58L.36 .79H-.36L-.58 1.06H-1.09V-.19L-.86 -.44V-.85Z"
      />
      <path
        fill="none"
        stroke-width=".15"
        d="M-.46 -.77L0 -1.19L.46 -.77M-.73 .36V1M.73 .36V1"
      />
    </g>
  );
}
