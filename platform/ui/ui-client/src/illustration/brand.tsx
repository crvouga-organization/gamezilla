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

function Leaves() {
  return (
    <g>
      <path fill={ART.green} d="M63 142Q32 140 24 114Q48 111 63 142Z" />
      <path fill={ART.teal} d="M64 142Q43 122 53 100Q74 111 64 142Z" />
    </g>
  );
}

export function BrandScene(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return (
    <svg
      {...componentDataAttrs('Illustration', props.dataSet)}
      data-brand-scene=""
      data-art="dinosaur-scene"
      data-icon-family="artwork"
      aria-hidden="true"
      viewBox="0 0 264 164"
      stroke={ART_STYLE.stroke}
      stroke-width={ART_STYLE.weight}
      stroke-linejoin="round"
    >
      <g stroke-linecap="round" stroke-width={ART_STYLE.logoWeight}>
        <Leaves />
        <g transform="translate(264 0) scale(-1 1)">
          <Leaves />
        </g>
        <path stroke={ART.slate} d="M21 143H97M167 143H243" />
        <path
          fill={ART.gold}
          d="M44 39Q46 56 60 57Q46 59 44 75Q42 59 28 57Q42 56 44 39ZM200 72Q202 83 212 85Q202 86 200 98Q198 86 188 85Q198 83 200 72Z"
        />
        <circle cx="77" cy="25" r="5" fill={ART.teal} />
        <circle cx="219" cy="48" r="6" fill={ART.orange} />
      </g>
      <g transform="translate(52 -3) scale(1.6)">
        <Dinosaur />
      </g>
    </svg>
  );
}
