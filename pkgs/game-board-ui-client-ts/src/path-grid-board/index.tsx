import { createBoardArrival } from '@pkgs/game-ui-client-ts/game-board-stage/board-presentation';
import {
  PATH_ART,
  pathColor,
} from '@pkgs/game-ui-client-ts/game-tile/board-art';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { cellGridStep } from '../cell-grid-board/index';
import type {
  PathGridBoardProps,
  PathGridEndpoint,
  PathGridLine,
} from '../path-grid-pointer';
import { createPathGridPointer } from '../path-grid-pointer';
import { EndpointGlyph } from './endpoint';
import {
  announceDrawingBoard,
  cellBox,
  center,
  extent,
  hexKey,
  runs,
} from './geometry';
import { createStrokeRef } from './live-stroke';
import styles from './path-grid-board.module.css';
import { LockMark, PortalMark, TerrainMarks } from './terrain';
import { TraceSurface } from './trace-surface';
import { wrappedArrowKey } from './wrap';

export type {
  PathGridBoardProps,
  PathGridEndpoint,
  PathGridLine,
  PathGridRejection,
  PathGridTone,
  PathGridTraceCancellation,
} from '../path-grid-pointer';

export { endpointLines } from './endpoint';

function createCellEndpoint(read: () => PathGridEndpoint | undefined) {
  const endpoint = createMemo(read, {
    equals: (a, b) =>
      a === b ||
      (a !== undefined &&
        b !== undefined &&
        a.cell === b.cell &&
        a.tone === b.tone &&
        a.label === b.label &&
        a.connected === b.connected &&
        a.tracing === b.tracing),
  });
  const joined = createBoardArrival(() => endpoint()?.connected === true);
  const color = createMemo(() => {
    const item = endpoint();
    return item && pathColor(item.tone);
  });
  return { endpoint, joined, color };
}

function PathCell(props: {
  board: PathGridBoardProps;
  index: number;
  endpoint: PathGridEndpoint | undefined;
  focusable: boolean;
  onFocus: () => void;
  onKey: (event: KeyboardEvent) => void;
}): JSX.Element {
  const { endpoint, joined, color } = createCellEndpoint(() => props.endpoint);
  const focusable = createMemo(() => props.focusable);
  const rejected = createMemo(() => {
    const rejection = props.board.rejected;
    return rejection?.cell === props.index
      ? String(rejection.count % 2)
      : undefined;
  });
  const label = createMemo(() => props.board.cellLabel(props.index));
  return (
    <SdkButton
      type="button"
      class={styles['cell']}
      data-cell={props.index}
      data-hole={props.board.terrain?.holes.has(props.index) ? '' : undefined}
      data-testid={`${props.board.testId}-cell-${props.index}`}
      data-tone={endpoint()?.tone}
      style={{
        ...cellBox(props.board, props.index),
        '--path-color': color(),
      }}
      data-joined={joined() || undefined}
      data-connected={String(endpoint()?.connected === true)}
      data-selected={String(props.index === props.board.selectedCell)}
      data-rejected={rejected()}
      aria-current={
        props.index === props.board.selectedCell ? 'true' : undefined
      }
      aria-label={label()}
      aria-disabled={props.board.disabled === true ? 'true' : 'false'}
      tabindex={focusable() ? 0 : -1}
      onFocus={() => props.onFocus()}
      onKeyDown={(event) => props.onKey(event)}
      onClick={(event) => {
        if (
          props.board.disabled !== true &&
          (props.board.onTraceStart === undefined || event.detail === 0)
        )
          props.board.onActivate?.(props.index);
      }}
    >
      <PortalMark board={props.board} cell={props.index} />
      <LockMark board={props.board} cell={props.index} />
      <Show when={endpoint()}>
        {(value) => <EndpointGlyph endpoint={value()} />}
      </Show>
    </SdkButton>
  );
}

function CableSegment(props: {
  line: PathGridLine;
  points: string;
}): JSX.Element {
  return (
    <Show
      when={!props.line.ghost}
      fallback={
        <polyline
          class={styles['ghost']}
          stroke={pathColor(props.line.tone)}
          data-ghost={props.line.id}
          points={props.points}
        />
      }
    >
      <polyline
        class={styles['line']}
        stroke-width={PATH_ART.width}
        data-path={props.line.id}
        data-tone={props.line.tone}
        data-connected={String(props.line.connected)}
        data-provisional={String(props.line.provisional === true)}
        points={props.points}
      />
      <Show
        when={
          props.line.provisional !== true &&
          props.line.stitch !== undefined &&
          props.points.includes(' ')
        }
      >
        <path
          class={styles['thread']}
          stroke-dasharray={PATH_ART.stitches[props.line.stitch ?? 0]}
          d={`M${props.points}`}
        />
      </Show>
    </Show>
  );
}

