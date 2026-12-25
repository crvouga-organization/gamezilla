import {
  createFitObserver,
  scheduleFitSettle,
  settleBeforePaint,
} from '@platform/ui-client/observe-element-resize';
import { type Accessor, createEffect, createSignal } from 'solid-js';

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

function smallestIn(style: CSSStyleDeclaration): number | undefined {
  const set = Number.parseFloat(
    style.getPropertyValue('--game-board-smallest')
  );
  return Number.isFinite(set) && set > 0 ? set : undefined;
}

const ROUNDING_STEP = 4;

const FIT_TRIES = 8;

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

type BoardRoom = Parameters<typeof boardRoomLimit>[0] & {
  heightAt: (width: number) => number;
  allowWrappedChrome?: boolean;
};

function narrowerLimit(
  room: BoardRoom,
  board: { readonly width: number; readonly height: number },
  previousGuidance: number
): number | undefined {
  // With two square samples and unchanged guidance, subtract that fixed
  // height. The next ordinary probe still verifies wrapping and rounding.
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

export function boardRoomFit(room: BoardRoom): number | undefined {
  let board = { width: room.boardWidth, height: room.boardHeight };
  let limit = boardRoomLimit(room);
  let stepped = false;
  for (let tries = 0; tries < FIT_TRIES; tries++) {
    if (limit === undefined || limit >= board.width) return limit;
    const height = room.heightAt(limit);
    if (height >= board.height && !room.allowWrappedChrome) {
      if (!isRoundingStep(board, limit, height, stepped)) return undefined;
      stepped = true;
      limit = Math.max(room.smallest ?? SMALLEST_BOARD, limit - ROUNDING_STEP);
      continue;
    }
    if (height + room.chrome <= room.height) return limit;
    const previousGuidance = board.height - board.width;
    board = { width: limit, height };
    limit = narrowerLimit(room, board, previousGuidance);
  }
  return limit;
}

type RoomFitCache = {
  readonly key: string;
  readonly fit: number | undefined;
};

export function createBoardRoomFitter(): (
  room: Parameters<typeof boardRoomFit>[0]
) => number | undefined {
  let cache: RoomFitCache | undefined;
  return (room) => {
    const key = [
      room.width,
      room.height,
      room.chrome,
      room.boardWidth,
      room.boardHeight,
      room.smallest,
      room.allowWrappedChrome === true,
    ].join(' ');
    if (cache?.key === key) return cache.fit;
    const fit = boardRoomFit(room);
    cache = { key, fit };
    return fit;
  };
}

function cellHeight(element: HTMLElement): number {
  const client = element.clientHeight;
  const exact = element.getBoundingClientRect().height;
  return exact > 0 ? Math.min(client, Math.floor(exact)) : client;
}

function boardContentHeight(surface: HTMLElement): number {
  const offset = surface.offsetHeight;
  const scroll = surface.scrollHeight;
  if (scroll > offset) return scroll;
  if (surface.style.zoom !== '') return offset;
  return surface.getBoundingClientRect().height || offset;
}

function createRoomProbe(
  stage: HTMLElement,
  surface: HTMLElement,
  initialHeight: number
) {
  const prior = stage.style.getPropertyValue('--game-board-room');
  let current = prior;
  let applied: number | undefined;
  let lastHeight = initialHeight;
  return {
    heightAt(width: number): number {
      applied = width;
      const next = `${width}px`;
      if (current !== next) {
        current = next;
        stage.style.setProperty('--game-board-room', next);
        lastHeight = boardContentHeight(surface);
      }
      return lastHeight;
    },
    lastHeight: (): number | undefined =>
      applied === undefined ? undefined : lastHeight,
    finish(limit: number | undefined): void {
      if (applied === undefined || applied === limit || current === prior)
        return;
      if (prior === '') stage.style.removeProperty('--game-board-room');
      else stage.style.setProperty('--game-board-room', prior);
    },
  };
}

function roomFitMutationAffectsStage(
  surface: HTMLElement,
  record: MutationRecord
): boolean {
  if (record.type === 'childList') return true;
  if (
    record.type === 'attributes' &&
    record.attributeName === 'data-board-fits'
  )
    return true;
  if (surface.querySelector('[data-board-fits="itself"]') !== null)
    return false;
  return true;
}

export type StageRoomFitCallbacks =
  | ((narrowed: boolean) => void)
  | {
      readonly onNarrowed?: ((narrowed: boolean) => void) | undefined;
      readonly onLimit?: ((limit: number | undefined) => void) | undefined;
    };

export function createStageRoomFit(
  root: Accessor<HTMLElement | undefined>,
  region: Accessor<HTMLElement | undefined>,
  board: Accessor<HTMLElement | undefined>,
  callbacks?: StageRoomFitCallbacks
): Accessor<number | undefined> {
  const onNarrowed =
    typeof callbacks === 'function' ? callbacks : callbacks?.onNarrowed;
  const onLimit =
    typeof callbacks === 'function' ? undefined : callbacks?.onLimit;
  const [limit, setLimit] = createSignal<number>();
  createEffect(
    () => [root(), region(), board()] as const,
    ([stage, box, surface]) => {
      const view = stage?.ownerDocument.defaultView;
      if (!stage || !box || !surface || !view) {
        onNarrowed?.(false);
        onLimit?.(undefined);
        setLimit(undefined);
        return undefined;
      }
      const read = createRoomFitRead(
        { stage, box, surface, view },
        (fit, width) => {
          onNarrowed?.(
            fit !== undefined && width !== undefined && fit < width - 1
          );
          onLimit?.(fit);
          setLimit(fit);
        }
      );
      const cancelSettle = settleBeforePaint(view, read.measure, { passes: 1 });
      const observer = createFitObserver(view, read.measure, {
        mutationsFilter: (record) => {
          const affects = roomFitMutationAffectsStage(surface, record);
          if (affects) read.invalidate();
          return affects;
        },
      });
      for (const target of [stage.parentElement, stage, box, surface])
        if (target !== null) observer?.observe(target);
      const onResize = (event: Event): void => {
        if (event.isTrusted && observer !== undefined) scheduleFitSettle(view);
        else read.measure();
      };
      view.addEventListener('resize', onResize);
      return () => {
        cancelSettle();
        observer?.disconnect();
        view.removeEventListener('resize', onResize);
      };
    }
  );
  return limit;
}

type RoomFitParts = {
  readonly stage: HTMLElement;
  readonly box: HTMLElement;
  readonly surface: HTMLElement;
  readonly view: Window;
};

function drawnBoardWidth(surface: HTMLElement): number {
  const board =
    surface.querySelector('[data-board-drawing]') ??
    (surface.childElementCount === 1 ? surface.firstElementChild : null);
  if (board instanceof HTMLElement) {
    const width = board.offsetWidth;
    if (width > 0) return Math.min(width, surface.offsetWidth);
  }
  return surface.offsetWidth;
}

function pixels(length: string): number {
  return Number.parseFloat(length) || 0;
}

function stageChrome(stage: HTMLElement, box: HTMLElement): number {
  const style = getComputedStyle(stage);
  const gap = pixels(style.rowGap);
  const board = box.getBoundingClientRect();
  const rows = new Map<number, number>();
  for (const row of stage.children) {
    if (row === box || !(row instanceof HTMLElement)) continue;
    const rect = row.getBoundingClientRect();
    const beside = rect.left >= board.right - 1 || rect.right <= board.left + 1;
    if (rect.height === 0 || beside) continue;
    const top = Math.round(rect.top);
    rows.set(top, Math.max(rows.get(top) ?? 0, Math.ceil(rect.height)));
  }
  let chrome = pixels(style.paddingTop) + pixels(style.paddingBottom);
  for (const height of rows.values()) chrome += height + gap;
  return Math.ceil(chrome);
}

const PROPORTIONAL_TOLERANCE = 0.03;

function ratioMatches(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) <= PROPORTIONAL_TOLERANCE;
}

