import { bindElementTargets } from '@platform/ui-client/element-targets';
import { LoadingState } from '@platform/ui-client/loading-state';
import { createMeasure } from '@platform/ui-client/measure';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show } from 'solid-js';
import styles from '../game-board-stage/game-board-stage.module.css';

export type PointerHandlers = {
  readonly onPointerDown?: ((event: PointerEvent) => void) | undefined;
  readonly onPointerUp?: ((event: PointerEvent) => void) | undefined;
  readonly onPointerCancel?: (() => void) | undefined;
};

type BoardFitHeight = 'fill' | 'bounded';

export type BoardFitProps = {
  /** The board, given the side of the largest square that fits (px). */
  children: (size: Accessor<number>) => JSX.Element;
  /** Drawn over the square. */
  overlay?: JSX.Element | undefined;
  /** Follows the frame inside the same box (a move list, a timeline). */
  footer?: JSX.Element | undefined;
  /** Default `fill`. */
  height?: BoardFitHeight | undefined;
  pointer?: PointerHandlers | undefined;
  /** Rendered as `data-testid` on the measured frame. */
  testId?: string | undefined;
  /** DOM `data-*` identifiers on the outer box. */
  dataSet?: ComponentDataSet | undefined;
};

function boardFitSize(width: number, height: number): number {
  return Math.max(0, Math.floor(Math.min(width, height)));
}

/**
 * `BoardFit` -- a square game board sized to the room it is given.
 *
 * The frame claims the space its parent leaves (`fill`, the board well of a
 * `PuzzleScreen`), or a capped height when it sits in a scroller (`bounded`,
 * a review under an `EmbeddedScreen`). It measures itself and hands the
 * largest square that fits, in whole CSS px, to `children`: a board that
 * draws on a canvas or lays out its own cells needs the number, not a class.
 * Nothing renders until the frame has a size.
 *
 * `overlay` sits over the square (marks, dialogs anchored to the board).
 * `footer` follows the frame inside the same bounded box (a move list), so
 * the board and its timeline share one height. `pointer` receives the raw
 * press events over the frame, for a swipe recognizer.
 *
 * @example
 * ```tsx
 * <BoardFit testId="board-frame">
 *   {(size) => <ChessBoard size={size()} position={fen()} />}
 * </BoardFit>
 * <BoardFit height="bounded" footer={<MoveList … />}>
 *   {(size) => <ChessBoard size={size()} position={fen()} />}
 * </BoardFit>
 * ```
 */
export function BoardFit(props: BoardFitProps): JSX.Element {
  const frame = createMeasure();
  const size = createMemo<number>((previous) => {
    const next = boardFitSize(frame.width(), frame.height());
    return next > 0 ? next : (previous ?? 0);
  });
  const bounded = (): boolean => props.height === 'bounded';
  const measured = (
    <div
      ref={bindElementTargets({ measureTarget: frame.target })}
      class="box flex-1 min-h-0 min-w-0 self-stretch items-center justify-center overflow-hidden"
      data-testid={props.testId}
      onPointerDown={(event) => props.pointer?.onPointerDown?.(event)}
      onPointerUp={(event) => props.pointer?.onPointerUp?.(event)}
      onPointerCancel={() => props.pointer?.onPointerCancel?.()}
    >
      <Show when={size() > 0}>
        <div
          class="box relative min-w-0 shrink-0"
          style={{ width: `${size()}px`, height: `${size()}px` }}
        >
          {props.children(size)}
          {props.overlay}
        </div>
      </Show>
    </div>
  );
  return (
    <div
      class={
        bounded()
          ? `box self-stretch min-w-0 gap-2 ${styles['bounded']}`
          : 'box flex-1 min-h-0 min-w-0 self-stretch'
      }
      {...dataAttrs({ component: 'BoardFit', ...props.dataSet })}
    >
      {measured}
      {props.footer}
    </div>
  );
}

/**
 * `BoardWait` -- what a board slot shows until its position arrives.
 *
 * It fills the same square the board will, so what sits under the board
 * stays put when the position settles.
 */
export function BoardWait(): JSX.Element {
  return (
    <div
      class="box"
      style={{ width: '100%', 'aspect-ratio': '1' }}
      data-settles="together"
    >
      <LoadingState size="lg" />
    </div>
  );
}

const SMALLEST_BOARD = 200;

const FILLED_WITHIN = 2;

