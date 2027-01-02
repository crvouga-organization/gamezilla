import { DINOSAUR, dinosaurFrame } from '@platform/ui-shared/app-icon';
import { ART, ART_STYLE } from '@platform/ui-shared/artwork';
import { componentDataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createUniqueId, For } from 'solid-js';
import type { IconProps } from '../create-icon/index';
import { illustration } from './frame';

function Dinosaur(props: { shape: 'round' | 'rounded' }): JSX.Element {
  const clipId = `dinosaur-${createUniqueId()}`;
  const size = ART_STYLE.logoSize;
  return (
    <g stroke="none">
      <defs>
        <clipPath id={clipId}>
          <rect {...dinosaurFrame(props.shape)} />
        </clipPath>
      </defs>
      <rect
        width={size}
        height={size}
        rx={props.shape === 'round' ? size / 2 : ART_STYLE.tileRadius}
        fill={ART_STYLE.tile}
      />
      <g clip-path={`url(#${clipId})`}>
        <For each={DINOSAUR}>
          {(layer) => <path d={layer.d} fill={layer.fill} />}
        </For>
      </g>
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
      <Dinosaur shape="rounded" />
    </svg>
  );
}

export const GamesArt = /* @__PURE__ */ illustration('dinosaur', () => (
  <svg width="100%" height="100%" viewBox={ART_STYLE.logoViewBox}>
    <Dinosaur shape="round" />
  </svg>
));

function Leaves() {
  return (
    <g>
      <path fill={ART.brand} d="M60 137Q29 135 21 109Q45 106 60 137Z" />
      <path fill={ART.accent} d="M61 137Q40 117 50 95Q71 106 61 137Z" />
    </g>
  );
}

/** Decorative dinosaur scene for brand moments; hidden from assistive technology and sized by `size`. */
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
      <g transform="translate(63 6) scale(1.38)">
        <Dinosaur shape="round" />
      </g>
    </svg>
  );
}
