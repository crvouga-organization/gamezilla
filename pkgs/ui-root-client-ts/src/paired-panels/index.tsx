import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, onCleanup, Show, untrack } from 'solid-js';
import { OutlineHeading } from '../heading/index';
import { createScreenSlot } from '../screen-slot';
import { SegmentedControl } from '../segmented-control/index';
import { useOptionalThemeLayout } from '../theme-context/index';
import styles from './paired-panels.module.css';

export type PairedPanelsProps<K extends string> = {
  /** The name of the pair, and of the switch that chooses between them. */
  readonly label: string;
  /** Switch identifier; the panel root uses `${testId}-panels`. */
  readonly testId: string;
  /** The two panels' keys, in reading order; the switch's segments are `${testId}-${key}`. */
  readonly keys: readonly [K, K];
  readonly labels: Readonly<Record<K, string>>;
  /** The panel shown when only one fits. */
  readonly selected: K;
  readonly onSelect: (key: K) => void;
  readonly first: JSX.Element;
  readonly second: JSX.Element;
  /**
   * Secondary panel controls that share the switch row on narrow screens
   * and sit centered beneath both panels when shown side by side.
   */
  readonly actions?: JSX.Element | undefined;
  /**
   * Each panel is named by its label above it while both show side by
   * side; behind the switch the switch alone names the panel shown, so a
   * panel never repeats the segment chosen just above it.
   */
  readonly titled?: boolean | undefined;
  /**
   * Where the switch sits while one panel shows at a time: `above` the
   * panel (the default), or `below` it, so a board that is the point of
   * the screen (a game's grid) starts a row higher and the switch, a
   * secondary view, follows it.
   */
  readonly switchPlacement?: 'above' | 'below' | undefined;
  /** Minimum container width before showing both panels side by side (`wide` requires desktop room). */
  readonly sideBySide?: 'default' | 'wide' | undefined;
};

function PanelTitle(props: {
  readonly titled: boolean | undefined;
  readonly label: string;
}): JSX.Element {
  return (
    <Show when={props.titled === true}>
      <OutlineHeading
        class={`${styles['title']} text textLabel`}
        component="PairedPanelsTitle"
      >
        {props.label}
      </OutlineHeading>
    </Show>
  );
}

const SIDE_BY_SIDE_DEFAULT_PX = 704;
const SIDE_BY_SIDE_WIDE_PX = 768;
const STACKED_ARENA_HEIGHT_PX = 928;

function hidesUnselectedPanel(
  sideBySide: PairedPanelsProps<string>['sideBySide'],
  theme: ReturnType<typeof useOptionalThemeLayout>
): boolean {
  if (theme === null) return false;
  const { width, height } = theme.layout();
  if (width <= 0) return false;
  if (sideBySide === 'wide') {
    return width < SIDE_BY_SIDE_WIDE_PX && height < STACKED_ARENA_HEIGHT_PX;
  }
  return width < SIDE_BY_SIDE_DEFAULT_PX;
}

function PanelSlot(props: {
  readonly panelKey: string;
  readonly label: string;
  readonly shown: boolean;
  readonly deferHidden: boolean;
  readonly titled: boolean | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const shouldDefer = untrack(
    () =>
      !props.shown &&
      props.deferHidden &&
      frame?.synchronizedWithPaint === true &&
      timers !== undefined
  );
  const [painted, setPainted] = createSignal(!shouldDefer);
  if (shouldDefer && timers !== undefined) {
    onCleanup(afterPaint(frame, timers, () => setPainted(true)));
  }
  const mounted = createMemo<boolean>(
    (was) => was === true || props.shown || painted()
  );
  return (
    <section
      class={styles['panel']}
      aria-label={props.label}
      data-panel={props.panelKey}
      data-shown={String(props.shown)}
    >
      <PanelTitle titled={props.titled} label={props.label} />
      <Show when={mounted()}>{props.children}</Show>
    </section>
  );
}

function PanelSwitch<K extends string>(props: {
  readonly label: string;
  readonly testId: string;
  readonly keys: readonly [K, K];
  readonly labels: Readonly<Record<K, string>>;
  readonly selected: K;
  readonly onSelect: (key: K) => void;
  readonly actions: ReturnType<typeof createScreenSlot>;
}): JSX.Element {
  return (
    <div class={styles['switch']}>
      <div class={styles['segments']}>
        <SegmentedControl
          segments={props.keys.map((key) => ({
            key,
            label: props.labels[key],
          }))}
          selected={props.selected}
          onSelect={props.onSelect}
          aria-label={props.label}
          dataSet={{ testid: props.testId }}
        />
      </div>
      <Show when={props.actions.present()}>
        <div class={styles['actions']}>{props.actions.content()}</div>
      </Show>
    </div>
  );
}

/**
 * Two related panels: side by side where both fit, one at a time with a
 * segmented switch (above the panel, or below it with `switchPlacement`)
 * where they do not. Both stay mounted either way, so switching keeps each
 * panel's state and focus.
 */
export function PairedPanels<K extends string>(
  props: PairedPanelsProps<K>
): JSX.Element {
  const shown = (index: 0 | 1): boolean => props.keys[index] === props.selected;
  const actions = createScreenSlot(() => props.actions);
  const theme = useOptionalThemeLayout();
  const deferHidden = untrack(() =>
    hidesUnselectedPanel(props.sideBySide, theme)
  );
  return (
    <div
      class={styles['frame']}
      data-testid={`${props.testId}-panels`}
      data-selected={props.selected}
      data-paired-panels="true"
      {...dataAttrs({ component: 'PairedPanels' })}
    >
      <div
        class={styles['pair']}
        data-switch-placement={props.switchPlacement ?? 'above'}
        data-side-by-side={props.sideBySide ?? 'default'}
        data-has-actions={actions.present() ? 'true' : undefined}
      >
        <PanelSwitch
          label={props.label}
          testId={props.testId}
          keys={props.keys}
          labels={props.labels}
          selected={props.selected}
          onSelect={props.onSelect}
          actions={actions}
        />
        <PanelSlot
          panelKey={props.keys[0]}
          label={props.labels[props.keys[0]]}
          shown={shown(0)}
          deferHidden={deferHidden}
          titled={props.titled}
        >
          {props.first}
        </PanelSlot>
        <PanelSlot
          panelKey={props.keys[1]}
          label={props.labels[props.keys[1]]}
          shown={shown(1)}
          deferHidden={deferHidden}
          titled={props.titled}
        >
          {props.second}
        </PanelSlot>
      </div>
    </div>
  );
}
