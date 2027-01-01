import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { componentDataAttrs } from '@platform/ui-shared/component-id';
import { resolveColor } from '@platform/ui-shared/resolve-color';
import { iconSize } from '@platform/ui-shared/sizes';
import type { ColorTone, IconSizeToken } from '@platform/ui-shared/token-names';
import { textToneColor } from '@platform/ui-shared/tones';
import type { JSX } from '@solidjs/web';
import type { Component } from 'solid-js';
import { For, Match, Switch } from 'solid-js';
import { useThemeTokens } from '../theme-context/index';

export type IconPixels = number;

export function iconPixels(value: number): IconPixels {
  return value;
}

export type IconProps = {
  size?: IconSizeToken | IconPixels | undefined;
  tone?: ColorTone | undefined;
  bold?: boolean | undefined;
  color?: string | undefined;
  strokeWidth?: number | undefined;
  label?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
};

export type IconComponent = Component<IconProps>;

const DEFAULT_ICON_COLOR = 'var(--ui-on-icon)';
const STROKE_DEFAULT = 2.5;
const STROKE_BOLD = 3;

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

function inkOf(
  props: IconProps,
  colors: Parameters<typeof resolveColor>[1]
): string {
  if (props.color !== undefined) {
    return resolveColor(props.color, colors) ?? DEFAULT_ICON_COLOR;
  }
  if (props.tone === undefined) return DEFAULT_ICON_COLOR;
  if (props.tone === 'inherit') return 'currentColor';
  return colors[textToneColor[props.tone]];
}

export function iconEdge(size: IconProps['size']): number {
  return typeof size === 'number' ? size : iconSize[size ?? 'md'];
}

function strokeOf(width: number | undefined, bold: boolean): number {
  return width ?? (bold ? STROKE_BOLD : STROKE_DEFAULT);
}

export function createIcon(
  pathData: string,
  directional = false
): IconComponent {
  return function Icon(props: IconProps): JSX.Element {
    const tokens = useThemeTokens();
    const color = (): string => inkOf(props, tokens.colors);
    const edge = (): number => iconEdge(props.size);
    return (
      <span
        class="box inline-flex items-center justify-center shrink-0"
        data-icon-family="system"
        data-directional={directional ? 'true' : undefined}
        role={props.label === undefined ? undefined : 'img'}
        aria-label={props.label}
        aria-hidden={props.label === undefined ? 'true' : undefined}
        {...componentDataAttrs('Icon', props.dataSet)}
      >
        <svg
          xmlns={SVG_NAMESPACE}
          width={edge()}
          height={edge()}
          viewBox="0 0 20 20"
          fill={color()}
          stroke={color()}
          stroke-linejoin="round"
          stroke-linecap="round"
          stroke-width={
            Math.max(0, strokeOf(props.strokeWidth, props.bold === true) - 1) /
            2
          }
          aria-hidden="true"
        >
          <path d={pathData} />
        </svg>
      </span>
    );
  };
}

type FinishStopRole = 'tone' | 'lit' | 'shade';

type FinishStop = {
  readonly at: number;
  readonly role: FinishStopRole;
  readonly color?: string | undefined;
  readonly opacity?: number | undefined;
};

type SvgFinishShape =
  | { readonly kind: 'linear'; readonly x2: string; readonly y2: string }
  | {
      readonly kind: 'radial';
      readonly cx: string;
      readonly cy: string;
      readonly r: string;
    };

export type SvgFinishProps = {
  readonly id: string;
  readonly tone: string;
  readonly shape: SvgFinishShape;
  readonly stops: readonly FinishStop[];
};

const WEIGHT = {
  lit: 'var(--ui-lighting-crown)',
  shade: 'var(--ui-lighting-shade)',
} as const;

function stopStyle(stop: FinishStop, tone: string): JSX.CSSProperties {
  if (stop.role === 'tone' || stop.color === undefined) {
    return { 'stop-color': tone };
  }
  const weight = WEIGHT[stop.role];
  return {
    'stop-color': `color-mix(in srgb, ${stop.color} calc(${weight} * 100%), ${tone})`,
    ...(stop.opacity === undefined
      ? {}
      : { 'stop-opacity': `calc(${stop.opacity} * ${weight})` }),
  };
}

/**
 * `SvgFinish` -- the gradient a drawn shape takes its depth from. A `tone`
 * stop is the shape's own color; `lit` and `shade` stops are weighted by the
 * theme's `--ui-lighting-crown` and `--ui-lighting-shade`, so a flat theme
 * draws the plain tone and a skeuomorphic one adds the light.
 *
 * @example
 * ```tsx
 * <SvgFinish id="disc" tone="var(--ui-color-tint)" shape={{ kind: 'radial', cx: '35%', cy: '30%', r: '70%' }} stops={[{ at: 0, role: 'lit', color: 'white' }, { at: 1, role: 'tone' }]} />
 * ```
 */