function NumberlinkCable(props: {
  line: PathGridLine;
  board: PathGridBoardProps;
}): JSX.Element {
  const strokeRef = createStrokeRef(props);
  const geometry = createMemo(() =>
    runs(props.board, props.line.cells, props.line.provisional)
  );
  const tip = createMemo(() => {
    const last = props.line.cells.at(-1);
    if (last === undefined || props.line.connected || props.line.ghost)
      return undefined;
    return center(props.board, last);
  });
  return (
    <g
      ref={strokeRef}
      data-tone={props.line.tone}
      data-stitch={props.line.stitch}
      style={{ '--path-color': pathColor(props.line.tone) }}
      data-provisional={String(props.line.provisional === true)}
    >
      <For each={geometry()} keyed={false}>
        {(point) => <CableSegment line={props.line} points={point()} />}
      </For>
      <Show when={tip() !== undefined}>
        <circle
          class={styles['tip']}
          data-loose-end={props.line.id}
          data-active={String(props.line.provisional === true)}
          cx={tip()?.x}
          cy={tip()?.y}
          r={props.line.provisional === true ? 26 : 18}
        />
      </Show>
    </g>
  );
}

function PathLines(props: { board: PathGridBoardProps }): JSX.Element {
  const viewBox = createMemo(() => {
    const { width, height } = extent(props.board);
    return `0 0 ${width * 100} ${height * 100}`;
  });
  return (
    <>
      <For
        keyed={(line) =>
          line.ghost === true ? `ghost:${line.id}` : `path:${line.id}`
        }
        each={props.board.lines}
      >
        {(line) => (
          <svg
            class={styles['lines']}
            data-layer="cables"
            visibility={line().reserved ? 'hidden' : undefined}
            data-live={line().provisional ? '' : undefined}
            viewBox={viewBox()}
            aria-hidden="true"
          >
            <NumberlinkCable line={line()} board={props.board} />
          </svg>
        )}
      </For>
      <svg
        class={styles['lines']}
        data-layer="terrain"
        viewBox={viewBox()}
        aria-hidden="true"
      >
        <TerrainMarks board={props.board} />
      </svg>
    </>
  );
}

const BOARD_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Enter',
  ' ',
]);

const OWNS_KEYS =
  'input, textarea, select, button, a[href], [contenteditable=""], [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="toolbar"], [role="tablist"], [role="radiogroup"], [role="slider"], [role="grid"], [tabindex]:not([tabindex="-1"])';

function unclaimed(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey)
    return false;
  if (!BOARD_KEYS.has(event.key)) return false;
  const target = event.target;
  if (!(target instanceof Element)) return true;
  const root = target.ownerDocument;
  if (target === root.body || target === root.documentElement) return true;
  return target.closest(OWNS_KEYS) === null;
}

function createBoardKeyEntry(
  board: Pick<PathGridBoardProps, 'disabled' | 'onActivate' | 'onTraceStart'>,
  host: () => HTMLElement | undefined,
  enter: () => void
): void {
  const playable = (): boolean =>
    board.disabled !== true &&
    (board.onActivate !== undefined || board.onTraceStart !== undefined);
  createEffect(playable, (enabled) => {
    const document = host()?.ownerDocument;
    if (!enabled || document === undefined) return undefined;
    const listener = (event: KeyboardEvent): void => {
      if (!unclaimed(event)) return;
      const target = event.target;
      if (target instanceof Node && host()?.contains(target) === true) return;
      event.preventDefault();
      enter();
    };
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  });
}

function boardControls(
  props: PathGridBoardProps,
  resizeFocus: (size: number) => void
) {
  let root: HTMLDivElement | undefined;
  const host = () => root;
  const pointer = createPathGridPointer(props, host);
  createEffect(
    () => [props.columns, props.rows, props.terrain?.hex] as const,
    ([columns, rows]) => {
      untrack(pointer.cancel);
      resizeFocus(columns * rows);
    }
  );
  createEffect(
    () => props.disabled,
    () => untrack(pointer.cancel)
  );
  onCleanup(pointer.cancel);
  return {
    host,
    pointer,
    focusCell(index: number) {
      root
        ?.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)
        ?.focus({ preventScroll: true });
    },
    attach(element: HTMLDivElement) {
      root = element;
    },
  };
}

function gridKey(
  props: PathGridBoardProps,
  event: KeyboardEvent,
  index: number
): number | null {
  if (!event.ctrlKey && !event.metaKey && !event.altKey) {
    if (props.terrain?.hex) {
      const diagonal = hexKey(props, index, event.key.toLowerCase());
      if (diagonal !== null) return diagonal;
    }
    const wrapped = wrappedArrowKey(props, event.key, index);
    if (wrapped !== null) return wrapped;
  }
  return cellGridStep(event, index, props);
}

