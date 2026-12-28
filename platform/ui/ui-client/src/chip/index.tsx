import { ariaBoolean } from '@platform/ui-shared/aria-boolean';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Toggle } from '@ui-sdk/solid/toggle';
import { Show } from 'solid-js';
import { useUiCue } from '../theme-context/index';

export const CHIP_CLASS =
  'clickable clickableTint hitTarget chip self-start flex-row items-center justify-center gap-2';

export function ChipFace(props: {
  label: JSX.Element;
  startIcon?: JSX.Element;
}) {
  return (
    <>
      <Show when={props.startIcon !== undefined}>
        <div class="box shrink-0 items-center justify-center">
          {props.startIcon}
        </div>
      </Show>
      <span class="text textLabel controlLabel text-center">{props.label}</span>
    </>
  );
}

export type ChipProps = {
  label: JSX.Element;
  selected?: boolean | undefined;
  onClick?: (() => void) | undefined;
  disabled?: boolean | undefined;
  /** Rendered before the label (sized to match the chip text). */
  startIcon?: JSX.Element | undefined;
  /** Accessible name when the visible label is shorthand (e.g. "5+0"). */
  'aria-label'?: string | undefined;
  /** ARIA role. Defaults to `button` (with `aria-pressed`); `ChipGroup` uses `radio`. */
  role?: 'button' | 'radio' | undefined;
  /**
   * `false` takes the chip out of the tab order, for a group that moves
   * focus between its chips with the arrow keys. Default `true`.
   */
  tabStop?: boolean | undefined;
  /** Keys pressed on the chip (a group's arrow-key navigation). */
  onKeyDown?: ((event: KeyboardEvent) => void) | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `Chip` -- compact tag / filter / choice element.
 *
 * A tag at least 36px tall with control corners (`skin.css` `.chip`), caption-size semibold, with a
 * 44px hit area (`.hitTarget`):
 *   - Unselected uses the overlay surface and an outline edge.
 *   - Selected is the selected tint: `tint-subtle` fill, `primary-strong` edge,
 *     `on-primary-soft` label.
 *
 * Hover / press tint from the `.clickableTint` overlay, the keyboard focus
 * ring from `.clickable`, and the disabled opacity. The state is announced,
 * never carried by color alone: a toggle chip is `aria-pressed`, a chip in a
 * single-choice `ChipGroup` is a `radio` with `aria-checked`.
 */
export function Chip(props: ChipProps): JSX.Element {
  const cue = useUiCue();
  const selected = (): boolean => props.selected === true;
  const role = (): 'button' | 'radio' => props.role ?? 'button';
  return (
    <Toggle
      class={[CHIP_CLASS, 'max-w-full']}
      {...dataAttrs({ component: 'Chip', ...props.dataSet })}
      pressed={selected()}
      role={role()}
      aria-label={props['aria-label']}
      aria-pressed={role() === 'button' ? ariaBoolean(selected()) : undefined}
      aria-checked={role() === 'radio' ? ariaBoolean(selected()) : undefined}
      tabindex={props.tabStop === false ? -1 : undefined}
      onPressedChange={() => {
        cue('pick');
        props.onClick?.();
      }}
      onKeyDown={(event) => props.onKeyDown?.(event)}
      disabled={props.disabled === true}
    >
      <ChipFace label={props.label} startIcon={props.startIcon} />
    </Toggle>
  );
}

export type ChoiceArtwork = {
  readonly solid?: boolean;
  readonly lines: string;
  readonly accent: string;
};

/** Decorative artwork shared by choice rows and compact chips. */
export function ChoiceMark(props: { art: ChoiceArtwork; compact: boolean }) {
  const size = () => (props.compact ? 26 : 40);
  return (
    <svg
      aria-hidden="true"
      data-choice-art=""
      width={size()}
      height={size()}
      viewBox="0 0 32 32"
      class="shrink-0"
    >
      <path
        d={props.art.lines}
        stroke="var(--ui-color-text)"
        fill={props.art.solid ? 'var(--ui-color-text)' : 'none'}
        stroke-linejoin="round"
        stroke-linecap="round"
        stroke-width={props.art.solid ? 0 : 2.8}
      />
      <path d={props.art.accent} fill="var(--ui-color-warning)" />
    </svg>
  );
}