export function SvgFinish(props: SvgFinishProps): JSX.Element {
  const body = () => (
    <For each={props.stops}>
      {(stop) => (
        <stop offset={String(stop.at)} style={stopStyle(stop, props.tone)} />
      )}
    </For>
  );
  const linear = () => {
    const shape = props.shape;
    return shape.kind === 'linear' ? shape : undefined;
  };
  const radial = () => {
    const shape = props.shape;
    return shape.kind === 'radial' ? shape : undefined;
  };
  return (
    <Switch>
      <Match when={linear()} keyed>
        {(shape) => (
          <linearGradient id={props.id} x2={shape.x2} y2={shape.y2}>
            {body()}
          </linearGradient>
        )}
      </Match>
      <Match when={radial()} keyed>
        {(shape) => (
          <radialGradient id={props.id} cx={shape.cx} cy={shape.cy} r={shape.r}>
            {body()}
          </radialGradient>
        )}
      </Match>
    </Switch>
  );
}

export const HouseIcon = /* @__PURE__ */ createIcon(
  'M9 2.39a1.5 1.5 0 0 1 2 0l5.5 4.94c.32.28.5.69.5 1.12v7.05c0 .83-.67 1.5-1.5 1.5H13a1.5 1.5 0 0 1-1.5-1.5V12a.5.5 0 0 0-.5-.5H9a.5.5 0 0 0-.5.5v3.5c0 .83-.67 1.5-1.5 1.5H4.5A1.5 1.5 0 0 1 3 15.5V8.45c0-.43.18-.84.5-1.12zm1.33.74a.5.5 0 0 0-.66 0l-5.5 4.94a.5.5 0 0 0-.17.38v7.05c0 .28.22.5.5.5H7a.5.5 0 0 0 .5-.5V12c0-.83.67-1.5 1.5-1.5h2c.83 0 1.5.67 1.5 1.5v3.5c0 .28.22.5.5.5h2.5a.5.5 0 0 0 .5-.5V8.45a.5.5 0 0 0-.17-.38z'
);
export const UserIcon = /* @__PURE__ */ createIcon(
  'M10 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8M7 6a3 3 0 1 1 6 0 3 3 0 0 1-6 0m-2 5a2 2 0 0 0-2 2c0 1.7.83 2.97 2.13 3.8A9 9 0 0 0 10 18c1.85 0 3.58-.39 4.87-1.2A4.4 4.4 0 0 0 17 13a2 2 0 0 0-2-2zm-1 2a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1c0 1.3-.62 2.28-1.67 2.95A8 8 0 0 1 10 17a8 8 0 0 1-4.33-1.05A3.4 3.4 0 0 1 4 13'
);
export const PlusIcon = /* @__PURE__ */ createIcon(
  'M10 2.5c.28 0 .5.22.5.5v6.5H17a.5.5 0 0 1 0 1h-6.5V17a.5.5 0 0 1-1 0v-6.5H3a.5.5 0 0 1 0-1h6.5V3c0-.28.22-.5.5-.5'
);
export const ChevronRightIcon = /* @__PURE__ */ createIcon(
  'M7.65 4.15c.2-.2.5-.2.7 0l5.49 5.46c.21.22.21.57 0 .78l-5.49 5.47a.5.5 0 0 1-.7-.71L12.8 10 7.65 4.85a.5.5 0 0 1 0-.7',
  true
);
export const ChevronLeftIcon = /* @__PURE__ */ createIcon(
  'M12.35 15.85a.5.5 0 0 1-.7 0L6.16 10.4a.55.55 0 0 1 0-.78l5.49-5.46a.5.5 0 1 1 .7.7L7.2 10l5.16 5.15c.2.2.2.5 0 .7',
  true
);
export const ClockIcon = /* @__PURE__ */ createIcon(
  'M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16m0 1a7 7 0 1 0 0 14 7 7 0 0 0 0-14m-.5 2a.5.5 0 0 1 .5.41V10h2.5a.5.5 0 0 1 .09 1H9.5a.5.5 0 0 1-.5-.41V5.5c0-.28.22-.5.5-.5'
);
export const EllipsisIcon = /* @__PURE__ */ createIcon(
  'M6.25 10a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0m5 0a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0M15 11.25a1.25 1.25 0 1 0 0-2.5 1.25 1.25 0 0 0 0 2.5'
);
export const MenuIcon = /* @__PURE__ */ createIcon(
  'M2 4.5c0-.28.22-.5.5-.5h15a.5.5 0 0 1 0 1h-15a.5.5 0 0 1-.5-.5m0 5c0-.28.22-.5.5-.5h15a.5.5 0 0 1 0 1h-15a.5.5 0 0 1-.5-.5m.5 4.5a.5.5 0 0 0 0 1h15a.5.5 0 0 0 0-1z'
);
export const CircleAlertIcon = /* @__PURE__ */ createIcon(
  'M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16m0 1a7 7 0 1 0 0 14 7 7 0 0 0 0-14m0 9.5a.75.75 0 1 1 0 1.5.75.75 0 0 1 0-1.5M10 6a.5.5 0 0 1 .5.41V11a.5.5 0 0 1-1 .09V6.5c0-.28.22-.5.5-.5'
);
export const TriangleAlertIcon = /* @__PURE__ */ createIcon(
  'M7.37 3.56a3 3 0 0 1 5.26 0l5.5 10A3 3 0 0 1 15.5 18h-11a3 3 0 0 1-2.63-4.44zm4.38.48a2 2 0 0 0-3.5 0l-5.5 10A2 2 0 0 0 4.5 17h11a2 2 0 0 0 1.75-2.96zM10 12.75a.75.75 0 1 1 0 1.5.75.75 0 0 1 0-1.5m0-6.25c.28 0 .5.22.5.5v4a.5.5 0 0 1-1 0V7c0-.28.22-.5.5-.5'
);
export const CircleCheckIcon = /* @__PURE__ */ createIcon(
  'M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16m0 1a7 7 0 1 0 0 14 7 7 0 0 0 0-14m3.36 4.65c.17.17.2.44.06.63l-.06.07-4 4a.5.5 0 0 1-.64.07l-.07-.06-2-2a.5.5 0 0 1 .63-.77l.07.06L9 11.3l3.65-3.65c.2-.2.51-.2.7 0'
);
export const XIcon = /* @__PURE__ */ createIcon(
  'm4.09 4.22.06-.07a.5.5 0 0 1 .63-.06l.07.06L10 9.29l5.15-5.14a.5.5 0 0 1 .63-.06l.07.06c.18.17.2.44.06.63l-.06.07L10.71 10l5.14 5.15c.18.17.2.44.06.63l-.06.07a.5.5 0 0 1-.63.06l-.07-.06L10 10.71l-5.15 5.14a.5.5 0 0 1-.63.06l-.07-.06a.5.5 0 0 1-.06-.63l.06-.07L9.29 10 4.15 4.85a.5.5 0 0 1-.06-.63l.06-.07z'
);
export const ShuffleIcon = /* @__PURE__ */ createIcon(
  'M15.85 4.15a.5.5 0 0 0-.7.7L16.3 6c-3.33.07-5.29 1.9-7.1 3.6l-.04.03C7.28 11.4 5.53 13 2.5 13a.5.5 0 0 0 0 1c3.45 0 5.45-1.87 7.3-3.6l.04-.03C11.68 8.65 13.4 7.07 16.3 7l-1.14 1.15a.5.5 0 0 0 .7.7l2-2a.5.5 0 0 0 0-.7zM2.5 6c2.81 0 4.66 1.24 6.26 2.64l-.28.26-.46.43C6.52 8.03 4.92 7 2.5 7a.5.5 0 0 1 0-1m13.8 8c-2.7-.06-4.5-1.28-6.06-2.64l.28-.26.46-.43c1.46 1.27 3 2.27 5.31 2.33l-1.14-1.15a.5.5 0 0 1 .7-.7l2 2c.2.2.2.5 0 .7l-2 2a.5.5 0 0 1-.7-.7z'
);
export const InfoIcon = /* @__PURE__ */ createIcon(
  'M10.5 8.91a.5.5 0 0 0-1 .09v4.6a.5.5 0 0 0 1-.1V8.91m.3-2.16a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0M18 10a8 8 0 1 0-16 0 8 8 0 0 0 16 0M3 10a7 7 0 1 1 14 0 7 7 0 0 1-14 0'
);
export const KeyRoundIcon = /* @__PURE__ */ createIcon(
  'M15 6a1 1 0 1 1-2 0 1 1 0 0 1 2 0m-2.5-4a5.45 5.45 0 0 0-5.38 6.67q.08.42-.14.64l-4.54 4.54A1.5 1.5 0 0 0 2 14.91v1.59c0 .83.67 1.5 1.5 1.5h2c.83 0 1.5-.67 1.5-1.5V16h1a1 1 0 0 0 1-1v-1h1a1 1 0 0 0 1-1v-.18q.75.19 1.5.18c3.08 0 5.5-2.42 5.5-5.5S15.58 2 12.5 2M8 7.5C8 4.98 9.98 3 12.5 3S17 4.98 17 7.5 15.02 12 12.5 12q-1 .01-1.78-.35a.5.5 0 0 0-.72.45v.9H9a1 1 0 0 0-1 1v1H7a1 1 0 0 0-1 1v.5a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1-.5-.5v-1.59a.5.5 0 0 1 .15-.35l4.54-4.54c.43-.43.52-1.04.4-1.56Q8 8 8 7.5'
);
export const SmartphoneIcon = /* @__PURE__ */ createIcon(
  'M9 14a.5.5 0 0 0 0 1h2a.5.5 0 0 0 0-1zM7 2a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h6a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM6 4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z'
);
export const RefreshCwIcon = /* @__PURE__ */ createIcon(
  'M11.41 3.64a.5.5 0 0 0 0-.71L9.3.8a.5.5 0 0 0-.7.7l1 1a7.5 7.5 0 0 0-4.08 13.5.5.5 0 0 0 .6-.8A6.5 6.5 0 0 1 10.14 3.5L8.59 5.04a.5.5 0 0 0 .7.7zM8.6 16.36a.5.5 0 0 0 0 .71l2.12 2.12a.5.5 0 0 0 .7-.7l-1-1a7.5 7.5 0 0 0 4.07-13.5.5.5 0 1 0-.59.8q.37.28.7.61a6.5 6.5 0 0 1-4.73 11.1l1.55-1.55a.5.5 0 1 0-.7-.7z'
);
export const WifiOffIcon = /* @__PURE__ */ createIcon(
  'M2.85 2.15a.5.5 0 1 0-.7.7l3.03 3.03a10 10 0 0 0-3.06 2.86.5.5 0 0 0 .82.57q.48-.68 1-1.22.91-.9 1.97-1.47l1.44 1.43A6.4 6.4 0 0 0 4.28 11a.5.5 0 1 0 .9.45A5.4 5.4 0 0 1 8.1 8.82l1.86 1.85a4 4 0 0 0-3.63 2.43.5.5 0 0 0 .92.4q.24-.54.63-.94c.9-.9 2.2-1.11 3.3-.66l1.65 1.65a.5.5 0 0 0 .2.2l4.1 4.1a.5.5 0 0 0 .71-.7zM9.6 7.48l1.02 1.02a5.4 5.4 0 0 1 4.28 2.97.5.5 0 0 0 .9-.46A6.43 6.43 0 0 0 9.6 7.48M7.14 5.01l.8.81a8.6 8.6 0 0 1 9.2 3.5.5.5 0 0 0 .83-.57A9.61 9.61 0 0 0 7.14 5.02m3.82 8.78a1.3 1.3 0 1 1-1.83 1.83 1.3 1.3 0 0 1 1.83-1.83'
);
export const LockIcon = /* @__PURE__ */ createIcon(
  'M10 1a4 4 0 0 1 4 4v2.05a2.5 2.5 0 0 1 2 2.45v6a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 4 15.5v-6c0-1.2.86-2.22 2-2.45V5a4 4 0 0 1 4-4M6.5 8C5.67 8 5 8.67 5 9.5v6c0 .83.67 1.5 1.5 1.5h7c.83 0 1.5-.67 1.5-1.5v-6c0-.83-.67-1.5-1.5-1.5zm3.5 3.5a1 1 0 1 1 0 2 1 1 0 0 1 0-2M10 2a3 3 0 0 0-3 3v2h6V5a3 3 0 0 0-3-3'
);
export const ArrowUpRightIcon = /* @__PURE__ */ createIcon(
  'M8.5 4a.5.5 0 1 1 0-1h8c.28 0 .5.22.5.5v8a.5.5 0 0 1-1 0V4.7L3.85 16.86a.5.5 0 0 1-.7-.7L15.29 4z'
);
export const BellIcon = /* @__PURE__ */ createIcon(
  'M10 2a5.9 5.9 0 0 1 5.98 5.36l.02.22v3.82l.92 2.22.06.17.01.08.01.13a1 1 0 0 1-.75.97l-.11.02L16 15h-3.5v.17a2.5 2.5 0 0 1-5 0V15H4l-.26-.03-.13-.04a1 1 0 0 1-.6-1.05l.02-.13.05-.13L4 11.4V7.57A5.9 5.9 0 0 1 10 2m1.5 13h-3v.15a1.5 1.5 0 0 0 1.36 1.34l.14.01c.78 0 1.42-.6 1.5-1.36zM10 3a4.9 4.9 0 0 0-4.98 4.38L5 7.6v3.9l-.04.2L4 14h12l-.96-2.3-.04-.2V7.61A4.9 4.9 0 0 0 10 3'
);