export function boardRoomLimit(room: {
  width: number;
  height: number;
  chrome: number;
  boardWidth: number;
  boardHeight: number;
  smallest?: number | undefined;
}): number | undefined {
  if (room.boardWidth <= 0 || room.boardHeight <= 0) return undefined;
  const tall = room.height - room.chrome;
  const spare = tall - room.boardHeight;
  if (spare >= 0 && spare < FILLED_WITHIN) {
    const leftOver =
      room.boardHeight <= room.boardWidth ? Math.floor(spare) : 0;
    return Math.max(
      room.smallest ?? SMALLEST_BOARD,
      Math.min(Math.floor(room.width), Math.ceil(room.boardWidth) + leftOver)
    );
  }
  const fitted = Math.floor((tall * room.boardWidth) / room.boardHeight);
  return Math.max(
    room.smallest ?? SMALLEST_BOARD,
    Math.min(Math.floor(room.width), fitted)
  );
}

const ROUNDING_STEP = 4;

export const FIT_TRIES = 8;

function isRoundingStep(
  board: { readonly width: number; readonly height: number },
  limit: number,
  height: number,
  stepped: boolean
): boolean {
  return (
    !stepped && height === board.height && board.width - limit < ROUNDING_STEP
  );
}

export type BoardRoom = Parameters<typeof boardRoomLimit>[0] & {
  heightAt: (width: number) => number;
  allowWrappedChrome?: boolean;
};

function narrowerLimit(
  room: BoardRoom,
  board: { readonly width: number; readonly height: number },
  previousGuidance: number
): number | undefined {
  const guidance = board.height - board.width;
  if (room.allowWrappedChrome && guidance > 0 && guidance === previousGuidance)
    return Math.max(
      room.smallest ?? SMALLEST_BOARD,
      Math.floor(room.height - room.chrome - guidance)
    );
  return boardRoomLimit({
    ...room,
    boardWidth: board.width,
    boardHeight: board.height,
  });
}

export type BoardRoomStepState = {
  readonly board: { readonly width: number; readonly height: number };
  readonly limit: number | undefined;
  readonly stepped: boolean;
};

export type BoardRoomStepResult =
  | { readonly settled: true; readonly limit: number | undefined }
  | {
      readonly settled: false;
      readonly limit: number | undefined;
      readonly state: BoardRoomStepState;
    };

export function boardRoomFit(
  room: BoardRoom,
  maxTries = FIT_TRIES
): number | undefined {
  return boardRoomFitResult(room, maxTries).limit;
}

function initialRoomStep(
  room: BoardRoom,
  resume?: BoardRoomStepState
): BoardRoomStepState {
  if (resume !== undefined) return resume;
  return {
    board: { width: room.boardWidth, height: room.boardHeight },
    limit: boardRoomLimit(room),
    stepped: false,
  };
}

function boardRoomFitResult(
  room: BoardRoom,
  maxTries = FIT_TRIES,
  resume?: BoardRoomStepState
): BoardRoomStepResult {
  let { board, limit, stepped } = initialRoomStep(room, resume);
  for (let tries = 0; tries < maxTries; tries++) {
    if (limit === undefined || limit >= board.width)
      return { limit, settled: true };
    const height = room.heightAt(limit);
    if (height >= board.height && !room.allowWrappedChrome) {
      if (!isRoundingStep(board, limit, height, stepped))
        return { limit: undefined, settled: true };
      stepped = true;
      limit = Math.max(room.smallest ?? SMALLEST_BOARD, limit - ROUNDING_STEP);
      continue;
    }
    if (height + room.chrome <= room.height) return { limit, settled: true };
    const previousGuidance = board.height - board.width;
    board = { width: limit, height };
    limit = narrowerLimit(room, board, previousGuidance);
  }
  return { limit, settled: false, state: { board, limit, stepped } };
}

type RoomFitCache = {
  readonly key: string;
  readonly fit: number | undefined;
};

export function createBoardRoomFitter(): (
  room: BoardRoom,
  maxTries?: number,
  resume?: BoardRoomStepState
) => BoardRoomStepResult {
  let cache: RoomFitCache | undefined;
  return (room, maxTries = FIT_TRIES, resume) => {
    const key = [
      room.width,
      room.height,
      room.chrome,
      room.boardWidth,
      room.boardHeight,
      room.smallest,
      room.allowWrappedChrome === true,
    ].join(' ');
    if (resume === undefined && cache?.key === key)
      return { limit: cache.fit, settled: true };
    const result = boardRoomFitResult(room, maxTries, resume);
    if (result.settled) cache = { key, fit: result.limit };
    return result;
  };
}

const PROPORTIONAL_TOLERANCE = 0.03;

function ratioMatches(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) <= PROPORTIONAL_TOLERANCE;
}

