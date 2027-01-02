import '@platform/ui-client/game-surface-tokens.css';
import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import { SdkButton } from '@platform/ui-client/button-parts';
import { dataAttrs } from '@platform/ui-shared/component-id';
import {
  PATH_ART,
  pathColor,
} from '@product/game-ui-client/game-tile/board-art';
import type { JSX } from '@solidjs/web';
import {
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
} from '../path-grid-pointer';
import { createPathGridPointer } from '../path-grid-pointer';
import { PathLines } from './cables';
import { attachCanvasStroke } from './canvas-stroke';
import { EndpointGlyph } from './endpoint';
import { announceDrawingBoard, cellBox, extent, hexKey } from './geometry';
import styles from './path-grid-board.module.css';
import { LockMark, PortalMark } from './terrain';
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

function createCellEndpoint(
  read: () => PathGridEndpoint | undefined,
  drawing: () => boolean
) {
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
  const arrivalPhase = createMemo<'empty' | 'present' | 'arrived'>(
    (previous) => {
      const current = endpoint();
      if (current?.connected === true)
        return previous === 'empty' ? 'arrived' : (previous ?? 'present');
      if (drawing() && previous !== undefined && previous !== 'empty')
        return 'present';
      return 'empty';
    }
  );
  const joined = () => arrivalPhase() === 'arrived';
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
  drawing: () => boolean;
  focusable: boolean;
  onFocus: () => void;
  onKey: (event: KeyboardEvent) => void;
}): JSX.Element {
  const { endpoint, joined, color } = createCellEndpoint(
    () => props.endpoint,
    () => props.drawing()
  );
  const focusable = createMemo(() => props.focusable);
  const rejected = createMemo(() => {
    const rejection = props.board.rejected;
    return rejection?.cell === props.index
      ? String(rejection.count % 2)
      : undefined;
  });
  const label = createMemo(() => props.board.cellLabel(props.index));
  const selected = () => props.index === props.board.selectedCell;
  return (
    <SdkButton
      type="button"
      class={styles['cell']}
      data-cell={props.index}
      data-hole={props.board.terrain?.holes.has(props.index) ? '' : undefined}
      data-testid={`${props.board.testId}-cell-${props.index}`}
      data-tone={endpoint()?.tone}
      style={{ ...cellBox(props.board, props.index), '--path-color': color() }}
      data-joined={joined() || undefined}
      data-connected={String(endpoint()?.connected === true)}
      data-selected={String(selected())}
      data-rejected={rejected()}
      aria-current={selected() ? 'true' : undefined}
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

type InteractiveBoard = Pick<
  PathGridBoardProps,
  'disabled' | 'onActivate' | 'onTraceStart'
>;

function canPlay(board: InteractiveBoard): boolean {
  return (
    board.disabled !== true &&
    (board.onActivate !== undefined || board.onTraceStart !== undefined)
  );
}

function createBoardKeyEntry(
  board: InteractiveBoard,
  host: () => HTMLElement | undefined,
  enter: () => void
): void {
  createSteadyEffect(
    () => canPlay(board),
    (enabled) => {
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
    }
  );
}

function boardControls(
  props: PathGridBoardProps,
  resizeFocus: (size: number) => void
) {
  let root: HTMLDivElement | undefined;
  const host = () => root;
  const pointer = createPathGridPointer(props, host);
  createSteadyEffect(
    () => [props.columns, props.rows, props.terrain?.hex] as const,
    ([columns, rows]) => {
      untrack(pointer.cancel);
      resizeFocus(columns * rows);
    }
  );
  createSteadyEffect(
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
  host: () => HTMLElement | undefined;
  cells: () => readonly number[];
  endpoints: (cell: number) => PathGridEndpoint | undefined;
  drawing: () => boolean;
  focus: () => number;
  setFocus: (cell: number) => void;
  onKey: (event: KeyboardEvent, index: number) => void;
}): JSX.Element {
  let canvas: HTMLCanvasElement | undefined;
  createSteadyEffect(
    () => props.board.liveStroke,
    (port) => {
      if (!port || !canvas) return undefined;
      return attachCanvasStroke(() => props.board, props.host, canvas, port);
    }
  );
  return (
    <div class={styles['plane']}>
      <PathLines board={props.board} />
      <canvas
        ref={(el) => {
          canvas = el;
        }}
        class={styles['canvas']}
        data-layer="drag-canvas"
        aria-hidden="true"
      />
      <For each={props.cells()}>
        {(index) => (
          <PathCell
            board={props.board}
            index={index}
            endpoint={props.endpoints(index)}
            drawing={props.drawing}
            focusable={props.focus() === index}
            onFocus={() => props.setFocus(index)}
            onKey={(event) => props.onKey(event, index)}
          />
        )}
      </For>
    </div>
  );
}

const MAX_PATH_GRID_CELLS = 4096;

function createBoardIndexes(props: PathGridBoardProps) {
  const cells = createMemo(() => {
    const count = props.columns * props.rows;
    assert.nonNegativeInteger(
      count,
      'path grid cell count must be a non-negative integer'
    );
    assert.inRange(
      count,
      0,
      MAX_PATH_GRID_CELLS,
      'path grid cell count exceeds bound'
    );
    return Array.from({ length: count }, (_, index) => index);
  });
  const drawing = createMemo(() =>
    props.lines.some((line) => line.provisional === true)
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
  return { cells, drawing, endpoints };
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
  const { cells, drawing, endpoints } = createBoardIndexes(props);
  const tracing = () =>
    props.disabled !== true && props.onTraceStart !== undefined;
  const controls = boardControls(props, (size) =>
    setFocus((cell) => (cell >= size ? 0 : cell))
  );
  createSteadyEffect(
    () => props.entryCell,
    (cell) => {
      if (cell === undefined) return;
      setFocus(cell);
      setInput('keyboard');
      controls.focusCell(cell);
    }
  );
  createSteadyEffect(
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
    drawing,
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
  const hasHint = () => canPlay(props) && props.traceHint;
  return (
    <TraceSurface
      board={props}
      ref={surface.controls.attach}
      class={styles['board']}
      data-game-surface="numberlink"
      role="group"
      aria-label={props.label}
      aria-describedby={
        hasHint()
          ? [props.describedBy, hintId].filter(Boolean).join(' ')
          : props.describedBy
      }
      data-testid={props.testId}
      data-tracing={String(surface.tracing())}
      data-swipe-ignore={surface.tracing() ? '' : undefined}
      data-editing={props.editing ? '' : undefined}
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
      <Show when={hasHint()}>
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
        host={surface.controls.host}
        cells={surface.cells}
        endpoints={surface.endpoints}
        drawing={surface.drawing}
        focus={surface.focus}
        setFocus={surface.setFocus}
        onKey={surface.key}
      />
    </TraceSurface>
  );
}
