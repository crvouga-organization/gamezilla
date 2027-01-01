import { assert } from '@platform/assert-shared/singleton';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { IconButton } from '@platform/ui-client/icon-button';
import { LayoutGridIcon, Maximize2Icon } from '@platform/ui-client/icons';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import styles from './warehouse.module.css';

export type Target = {
  index: number;
  label: string;
  kind: 'actor' | 'walk' | 'push' | 'join';
};

export function WarehouseCamera(props: {
  adjustable: boolean;
  close: boolean;
  toggle: () => void;
  counts: JSX.Element;
  children: JSX.Element;
}) {
  const { t } = useLingui();
  return (
    <div
      class={styles['camera']}
      data-adjustable={props.adjustable ? '' : undefined}
    >
      <Show when={props.adjustable}>
        <div class={styles['cameraTools']}>
          <Show when={props.close}>{props.counts}</Show>
          <IconButton
            label={
              props.close ? t`Fit warehouse to screen` : t`Zoom in on worker`
            }
            size="md"
            cue="none"
            aria-pressed={props.close}
            onClick={props.toggle}
          >
            <Show when={props.close} fallback={<Maximize2Icon />}>
              <LayoutGridIcon />
            </Show>
          </IconButton>
        </div>
      </Show>
      <div class={styles['cameraView']}>{props.children}</div>
    </div>
  );
}

function squareStyle(
  target: Target | undefined,
  actor: Target | undefined,
  columns: number
): JSX.CSSProperties {
  assert.positiveInteger(columns, 'warehouse targets columns must be positive');
  const column = (target?.index ?? 0) % columns;
  const row = Math.floor((target?.index ?? 0) / columns);
  const from = actor ?? target;
  return {
    '--column': String(column),
    '--row': String(row),
    '--out-x': String(Math.sign(column - ((from?.index ?? 0) % columns))),
    '--out-y': String(
      Math.sign(row - Math.floor((from?.index ?? 0) / columns))
    ),
  };
}

/** Keyboard and pointer targets for the worker and the squares beside them, each at least a touch target wide even when the squares are smaller. */
export function WarehouseTargets(props: {
  columns: number;
  rows: number;
  targets: readonly Target[];
  tap: (index: number) => void;
}) {
  const robotSlots = 2;
  const neighborSlots = 4;
  const slotCount = robotSlots + neighborSlots;
  assert.inRange(slotCount, 1, 16, 'warehouse target slots must be bounded');
  const slots = Array.from(
    { length: slotCount },
    (_, index) => () => props.targets[index]
  );
  return (
    <div data-board-layer="targets" class={styles['targets']}>
      <For each={slots}>
        {(target) => (
          <button
            type="button"
            aria-label={target()?.label}
            aria-hidden={target() ? 'false' : 'true'}
            tabindex={target() ? 0 : -1}
            data-target={target()?.kind}
            data-square={target()?.index}
            class={styles['target']}
            style={squareStyle(
              target(),
              props.targets.find((each) => each.kind === 'actor'),
              props.columns
            )}
            onClick={(event) => {
              const action = target();
              if (action && event.detail === 0) props.tap(action.index);
            }}
          />
        )}
      </For>
    </div>
  );
}

/** The crate and goal counts beside the board, readable by tests from its data attributes. */
export function WarehouseChip(props: {
  children: JSX.Element;
  testId: string;
  crates: number;
  goals: number;
}): JSX.Element {
  return (
    <p
      class={`text textCaption ${styles['chip']}`}
      data-testid={props.testId}
      data-crates={String(props.crates)}
      data-goals={String(props.goals)}
    >
      {props.children}
    </p>
  );
}