export type ProportionalState = {
  ratio: number | undefined;
  predicted: { readonly limit: number; readonly height: number } | undefined;
  refusedHeight: number | undefined;
};

export type ProportionalSample = {
  readonly width: number;
  readonly height: number;
  readonly boardWidth: number;
  readonly boardHeight: number;
  readonly smallest: number | undefined;
};

export function predictProportionalLimit(
  state: ProportionalState,
  sample: ProportionalSample
):
  | { readonly hit: true; readonly limit: number | undefined }
  | { readonly hit: false } {
  if (
    state.ratio === undefined ||
    sample.boardWidth <= 0 ||
    sample.boardHeight <= 0
  )
    return { hit: false };
  const overflowed =
    state.predicted !== undefined &&
    Math.abs(sample.boardWidth - state.predicted.limit) <= 2 &&
    sample.boardHeight > state.predicted.height + 2;
  if (
    overflowed ||
    !ratioMatches(sample.boardHeight / sample.boardWidth, state.ratio)
  ) {
    state.ratio = undefined;
    state.predicted = undefined;
    return { hit: false };
  }
  const limit = boardRoomLimit({
    width: sample.width,
    height: sample.height,
    chrome: 0,
    boardWidth: sample.boardWidth,
    boardHeight: sample.boardHeight,
    smallest: sample.smallest,
  });
  state.predicted =
    limit === undefined ? undefined : { limit, height: sample.height };
  return { hit: true, limit };
}

function learnProportionalRatio(
  state: ProportionalState,
  sample: ProportionalSample,
  limit: number | undefined,
  probedHeight: number | undefined
): void {
  if (
    limit === undefined ||
    limit <= 0 ||
    sample.boardWidth <= 0 ||
    probedHeight === undefined ||
    probedHeight > sample.height + 1 ||
    !ratioMatches(probedHeight / limit, sample.boardHeight / sample.boardWidth)
  )
    return;
  state.ratio = probedHeight / limit;
  state.predicted = { limit, height: sample.height };
}

export function resetProportional(state: ProportionalState): void {
  state.ratio = undefined;
  state.predicted = undefined;
  state.refusedHeight = undefined;
}

export function isUnshrinkableOverflow(
  state: ProportionalState,
  sample: ProportionalSample
): boolean {
  if (sample.boardHeight <= sample.height) {
    state.refusedHeight = undefined;
    return false;
  }
  return (
    state.refusedHeight !== undefined &&
    Math.abs(sample.boardHeight - state.refusedHeight) <= 2
  );
}

export function updateFixedProbeState(
  state: ProportionalState,
  sample: ProportionalSample,
  limit: number | undefined,
  probedHeight: number | undefined
): void {
  if (limit === undefined && probedHeight !== undefined) {
    state.refusedHeight = sample.boardHeight;
    return;
  }
  state.refusedHeight = undefined;
  learnProportionalRatio(state, sample, limit, probedHeight);
}

export function compositeScale(
  width: number,
  height: number,
  contentWidth: number,
  contentHeight: number
): number {
  if (width <= 0 || height <= 0) return 1;
  const heightScale =
    contentHeight > height && contentHeight > 0
      ? (height - 1) / contentHeight
      : 1;
  const widthScale =
    contentWidth > width && contentWidth > 0 ? (width - 1) / contentWidth : 1;
  return Math.min(1, heightScale, widthScale);
}

type DrawnSize = { readonly scale: number; readonly size: number };

const LEAST_SHARE_THAT_FOLLOWS = 0.1;

function isRigid(whole: DrawnSize, now: DrawnSize, target: number): boolean {
  const zoomedOut = whole.scale - now.scale;
  if (whole.size * zoomedOut * LEAST_SHARE_THAT_FOLLOWS < 1) return false;
  const follows = (whole.size - now.size) / zoomedOut;
  const stays = now.size - follows * now.scale;
  return Math.ceil(stays) >= target;
}

export function createZoomLimit() {
  let whole: DrawnSize | undefined;
  let refused: number | undefined;
  return {
    isReached(now: DrawnSize, room: number): boolean {
      const target = room - 1;
      if (now.size <= target) return false;
      if (now.scale === 1 && now.size === refused) return true;
      refused = undefined;
      if (
        whole === undefined ||
        now.scale >= whole.scale ||
        now.size > whole.size
      ) {
        whole = now;
        return false;
      }
      if (!isRigid(whole, now, target)) return false;
      refused = whole.size;
      whole = undefined;
      return true;
    },
    forget: (): void => {
      whole = undefined;
      refused = undefined;
    },
  };
}
