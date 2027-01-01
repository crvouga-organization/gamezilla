import { DINOSAUR } from '@platform/ui-shared/app-icon';
import { ART, ART_STYLE } from '@platform/ui-shared/artwork';
import { componentDataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import type { IconProps } from '../create-icon/index';
import { illustration } from './frame';

function Dinosaur(): JSX.Element {
  return (
    <g stroke-linejoin="round" stroke-width={ART_STYLE.logoWeight}>
      <For each={DINOSAUR}>
        {(layer) => (
          <path
            d={layer.d}
            fill={layer.fill}
            stroke={layer.detail ? 'none' : ART_STYLE.stroke}
          />
        )}
      </For>
    </g>
  );
}

/** Draws the square product logo at the requested size in pixels. */
export function ProductMark(props: { size: number }): JSX.Element {
  return (
    <svg
      width={props.size}
      height={props.size}
      viewBox={ART_STYLE.logoViewBox}
      aria-hidden="true"
    >
      <rect
        width="100%"
        height="100%"
        rx={ART_STYLE.tileRadius}
        fill={ART_STYLE.tile}
      />
      <Dinosaur />
    </svg>
  );
}

export const GamesArt = /* @__PURE__ */ illustration('dinosaur', () => (
  <g transform="translate(-1 -1) scale(.5)">
    <Dinosaur />
  </g>
));

function Pawn(props: { x: number; color: string }): JSX.Element {
  return (
    <g transform={`translate(${props.x} 82)`} fill={props.color}>
      <path d="M-13 39Q-13 36-10 33Q-6 27-6 20H6Q6 27 10 33Q13 36 13 39Z" />
      <rect x="-15" y="38" width="30" height="7" rx="3" />
      <rect x="-10" y="16" width="20" height="6" rx="3" />
      <circle cy="9" r="10" />
    </g>
  );
}

/** Decorative game table for menus. The surrounding control supplies its accessible name. */
export function GameTableArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return (
    <svg
      {...componentDataAttrs('Illustration', props.dataSet)}
      data-game-table=""
      data-art="tabletop"
      data-icon-family="artwork"
      aria-hidden="true"
      viewBox="0 0 264 164"
      stroke={ART_STYLE.stroke}
      stroke-width={ART_STYLE.weight}
      stroke-linejoin="round"
    >
      <path
        fill={ART.pine}
        d="M7 114H257V122Q257 126 250 128L141 161Q132 164 123 161L14 128Q7 126 7 122Z"
      />
      <path
        fill={ART.gold}
        d="M14 109L124 75Q132 73 140 75L250 109Q264 114 250 119L140 153Q132 156 124 153L14 119Q0 114 14 109Z"
      />
      <g transform="matrix(19 6 -19 6 132 78)" stroke="none">
        <path fill={ART.ivory} d="M0 0H6V6H0Z" />
        <path
          fill={ART.pine}
          d="M1 0h1v1H1ZM3 0h1v1H3ZM5 0h1v1H5ZM0 1h1v1H0ZM2 1h1v1H2ZM4 1h1v1H4ZM1 2h1v1H1ZM3 2h1v1H3ZM5 2h1v1H5ZM0 3h1v1H0ZM2 3h1v1H2ZM4 3h1v1H4ZM1 4h1v1H1ZM3 4h1v1H3ZM5 4h1v1H5ZM0 5h1v1H0ZM2 5h1v1H2ZM4 5h1v1H4Z"
        />
      </g>
      <Pawn x={62} color={ART.red} />
      <Pawn x={202} color={ART.teal} />
      <g transform="translate(72 0) scale(1.25)">
        <Dinosaur />
      </g>
    </svg>
  );
}
