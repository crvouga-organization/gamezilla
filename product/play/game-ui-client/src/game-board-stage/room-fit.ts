import {
  afterPaint as afterClockPaint,
  type ClockContextValue,
  type FramePort,
  useOptionalClockContext,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  createFitObserver,
  scheduleFitSettle,
  settleBeforePaint,
} from '@platform/ui-client/observe-element-resize';
import { type Accessor, createSignal } from 'solid-js';
import {
  type BoardRoomStepResult,
  type BoardRoomStepState,
  createBoardRoomFitter,
  FIT_TRIES,
  isUnshrinkableOverflow,
  type ProportionalSample,
  type ProportionalState,
  predictProportionalLimit,
  resetProportional,
  updateFixedProbeState,
} from '../board-fit/index';

export {
  boardRoomFit,
  boardRoomLimit,
  createBoardRoomFitter,
} from '../board-fit/index';

function pixels(length: string): number {
  return Number.parseFloat(length) || 0;
}

function smallestIn(style: CSSStyleDeclaration): number | undefined {
  const set = pixels(style.getPropertyValue('--game-board-smallest'));
  return set > 0 ? set : undefined;
}

const PRE_PAINT_FIT_TRIES = 2;

function cellHeight(element: HTMLElement): number {
  const client = element.clientHeight;
  const exact = element.getBoundingClientRect().height;
  return exact > 0 ? Math.min(client, Math.floor(exact)) : client;
}

function exactHeight(part: HTMLElement, zoom: string): number {
  const exact = zoom === '' && part.getBoundingClientRect().height;
  return exact || part.offsetHeight;
}

function boardContentHeight(surface: HTMLElement): number {
  if (surface.scrollHeight > surface.offsetHeight) return surface.scrollHeight;
  return exactHeight(surface, surface.style.zoom);
}

function boardDrawing(surface: HTMLElement): HTMLElement | undefined {
  const board =
    surface.querySelector('[data-board-drawing]') ??
    (surface.childElementCount === 1 ? surface.firstElementChild : null);
  return board instanceof HTMLElement ? board : undefined;
}

