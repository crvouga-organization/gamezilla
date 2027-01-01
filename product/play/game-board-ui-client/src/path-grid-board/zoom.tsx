import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { IconButton } from '@platform/ui-client/icon-button';
import {
  CheckIcon,
  LayoutGridIcon,
  Maximize2Icon,
  XIcon,
} from '@platform/ui-client/icons';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  Show,
  untrack,
} from 'solid-js';
import type { PathAttempt } from '../paths';
import styles from './zoom.module.css';

export function createPathZoom(attempt: Accessor<PathAttempt | undefined>) {
  type Draft = PathAttempt['state']['paths'][number];
  const [view, setView] = createSignal<'fit' | 'enlarged' | Draft>('fit');
  const offered = createMemo(() => {
    const game = attempt();
    if (!game?.tapPath) return false;
    return Math.max(game.definition.width, game.definition.height) >= 10;
  });
  const enlarged = () => offered() && view() === 'enlarged';
  const paused = () =>
    typeof view() === 'object' && view() === attempt()?.tapPath?.();
  const tapping = () => enlarged() || paused();
  const path = () => (tapping() ? attempt()?.tapPath?.() : null);
  const toggle = () => setView(enlarged() ? (path() ?? 'fit') : 'enlarged');
  const activate = (index: number) => {
    const game = attempt();
    if (!game || game.disabled) return;
    if (paused()) toggle();
    else if (!path()) game.begin(index);
    else if (index === game.tip(-1)) game.finish();
    else game.extend(index);
  };
  return {
    offered,
    enlarged,
    attempt,
    path,
    activate,
    toggle,
    paused,
    tapping,
  };
}

type Zoom = ReturnType<typeof createPathZoom>;

function firstOpenCell(game: PathAttempt) {
  const { pairs, width } = game.definition;
  const first =
    pairs.find((pair) => !game.joined.includes(pair.id)) ?? pairs[0];
  if (!first) return 0;
  const start = first.endpoints[0];
  return game.tip(start.x + start.y * width);
}

function PathActions(props: { zoom: Zoom }) {
  const { t } = useLingui();
  const game = () => props.zoom.attempt();
  const path = () => props.zoom.path();
  const label = () => {
    const route = path();
    const head = route?.cells.at(-1);
    if (!route || !head) return t`Tap a number to start`;
    const pair = game()?.definition.pairs.find(
      (p) => p.id === route.pairId
    )?.label;
    const cell = String.fromCharCode(65 + head.x) + String(head.y + 1);
    return props.zoom.paused()
      ? t`Pair ${pair} paused at ${cell}`
      : t`Pair ${pair} · ${cell}`;
  };
  return (
    <div class={styles['tools']}>
      <Show when={props.zoom.tapping()}>
        <span role="status" aria-atomic="true" class={styles['label']}>
          {label()}
        </span>
        <Show when={path()}>
          <IconButton
            label={t`Cancel path`}
            size="md"
            onClick={() => game()?.cancel()}
          >
            <XIcon />
          </IconButton>
          <IconButton
            label={t`Finish path`}
            size="md"
            disabled={(path()?.cells.length ?? 0) < 2 || game()?.disabled}
            onClick={() => game()?.finish()}
          >
            <CheckIcon />
          </IconButton>
        </Show>
      </Show>
      <IconButton
        label={
          props.zoom.enlarged()
            ? t`Show whole board`
            : props.zoom.paused()
              ? t`Resume path`
              : t`Enlarge board to draw with taps`
        }
        size="md"
        onClick={props.zoom.toggle}
        aria-pressed={props.zoom.enlarged()}
      >
        <Show when={props.zoom.enlarged()} fallback={<Maximize2Icon />}>
          <LayoutGridIcon />
        </Show>
      </IconButton>
    </div>
  );
}

/** Wraps a zoomable path board and centers its first open cell when enlarged. Without zoom, renders the board directly. */
export function PathWorkspace(props: { zoom: Zoom; children: JSX.Element }) {
  let viewport: HTMLDivElement | undefined;
  createSteadyEffect(
    () => props.zoom.enlarged(),
    (active) => {
      const game = untrack(props.zoom.attempt);
      if (!game || !active) return;
      const cell = untrack(() => firstOpenCell(game));
      viewport
        ?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)
        ?.scrollIntoView({ block: 'center', inline: 'center' });
    }
  );
  return (
    <Show when={props.zoom.offered()} fallback={props.children}>
      <div
        class={styles['workspace']}
        data-enlarged={props.zoom.enlarged() ? '' : undefined}
        data-paused={props.zoom.paused() ? '' : undefined}
      >
        <PathActions zoom={props.zoom} />
        <div
          class={styles['viewport']}
          ref={viewport}
          onFocusIn={(event) => {
            if (props.zoom.enlarged() && event.target instanceof HTMLElement)
              event.target.scrollIntoView({
                block: 'nearest',
                inline: 'nearest',
              });
          }}
        >
          {props.children}
        </div>
      </div>
    </Show>
  );
}