function createCellKeys(
  props: PathGridBoardProps,
  controls: ReturnType<typeof boardControls>,
  marks: {
    readonly keyboard: () => void;
    readonly focus: (cell: number) => void;
  }
) {
  return (event: KeyboardEvent, index: number): void => {
    marks.keyboard();
    if (
      props.disabled !== true &&
      props.onCellKey?.(event.key, index) === true
    ) {
      event.preventDefault();
      return;
    }
    const next = gridKey(props, event, index);
    if (next === null) return;
    event.preventDefault();
    if (props.disabled !== true) props.onNavigate?.(next);
    const target = props.traceFocus?.(next) ?? next;
    marks.focus(target);
    controls.focusCell(target);
  };
}

function PathPlane(props: {
  board: PathGridBoardProps;
  cells: () => readonly number[];
  endpoints: (cell: number) => PathGridEndpoint | undefined;
  focus: () => number;
  setFocus: (cell: number) => void;
  onKey: (event: KeyboardEvent, index: number) => void;
}): JSX.Element {
  return (
    <div class={styles['plane']}>
      <PathLines board={props.board} />
      <For each={props.cells()}>
        {(index) => (
          <PathCell
            board={props.board}
            index={index}
            endpoint={props.endpoints(index)}
            focusable={props.focus() === index}
            onFocus={() => props.setFocus(index)}
            onKey={(event) => props.onKey(event, index)}
          />
        )}
      </For>
    </div>
  );
}

function createBoardIndexes(props: PathGridBoardProps) {
  const cells = createMemo(() =>
    Array.from({ length: props.columns * props.rows }, (_, index) => index)
  );
  const slots = createMemo(
    () => new Map(props.endpoints.map((endpoint, i) => [endpoint.cell, i])),
    {
      equals: (a, b) =>
        a.size === b.size && [...a].every(([cell, i]) => b.get(cell) === i),
    }
  );
  const endpoints = (cell: number) => {
    const slot = slots().get(cell);
    return slot === undefined ? undefined : props.endpoints[slot];
  };
  return { cells, endpoints };
}

function pathGridStyle(size: ReturnType<typeof extent>) {
  return {
    '--path-canvas': PATH_ART.canvas,
    '--path-grid': PATH_ART.grid,
    '--path-diameter': `${PATH_ART.diameter}%`,
    '--path-columns': size.width,
    '--path-rows': size.height,
  };
}

function createPathSurface(props: PathGridBoardProps) {
  const [focus, setFocus] = createSignal(0);
  const [input, setInput] = createSignal<'keyboard' | 'pointer'>('keyboard');
  const { cells, endpoints } = createBoardIndexes(props);
  const tracing = () =>
    props.disabled !== true && props.onTraceStart !== undefined;
  const controls = boardControls(props, (size) =>
    setFocus((cell) => (cell >= size ? 0 : cell))
  );
  createEffect(
    () => [tracing(), props.onNativeBoard] as const,
    ([enabled, native]) => {
      const board = controls.host();
      if (!enabled || !board) return undefined;
      return announceDrawingBoard(board, native);
    }
  );
  createBoardKeyEntry(props, controls.host, () => {
    setInput('keyboard');
    controls.focusCell(focus());
  });
  const key = createCellKeys(props, controls, {
    keyboard: () => setInput('keyboard'),
    focus: setFocus,
  });
  return {
    focus,
    setFocus,
    input,
    setInput,
    cells,
    endpoints,
    tracing,
    controls,
    key,
  };
}

/**
 * A fitted rectangular path surface. Rules and every interaction decision
 * belong to its consumer. Its game surface adapts across light and dark themes.
 */
export function PathGridBoard(props: PathGridBoardProps): JSX.Element {
  const hintId = createUniqueId();
  const surface = createPathSurface(props);
  const { pointer } = surface.controls;
  return (
    <TraceSurface
      board={props}
      ref={surface.controls.attach}
      class={styles['board']}
      data-game-surface="numberlink"
      role="group"
      aria-label={props.label}
      aria-describedby={
        surface.tracing() && props.traceHint
          ? [props.describedBy, hintId].filter(Boolean).join(' ')
          : props.describedBy
      }
      data-testid={props.testId}
      data-tracing={String(surface.tracing())}
      data-input={surface.input()}
      {...dataAttrs({ component: 'PathGridBoard' })}
      data-hex={props.terrain?.hex ? '' : undefined}
      data-wrap={props.terrain?.wrap}
      style={pathGridStyle(extent(props))}
      onPointerDown={(event) => {
        surface.setInput('pointer');
        pointer.down(event);
      }}
      onPointerMove={pointer.move}
      onPointerUp={pointer.up}
      onPointerCancel={pointer.lost}
      onLostPointerCapture={pointer.lost}
    >
      <Show when={surface.tracing() && props.traceHint}>
        <span hidden id={hintId}>
          {props.traceHint}
          <Show when={props.terrain?.hex}>
            {' '}
            <Trans>
              Use Q and E for upper diagonals, Z and C for lower diagonals.
            </Trans>
          </Show>
        </span>
      </Show>
      <PathPlane
        board={props}
        cells={surface.cells}
        endpoints={surface.endpoints}
        focus={surface.focus}
        setFocus={surface.setFocus}
        onKey={surface.key}
      />
    </TraceSurface>
  );
}