function heightAroundDrawing(surface: HTMLElement, whole: number): number {
  const drawing = boardDrawing(surface);
  const drawn = drawing ? exactHeight(drawing, surface.style.zoom) : 0;
  return Math.max(0, whole - (drawn || whole));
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
    aroundDrawing: (): number => heightAroundDrawing(surface, lastHeight),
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
  if (record.attributeName === 'data-board-fits') return true;
  return surface.querySelector('[data-board-fits="itself"]') === null;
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
  const time = useOptionalClockContext();
  const [limit, setLimit] = createSignal<number>();
  createSteadyEffect(
    () => [root(), region(), board(), time?.frame, time?.timers] as const,
    ([stage, box, surface, frame, timers]) => {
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
      const settle = () => settleBeforePaint(view, read.measure, { passes: 1 });
      let cancelSettle = settle();
      const observer = createFitObserver(view, read.measure, {
        passes: 1,
        roomChanged: read.roomChanged,
        mutationsFilter: (record) => {
          const affects = roomFitMutationAffectsStage(stage, surface, record);
          if (affects && read.changeBringsBoard()) cancelSettle = settle();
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
  const width = boardDrawing(surface)?.offsetWidth ?? 0;
  return width > 0 ? Math.min(width, surface.offsetWidth) : surface.offsetWidth;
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

type PendingRoomSearch = {
  readonly sample: ProportionalSample;
  readonly fixedCell: boolean;
  readonly chrome: number;
  readonly allowWrappedChrome: boolean;
  readonly step: BoardRoomStepState;
};

type RoomProbe = RoomFitContext &
  Omit<PendingRoomSearch, 'step'> & {
    readonly maxTries: number;
    readonly resume?: BoardRoomStepState | undefined;
    readonly commitUnsettled: boolean;
  };

function probeRoomFit(args: RoomProbe): BoardRoomStepResult {
  const { parts, fit, proportional, sample, fixedCell } = args;
  const probe = createRoomProbe(parts.stage, parts.surface, sample.boardHeight);
  const fitted = fit(
    {
      ...sample,
      allowWrappedChrome: args.allowWrappedChrome,
      chrome: args.chrome,
      heightAt: probe.heightAt,
      aroundDrawing: probe.aroundDrawing,
    },
    args.maxTries,
    args.resume
  );
  probe.finish(
    fitted.settled || args.commitUnsettled ? fitted.limit : undefined
  );
  if (fixedCell && fitted.settled) {
    updateFixedProbeState(
      proportional,
      sample,
      fitted.limit,
      probe.lastHeight()
    );
  }
  return fitted;
}

type MeasuredRoom = Pick<PendingRoomSearch, 'sample' | 'fixedCell'>;

type RoomFitContext = {
  readonly parts: RoomFitParts;
  readonly fit: ReturnType<typeof createBoardRoomFitter>;
  readonly proportional: ProportionalState;
  measured?: MeasuredRoom | undefined;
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

type ManagedRoomOutcome =
  | {
      readonly kind: 'settled';
      readonly value: number | undefined;
      readonly limit: number | undefined;
      readonly width?: number | undefined;
    }
  | { readonly kind: 'pending'; readonly pending: PendingRoomSearch };

function settledRoom(limit: number | undefined, width: number) {
  return { kind: 'settled' as const, value: limit ?? 0, limit, width };
}

function fastManagedRoom(
  proportional: ProportionalState,
  sample: ProportionalSample,
  fixedCell: boolean
): Extract<ManagedRoomOutcome, { readonly kind: 'settled' }> | undefined {
  const noRoom = fixedCell && (sample.width <= 0 || sample.height <= 0);
  if (noRoom || sample.boardWidth <= 0 || sample.boardHeight <= 0)
    return { kind: 'settled', value: undefined, limit: undefined };
  if (!fixedCell) return undefined;
  if (isUnshrinkableOverflow(proportional, sample))
    return { kind: 'settled', value: 0, limit: undefined };
  const fast = predictProportionalLimit(proportional, sample);
  return fast.hit ? settledRoom(fast.limit, sample.width) : undefined;
}

function measureManagedRoom(
  ctx: RoomFitContext,
  cell: HTMLElement,
  style: CSSStyleDeclaration,
  maxTries: number
): ManagedRoomOutcome {
  const { parts, proportional } = ctx;
  const fixedCell = parts.stage.closest('[data-game-fixed]') !== null;
  const sample = readRoomSample(parts, cell, style, fixedCell);
  ctx.measured = { sample, fixedCell };
  const shortcut = fastManagedRoom(proportional, sample, fixedCell);
  if (shortcut !== undefined) return shortcut;
  const search = {
    sample,
    fixedCell,
    chrome: fixedCell ? 0 : stageChrome(parts.stage, parts.box),
    allowWrappedChrome: parts.stage.dataset['viewportFit'] === 'square',
  };
  const fitted = probeRoomFit({
    ...ctx,
    ...search,
    maxTries,
    commitUnsettled: false,
  });
  if (fitted.settled) return settledRoom(fitted.limit, sample.width);
  return { kind: 'pending', pending: { ...search, step: fitted.state } };
}

function roomBoxMatches(
  parts: RoomFitParts,
  cell: HTMLElement,
  room: MeasuredRoom
): boolean {
  const height = room.fixedCell ? parts.box.clientHeight : cellHeight(cell);
  return (
    parts.box.clientWidth === room.sample.width && height === room.sample.height
  );
}

function roomChanged(ctx: RoomFitContext, limit: number | undefined): boolean {
  const { measured, parts } = ctx;
  const cell = parts.stage.parentElement;
  if (!measured || !cell) return false;
  if (!roomBoxMatches(parts, cell, measured)) return true;
  const { boardWidth, width } = measured.sample;
  return (
    measured.fixedCell &&
    limit !== undefined &&
    limit > boardWidth &&
    limit < width &&
    drawnBoardWidth(parts.surface) > boardWidth
  );
}

type RoomFitSession = {
  readonly ctx: RoomFitContext;
  readonly commit: (
    limit: number | undefined,
    width?: number,
    deferred?: boolean
  ) => void;
  readonly lastReported: () => number | undefined;
  cancelAfterPaint: (() => void) | undefined;
  pending: PendingRoomSearch | undefined;
  remainingTries: number;
  readonly defer: () => void;
};

function runFreshRoomFit(session: RoomFitSession): number | undefined {
  const { ctx } = session;
  const state = readRoomCellState(ctx.parts);
  if (state.kind !== 'managed') {
    ctx.measured = undefined;
    session.remainingTries = 0;
    resetProportional(ctx.proportional);
    session.commit(undefined);
    return state.kind === 'unmanaged' ? 0 : undefined;
  }
  const outcome = measureManagedRoom(
    ctx,
    state.cell,
    state.style,
    PRE_PAINT_FIT_TRIES
  );
  if (outcome.kind === 'settled') {
    session.remainingTries = 0;
    session.commit(outcome.limit, outcome.width);
    return outcome.value;
  }
  session.pending = outcome.pending;
  session.defer();
  return session.lastReported() ?? 0;
}

function resumePendingRoomFit(session: RoomFitSession): void {
  const { ctx } = session;
  session.cancelAfterPaint = undefined;
  const active = session.pending;
  const state = readRoomCellState(ctx.parts);
  if (state.kind !== 'managed') {
    session.pending = undefined;
    session.remainingTries = 0;
    resetProportional(ctx.proportional);
    session.commit(undefined, undefined, true);
    return;
  }
  if (active === undefined || !roomBoxMatches(ctx.parts, state.cell, active)) {
    session.pending = undefined;
    session.remainingTries = Math.max(0, FIT_TRIES - PRE_PAINT_FIT_TRIES);
    runFreshRoomFit(session);
    return;
  }
  const tries = Math.min(PRE_PAINT_FIT_TRIES, session.remainingTries);
  session.remainingTries = Math.max(0, session.remainingTries - tries);
  const fitted = probeRoomFit({
    ...ctx,
    ...active,
    maxTries: tries,
    resume: active.step,
    commitUnsettled: session.remainingTries === 0,
  });
  if (!fitted.settled && session.remainingTries > 0) {
    session.pending = { ...active, step: fitted.state };
    session.defer();
    return;
  }
  session.pending = undefined;
  session.remainingTries = 0;
  session.commit(fitted.limit, active.sample.width, true);
}

function createRoomFitRead(
  parts: RoomFitParts,
  report: (limit: number | undefined, width?: number) => void
) {
  let lastReported: number | undefined;
  const proportional: ProportionalState = {
    ratio: undefined,
    predicted: undefined,
    refusedHeight: undefined,
  };
  const session: RoomFitSession = {
    ctx: { parts, fit: createBoardRoomFitter(), proportional },
    commit: (limit, width, deferred = false) => {
      const changed = limit !== lastReported;
      lastReported = limit;
      report(limit, width);
      if (deferred && changed) scheduleFitSettle(parts.view);
    },
    lastReported: () => lastReported,
    cancelAfterPaint: undefined,
    pending: undefined,
    remainingTries: 0,
    defer: () => {
      session.cancelAfterPaint?.();
      session.cancelAfterPaint = afterBoardPaint(parts, () =>
        resumePendingRoomFit(session)
      );
    },
  };
  const clearDeferred = (): void => {
    session.cancelAfterPaint?.();
    session.cancelAfterPaint = undefined;
    session.pending = undefined;
  };
  return {
    changeBringsBoard: (): boolean => {
      proportional.refusedHeight = undefined;
      const waiting = session.ctx.measured?.sample.boardHeight === 0;
      return waiting && boardContentHeight(parts.surface) > 0;
    },
    roomChanged: () => roomChanged(session.ctx, lastReported),
    measure: () => {
      clearDeferred();
      session.remainingTries = Math.max(0, FIT_TRIES - PRE_PAINT_FIT_TRIES);
      return runFreshRoomFit(session);
    },
    dispose: () => {
      session.remainingTries = 0;
      clearDeferred();
    },
  };
}