type ProportionalState = {
  ratio: number | undefined;
  predicted: { readonly limit: number; readonly height: number } | undefined;
  refusedHeight: number | undefined;
};

type ProportionalSample = {
  readonly width: number;
  readonly height: number;
  readonly boardWidth: number;
  readonly boardHeight: number;
  readonly smallest: number | undefined;
};

function predictProportionalLimit(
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

function readRoomSample(
  parts: RoomFitParts,
  cell: HTMLElement,
  style: CSSStyleDeclaration,
  fixedCell: boolean
): ProportionalSample {
  return {
    width: parts.box.clientWidth,
    height: fixedCell ? parts.box.clientHeight : cellHeight(cell),
    boardWidth: drawnBoardWidth(parts.surface),
    boardHeight: boardContentHeight(parts.surface),
    smallest: smallestIn(style),
  };
}

function resetProportional(state: ProportionalState): void {
  state.ratio = undefined;
  state.predicted = undefined;
  state.refusedHeight = undefined;
}

function isUnshrinkableOverflow(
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

function updateFixedProbeState(
  state: ProportionalState,
  sample: ProportionalSample,
  limit: number | undefined,
  probedHeight: number | undefined
): void {
  if (
    limit === undefined &&
    probedHeight !== undefined &&
    probedHeight >= sample.boardHeight
  ) {
    state.refusedHeight = sample.boardHeight;
    return;
  }
  state.refusedHeight = undefined;
  learnProportionalRatio(state, sample, limit, probedHeight);
}

function probeRoomFit(args: {
  readonly parts: RoomFitParts;
  readonly fit: ReturnType<typeof createBoardRoomFitter>;
  readonly proportional: ProportionalState;
  readonly sample: ProportionalSample;
  readonly fixedCell: boolean;
}): number | undefined {
  const { parts, fit, proportional, sample, fixedCell } = args;
  const probe = createRoomProbe(parts.stage, parts.surface, sample.boardHeight);
  const limit = fit({
    ...sample,
    allowWrappedChrome: parts.stage.dataset['viewportFit'] === 'square',
    chrome: fixedCell ? 0 : stageChrome(parts.stage, parts.box),
    heightAt: probe.heightAt,
  });
  probe.finish(limit);
  if (fixedCell)
    updateFixedProbeState(proportional, sample, limit, probe.lastHeight());
  return limit;
}

type RoomFitContext = {
  readonly parts: RoomFitParts;
  readonly fit: ReturnType<typeof createBoardRoomFitter>;
  readonly proportional: ProportionalState;
  readonly report: (limit: number | undefined, width?: number) => void;
};

type RoomCellState =
  | { readonly kind: 'detached' }
  | { readonly kind: 'unmanaged' }
  | {
      readonly kind: 'managed';
      readonly cell: HTMLElement;
      readonly style: CSSStyleDeclaration;
    };

function readRoomCellState(parts: RoomFitParts): RoomCellState {
  const cell = parts.stage.parentElement;
  if (!parts.stage.isConnected || cell === null) return { kind: 'detached' };
  if (parts.surface.querySelector('[data-board-fits="itself"]') !== null) {
    return { kind: 'unmanaged' };
  }
  const style = parts.view.getComputedStyle(cell);
  return style.getPropertyValue('--game-stage-room').trim() === '1'
    ? { kind: 'managed', cell, style }
    : { kind: 'unmanaged' };
}

function measureManagedRoom(
  ctx: RoomFitContext,
  cell: HTMLElement,
  style: CSSStyleDeclaration
): number | undefined {
  const { parts, fit, proportional, report } = ctx;
  const fixedCell = parts.stage.closest('[data-game-fixed]') !== null;
  const sample = readRoomSample(parts, cell, style, fixedCell);
  if (sample.boardWidth <= 0 || sample.boardHeight <= 0) {
    report(undefined);
    return undefined;
  }
  if (fixedCell && isUnshrinkableOverflow(proportional, sample)) {
    report(undefined);
    return 0;
  }
  if (fixedCell) {
    const fast = predictProportionalLimit(proportional, sample);
    if (fast.hit) {
      report(fast.limit, sample.width);
      return fast.limit ?? 0;
    }
  }
  const limit = probeRoomFit({ parts, fit, proportional, sample, fixedCell });
  report(limit, sample.width);
  return limit ?? 0;
}

function createRoomFitRead(
  parts: RoomFitParts,
  report: (limit: number | undefined, width?: number) => void
): {
  readonly measure: () => number | undefined;
  readonly invalidate: () => void;
} {
  const proportional: ProportionalState = {
    ratio: undefined,
    predicted: undefined,
    refusedHeight: undefined,
  };
  const ctx: RoomFitContext = {
    parts,
    fit: createBoardRoomFitter(),
    proportional,
    report,
  };
  return {
    invalidate: () => {
      proportional.refusedHeight = undefined;
    },
    measure: () => {
      const state = readRoomCellState(parts);
      if (state.kind !== 'managed') {
        resetProportional(proportional);
        report(undefined);
        return state.kind === 'unmanaged' ? 0 : undefined;
      }
      return measureManagedRoom(ctx, state.cell, state.style);
    },
  };
}
