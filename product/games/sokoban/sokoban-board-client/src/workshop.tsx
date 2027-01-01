import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { IconButton } from '@platform/ui-client/icon-button';
import { ChevronLeftIcon, ChevronRightIcon } from '@platform/ui-client/icons';
import { observeElementResize } from '@platform/ui-client/observe-element-resize';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import styles from './warehouse.module.css';
import canvas from './workshop.module.css';

/** Paints the builder's grid and palette as the warehouse being played. */
export function WarehouseWorkshop(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <div class={styles['workshop']} data-workshop="">
      {props.children}
    </div>
  );
}

function revealSquare(view: HTMLElement) {
  const focused = view.querySelector('[data-cell]:focus');
  if (!focused) return;
  const square = focused.getBoundingClientRect();
  const frame = view.getBoundingClientRect();
  if (square.right > frame.right)
    view.scrollLeft += Math.ceil(square.right - frame.right);
  else if (square.left < frame.left)
    view.scrollLeft -= Math.ceil(frame.left - square.left);
}

function visibleColumns(view: HTMLElement, count: number) {
  const width = view.scrollWidth;
  if (!view.clientWidth || width <= view.clientWidth || !count)
    return undefined;
  assert.positiveInteger(width, 'editor width must be positive');
  const left = Math.max(0, Math.min(view.scrollLeft, width - view.clientWidth));
  const first = Math.ceil((left * count) / width);
  const end = Math.floor(((left + view.clientWidth) * count) / width);
  return { first, last: end - 1 };
}

function createColumnWindow(count: () => number) {
  const [viewport, ref] = createSignal<HTMLDivElement>();
  const [range, setRange] = createSignal<{ first: number; last: number }>();
  createSteadyEffect(
    () => [viewport(), count()] as const,
    ([view, columns]) => {
      if (!view) return undefined;
      const refresh = () => {
        revealSquare(view);
        setRange(visibleColumns(view, columns));
      };
      refresh();
      return observeElementResize(view, refresh);
    }
  );
  function pan(direction: number) {
    const view = viewport();
    if (!view) return;
    const columns = count();
    assert.positiveInteger(columns, 'editor needs at least one column');
    const step = view.clientWidth - view.scrollWidth / columns;
    view.scrollLeft += direction * step;
  }
  return {
    ref,
    range,
    pan,
    measure: (view: HTMLElement) => setRange(visibleColumns(view, count())),
  };
}

type Plan = {
  columns: readonly string[];
  rows: readonly string[];
  children: JSX.Element;
};

export function WarehouseCanvas(props: Plan) {
  const { t } = useLingui();
  const view = createColumnWindow(() => props.columns.length);
  return (
    <div class={canvas['draft']} style={{ '--columns': props.columns.length }}>
      <Show when={view.range()}>
        {(range) => (
          <div class={canvas['pan']}>
            <IconButton
              label={t`Show previous columns`}
              size="md"
              disabled={range().first === 0}
              onClick={() => view.pan(-1)}
            >
              <ChevronLeftIcon />
            </IconButton>
            <span>{t`Columns ${props.columns[range().first]}–${props.columns[range().last]}`}</span>
            <IconButton
              label={t`Show next columns`}
              size="md"
              disabled={range().last === props.columns.length - 1}
              onClick={() => view.pan(1)}
            >
              <ChevronRightIcon />
            </IconButton>
          </div>
        )}
      </Show>
      <div class={canvas['rows']} aria-hidden="true">
        <For each={props.rows}>{(label) => <span>{label}</span>}</For>
      </div>
      <div
        class={canvas['viewport']}
        ref={view.ref}
        onFocusIn={(event) => revealSquare(event.currentTarget)}
        onScroll={(event) => view.measure(event.currentTarget)}
      >
        <div class={canvas['columns']} aria-hidden="true">
          <For each={props.columns}>{(label) => <span>{label}</span>}</For>
        </div>
        {props.children}
      </div>
    </div>
  );
}
