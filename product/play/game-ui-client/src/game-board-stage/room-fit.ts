import {
  afterPaint as afterClockPaint,
  type ClockContextValue,
  type FramePort,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import {
  createFitObserver,
  scheduleFitSettle,
  settleBeforePaint,
} from '@platform/ui-client/observe-element-resize';
import { type Accessor, createEffect, createSignal } from 'solid-js';
import {
  boardRoomLimit,
  createBoardRoomFitter,
  FIT_TRIES,
} from '../board-fit/index';

export {
  boardRoomFit,
  boardRoomLimit,
  createBoardRoomFitter,
} from '../board-fit/index';

function smallestIn(style: CSSStyleDeclaration): number | undefined {
  const set = Number.parseFloat(
    style.getPropertyValue('--game-board-smallest')
  );
  return Number.isFinite(set) && set > 0 ? set : undefined;
}

const PRE_PAINT_FIT_TRIES = 2;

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
  stage: HTMLElement,
  surface: HTMLElement,
  record: MutationRecord
): boolean {
  if (
    record.target === stage &&
    record.type === 'attributes' &&
    record.attributeName === 'style'
  )
    return false;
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
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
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
        { stage, box, surface, view, frame, timers },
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
        passes: 1,
        mutationsFilter: (record) => {
          const affects = roomFitMutationAffectsStage(stage, surface, record);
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
        read.dispose();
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
  readonly frame?: FramePort | undefined;
  readonly timers?: ClockContextValue['timers'] | undefined;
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
  readonly maxTries: number;
}): { readonly limit: number | undefined; readonly settled: boolean } {
  const { parts, fit, proportional, sample, fixedCell } = args;
  const probe = createRoomProbe(parts.stage, parts.surface, sample.boardHeight);
  const fitted = fit(
    {
      ...sample,
      allowWrappedChrome: parts.stage.dataset['viewportFit'] === 'square',
      chrome: fixedCell ? 0 : stageChrome(parts.stage, parts.box),
      heightAt: probe.heightAt,
    },
    args.maxTries
  );
  probe.finish(fitted.limit);
  if (fixedCell) {
    updateFixedProbeState(
      proportional,
      sample,
      fitted.limit,
      probe.lastHeight()
    );
  }
  return fitted;
}

type RoomFitContext = {
  readonly parts: RoomFitParts;
  readonly fit: ReturnType<typeof createBoardRoomFitter>;
  readonly proportional: ProportionalState;
  readonly report: (limit: number | undefined, width?: number) => void;
  defer: () => void;
};

function afterBoardPaint(parts: RoomFitParts, run: () => void): () => void {
  if (parts.frame?.synchronizedWithPaint && parts.timers !== undefined)
    return afterClockPaint(parts.frame, parts.timers, run);
  let timeout: number | undefined;
  const frame = parts.view.requestAnimationFrame(() => {
    timeout = parts.view.setTimeout(run, 0);
  });
  return () => {
    parts.view.cancelAnimationFrame(frame);
    if (timeout !== undefined) parts.view.clearTimeout(timeout);
  };
}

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
  style: CSSStyleDeclaration,
  maxTries: number
): { readonly limit: number | undefined; readonly settled: boolean } {
  const { parts, fit, proportional, report } = ctx;
  const fixedCell = parts.stage.closest('[data-game-fixed]') !== null;
  const sample = readRoomSample(parts, cell, style, fixedCell);
  if (sample.boardWidth <= 0 || sample.boardHeight <= 0) {
    report(undefined);
    return { limit: undefined, settled: true };
  }
  if (fixedCell && isUnshrinkableOverflow(proportional, sample)) {
    report(undefined);
    return { limit: 0, settled: true };
  }
  if (fixedCell) {
    const fast = predictProportionalLimit(proportional, sample);
    if (fast.hit) {
      report(fast.limit, sample.width);
      return { limit: fast.limit ?? 0, settled: true };
    }
  }
  const fitted = probeRoomFit({
    parts,
    fit,
    proportional,
    sample,
    fixedCell,
    maxTries,
  });
  report(fitted.limit, sample.width);
  return { limit: fitted.limit ?? 0, settled: fitted.settled };
}

function createRoomFitRead(
  parts: RoomFitParts,
  report: (limit: number | undefined, width?: number) => void
) {
  const proportional: ProportionalState = {
    ratio: undefined,
    predicted: undefined,
    refusedHeight: undefined,
  };
  let cancelAfterPaint: (() => void) | undefined;
  let remainingTries = 0;
  const clearDeferred = (): void => {
    cancelAfterPaint?.();
    cancelAfterPaint = undefined;
  };
  const ctx: RoomFitContext = {
    parts,
    fit: createBoardRoomFitter(),
    proportional,
    report,
    defer: () => undefined,
  };
  const runMeasure = (maxTries: number): number | undefined => {
    const state = readRoomCellState(parts);
    if (state.kind !== 'managed') {
      remainingTries = 0;
      resetProportional(proportional);
      report(undefined);
      return state.kind === 'unmanaged' ? 0 : undefined;
    }
    const fitted = measureManagedRoom(ctx, state.cell, state.style, maxTries);
    if (!fitted.settled && remainingTries > 0) ctx.defer();
    else remainingTries = 0;
    return fitted.limit;
  };
  ctx.defer = () => {
    clearDeferred();
    cancelAfterPaint = afterBoardPaint(parts, () => {
      cancelAfterPaint = undefined;
      const tries = Math.min(PRE_PAINT_FIT_TRIES, remainingTries);
      remainingTries = Math.max(0, remainingTries - tries);
      if (tries > 0) runMeasure(tries);
    });
  };
  return {
    invalidate: () => {
      proportional.refusedHeight = undefined;
    },
    measure: () => {
      clearDeferred();
      remainingTries = Math.max(0, FIT_TRIES - PRE_PAINT_FIT_TRIES);
      return runMeasure(PRE_PAINT_FIT_TRIES);
    },
    dispose: () => {
      remainingTries = 0;
      clearDeferred();
    },
  };
}
