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
      <path fill={ART.brand} d="M60 137Q29 135 21 109Q45 106 60 137Z" />
      <path fill={ART.accent} d="M61 137Q40 117 50 95Q71 106 61 137Z" />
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
      <g stroke-linecap="round" stroke-width={ART_STYLE.sceneWeight}>
        <Leaves />
        <g transform="translate(264 0) scale(-1 1)">
          <Leaves />
        </g>
        <path
          fill={ART.gold}
          d="M38 43Q40 58 54 60Q40 62 38 77Q36 62 22 60Q36 58 38 43ZM228 67Q230 80 242 82Q230 84 228 97Q226 84 214 82Q226 80 228 67Z"
        />
        <circle cx="64" cy="19" r="5" fill={ART.accent} />
        <circle cx="211" cy="32" r="6" fill={ART.orange} />
      </g>
      <g transform="translate(56 -3) scale(1.6)">
        <Dinosaur />
      </g>
    </svg>
  );
}
