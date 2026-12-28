import {
  cancelFrameBatch,
  createFitObserver,
  scheduleFitSettle,
  scheduleFrameBatch,
  settleBeforePaint,
} from '@platform/ui-client/observe-element-resize';
import { BREAKPOINT_MIN_TABLET } from '@platform/ui-shared/breakpoints';
import { spacing } from '@platform/ui-shared/scale';
import { maxWidth } from '@platform/ui-shared/sizes';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';

type ElementRef = Accessor<HTMLElement | undefined>;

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

const SMALLEST_RELAXATION = 0.01;
const COMPOSITE_SETTLE_PASSES = 6;

function drawnHeight(content: HTMLElement): number {
  let top = Number.POSITIVE_INFINITY;
  let bottom = 0;
  for (const child of content.children) {
    if (!(child instanceof HTMLElement)) continue;
    const height = child.offsetHeight;
    if (height === 0) continue;
    const y = child.offsetTop;
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + Math.max(height, child.scrollHeight));
  }
  return bottom > top ? bottom - top : content.scrollHeight;
}

function createRelaxations(content: HTMLElement) {
  let refused = Number.POSITIVE_INFINITY;
  let trying: number | null = null;
  return {
    roomierScale(width: number, height: number, scale: number): number {
      trying = null;
      if (scale === 1) return scale;
      const drawn = drawnHeight(content);
      if (drawn >= refused) return scale;
      const next = compositeScale(width, height, 0, drawn);
      if (next - scale <= SMALLEST_RELAXATION) return scale;
      trying = drawn;
      if (content.querySelector('[data-board-fits="itself"]') !== null)
        refused = drawn;
      return next;
    },
    overflowed: (): void => {
      if (trying !== null) refused = trying;
      trying = null;
    },
    forget: (): void => {
      refused = Number.POSITIVE_INFINITY;
      trying = null;
    },
  };
}

function pendingRoomUpdate(
  box: HTMLElement,
  roomLimit?: Accessor<number | undefined>
): boolean {
  if (roomLimit === undefined) return false;
  const pending = roomLimit();
  if (pending === undefined) return false;
  const stage = box.closest<HTMLElement>('[data-game-board-stage]');
  if (stage === null) return false;
  return stage.style.getPropertyValue('--game-board-room') !== `${pending}px`;
}

function pendingWorkspaceRoom(
  workspace: HTMLElement | null,
  height: number
): boolean {
  if (workspace?.getAttribute('data-fill') !== 'true') return false;
  const room = Number.parseFloat(
    workspace.style.getPropertyValue('--word-tile-room')
  );
  return Number.isFinite(room) && room > height;
}

type CompositeRoom = {
  readonly width: number;
  readonly height: number;
  readonly workspace: HTMLElement | null;
};

function compositeRoom(
  box: HTMLElement,
  content: HTMLElement
): CompositeRoom | undefined {
  const workspace = content.querySelector<HTMLElement>(
    '[data-word-tile-workspace]'
  );
  if (workspace && !workspace.hasAttribute('data-fill')) return undefined;
  const width = box.clientWidth;
  const height = box.clientHeight;
  if (width <= 0 || height <= 0) return undefined;
  return { width, height, workspace };
}

function needsReflow(
  previous: CompositeRoom | undefined,
  room: CompositeRoom
): boolean {
  return (
    !previous ||
    previous.workspace !== room.workspace ||
    previous.width !== room.width ||
    room.height > previous.height
  );
}

function createTurnGuard() {
  let state: 'none' | 'unchanged' | 'changed' = 'none';
  let queued = false;
  return {
    mark(changed: boolean): void {
      state = state === 'changed' || changed ? 'changed' : 'unchanged';
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        state = 'none';
        queued = false;
      });
    },
    take(): 'none' | 'unchanged' | 'changed' {
      const current = state;
      state = 'none';
      return current;
    },
  };
}

function fitContents(
  box: HTMLElement,
  content: HTMLElement,
  roomLimit?: Accessor<number | undefined>,
  onChanged?: () => void
) {
  const scaler = createCompositeScaler(box, content, roomLimit);
  const turn = createTurnGuard();
  return {
    read(): number | undefined {
      const before = scaler.scale();
      const result = scaler.read(false);
      const changed = result === undefined || scaler.scale() !== before;
      turn.mark(changed);
      if (changed) onChanged?.();
      return result;
    },
    step(reset: boolean): boolean {
      const seen = turn.take();
      if (!reset && seen !== 'none') return seen === 'unchanged';
      const before = scaler.scale();
      if (scaler.read(reset) === undefined) {
        scaler.read(false);
        return scaler.scale() === 1;
      }
      return scaler.scale() === before;
    },
    roomChanged: scaler.roomChanged,
    clear: scaler.clear,
  };
}

function createCompositeScaler(
  box: HTMLElement,
  content: HTMLElement,
  roomLimit?: Accessor<number | undefined>
) {
  let previousRoom: CompositeRoom | undefined;
  let scale = 1;
  const relaxations = createRelaxations(content);
  const zoom = (next: number): void => {
    if (next === scale) return;
    scale = next;
    if (next === 1) content.style.removeProperty('zoom');
    else content.style.zoom = String(next);
  };
  const fit = ({ width, height }: CompositeRoom): void => {
    if (box.scrollHeight <= height && box.scrollWidth <= width) {
      zoom(relaxations.roomierScale(width, height, scale));
      return;
    }
    relaxations.overflowed();
    const next = compositeScale(
      width,
      height,
      content.scrollWidth,
      content.scrollHeight
    );
    if (next > 0 && next < scale) zoom(next);
  };
  const read = (reset = false): number | undefined => {
    const room = compositeRoom(box, content);
    if (!room) return scale;
    const reflow = reset || needsReflow(previousRoom, room);
    previousRoom = room;
    if (reflow) {
      relaxations.forget();
      if (scale !== 1) {
        zoom(1);
        return undefined;
      }
    }
    if (
      !pendingRoomUpdate(box, roomLimit) &&
      !pendingWorkspaceRoom(room.workspace, room.height)
    )
      fit(room);
    return scale;
  };
  const roomChanged = (): boolean => {
    const room = compositeRoom(box, content);
    if (!room || !previousRoom) return false;
    const { width, height } = previousRoom;
    return room.width !== width || room.height !== height;
  };
  return { read, roomChanged, scale: () => scale, clear: () => zoom(1) };
}

const COMPOSITE_FIT_ATTRIBUTES = [
  'data-fill',
  'data-layout',
  'data-has-notice',
  'aria-expanded',
];

function observeAddedChildren(
  records: readonly MutationRecord[],
  observer: ReturnType<typeof createFitObserver>
): void {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof Element)
        observer?.observe(node, { mutations: false });
    }
  }
}

function observeCompositeChanges(
  view: Window,
  content: HTMLElement,
  observer: ReturnType<typeof createFitObserver>,
  step: (reset: boolean) => boolean
): { readonly scheduleFollowUp: () => void; readonly stop: () => void } {
  let collapsed = false;
  let remaining = 0;
  const stepper: { run(): void } = {
    run: () => {
      const reset = collapsed;
      collapsed = false;
      const settled = step(reset);
      if (!settled && remaining > 1) {
        remaining -= 1;
        scheduleFrameBatch(view, stepper.run, 'write');
      } else {
        remaining = 0;
      }
    },
  };
  const schedule = (passes = COMPOSITE_SETTLE_PASSES): void => {
    remaining = Math.max(remaining, passes);
    scheduleFrameBatch(view, stepper.run, 'write');
  };
  const scheduleFollowUp = (): void => schedule(COMPOSITE_SETTLE_PASSES - 1);
  if (typeof MutationObserver === 'undefined') {
    return {
      scheduleFollowUp,
      stop: () => cancelFrameBatch(view, stepper.run),
    };
  }
  const childObserver = new MutationObserver((records) => {
    observeAddedChildren(records, observer);
    schedule();
  });
  childObserver.observe(content, { childList: true });
  const stateObserver = new MutationObserver((records) => {
    collapsed ||= records.some(
      (record) =>
        record.attributeName === 'aria-expanded' && record.oldValue === 'true'
    );
    schedule();
  });
  stateObserver.observe(content, {
    attributes: true,
    attributeOldValue: true,
    attributeFilter: COMPOSITE_FIT_ATTRIBUTES,
    subtree: true,
  });
  return {
    scheduleFollowUp,
    stop: () => {
      childObserver.disconnect();
      stateObserver.disconnect();
      cancelFrameBatch(view, stepper.run);
    },
  };
}

export function createCompositeFit(
  region: ElementRef,
  board: ElementRef,
  roomLimit?: Accessor<number | undefined>
) {
  createEffect(
    () => [region(), board()] as const,
    ([box, content]) => {
      const view = box?.ownerDocument.defaultView;
      if (!view || !content || !box.closest('[data-game-fixed]'))
        return undefined;
      let scheduleFollowUp = (): void => undefined;
      const { read, step, clear, roomChanged } = fitContents(
        box,
        content,
        roomLimit,
        () => scheduleFollowUp()
      );
      const stop = settleBeforePaint(view, read, { passes: 1, after: true });
      const observer = createFitObserver(view, read, {
        passes: 1,
        after: true,
        roomChanged,
      });
      for (const element of [box, content, ...content.children])
        observer?.observe(element, { mutations: false });
      const changes = observeCompositeChanges(view, content, observer, step);
      scheduleFollowUp = changes.scheduleFollowUp;
      const onResize = (event: Event): void => {
        if (event.isTrusted && observer !== undefined) scheduleFitSettle(view);
        else if (read() === undefined) read();
      };
      view.addEventListener('resize', onResize);
      return () => {
        stop();
        changes.stop();
        observer?.disconnect();
        view.removeEventListener('resize', onResize);
        clear();
      };
    }
  );
}

const MAX_DOM_DEPTH = 4096;

function ancestorsOf(element: HTMLElement): readonly HTMLElement[] {
  const found: HTMLElement[] = [];
  let parent = element.parentElement;
  for (let depth = 0; parent !== null && depth < MAX_DOM_DEPTH; depth++) {
    found.push(parent);
    parent = parent.parentElement;
  }
  return found;
}

function previousSiblingsOf(
  element: Element | null | undefined
): readonly Element[] {
  const parent = element?.parentElement;
  if (!element || !parent) return [];
  const siblings = Array.from(parent.children);
  return siblings.slice(0, siblings.indexOf(element));
}

function followingSiblingsOf(
  element: Element | null | undefined
): readonly Element[] {
  const parent = element?.parentElement;
  if (!element || !parent) return [];
  const siblings = Array.from(parent.children);
  return siblings.slice(siblings.indexOf(element) + 1);
}

function contentTop(stage: HTMLElement, rect: DOMRect): number {
  let top = rect.top;
  for (const parent of ancestorsOf(stage)) top += parent.scrollTop;
  return top;
}

function belowStage(stage: HTMLElement, rect: DOMRect): number {
  const cell = stage.parentElement;
  const layout = cell?.parentElement;
  if (!cell || !layout) return 0;
  const rows = followingSiblingsOf(cell);
  if (rows.length === 0) return 0;
  const gap = Number.parseFloat(getComputedStyle(layout).rowGap) || 0;
  let below = 0;
  for (const row of rows) {
    const box = row.getBoundingClientRect();
    const under =
      box.top >= rect.bottom - 1 &&
      box.left < rect.right &&
      box.right > rect.left;
    if (box.height > 0 && under) below += box.height + gap;
  }
  return below;
}

function layoutTargets(stage: HTMLElement): ReadonlySet<Element> {
  const targets = new Set<Element>();
  for (const node of [stage, ...ancestorsOf(stage)]) {
    targets.add(node);
    for (const sibling of previousSiblingsOf(node)) targets.add(sibling);
  }
  return targets;
}

function bindViewportSquareFit(
  view: Window,
  stage: HTMLElement,
  read: () => number | undefined,
  clear: () => void
): () => void {
  let cancelSettle: (() => void) | undefined;
  let observer: ReturnType<typeof createFitObserver>;
  const attach = (): void => {
    if (observer !== undefined || cancelSettle !== undefined) return;
    cancelSettle = settleBeforePaint(view, read, { passes: 1 });
    observer = createFitObserver(view, read, { passes: 1 });
    for (const target of layoutTargets(stage)) {
      observer?.observe(target, { mutations: target === stage });
    }
    for (const row of followingSiblingsOf(stage.parentElement)) {
      observer?.observe(row);
    }
  };
  const detach = (): void => {
    cancelSettle?.();
    cancelSettle = undefined;
    observer?.disconnect();
    observer = undefined;
  };
  const syncViewport = (event?: Event): void => {
    if (view.innerWidth < BREAKPOINT_MIN_TABLET) {
      detach();
      clear();
      return;
    }
    if (cancelSettle === undefined) attach();
    else if (event?.isTrusted === true && observer !== undefined)
      scheduleFitSettle(view);
    else read();
  };
  if (view.innerWidth >= BREAKPOINT_MIN_TABLET) attach();
  else clear();
  view.addEventListener('resize', syncViewport);
  view.visualViewport?.addEventListener('resize', syncViewport);
  stage.addEventListener('ui-testing:element-layout', syncViewport);
  return () => {
    detach();
    view.removeEventListener('resize', syncViewport);
    view.visualViewport?.removeEventListener('resize', syncViewport);
    stage.removeEventListener('ui-testing:element-layout', syncViewport);
  };
}

export function createViewportSquareFit(
  root: Accessor<HTMLElement | undefined>,
  enabled: Accessor<boolean>,
  region?: Accessor<HTMLElement | undefined>,
  content?: Accessor<HTMLElement | undefined>
): Accessor<number | undefined> {
  const [limit, setLimit] = createSignal<number>();
  const fitting = createMemo(() => enabled());
  createEffect(
    () => [fitting(), root(), region?.(), content?.()] as const,
    ([on, stage, regionBox, drawnBoard]) => {
      if (!on) {
        setLimit(undefined);
        return undefined;
      }
      const view = stage?.ownerDocument.defaultView;
      if (!stage || !view || stage.closest('[data-game-fixed]') !== null) {
        setLimit(undefined);
        return undefined;
      }
      const read = () => {
        const rect =
          view.innerWidth < BREAKPOINT_MIN_TABLET
            ? null
            : stage.getBoundingClientRect();
        if (rect === null || rect.width <= 0) {
          setLimit(undefined);
          return undefined;
        }
        const box = regionBox?.offsetHeight ?? 0;
        const drawn = drawnBoard?.offsetHeight ?? 0;
        const chrome = Math.max(0, rect.height - box + drawn - rect.width);
        const height = view.visualViewport?.height ?? view.innerHeight;
        const below = belowStage(stage, rect);
        const available =
          height - contentTop(stage, rect) - chrome - below - spacing[4];
        const fit = Math.max(maxWidth.form, Math.floor(available));
        setLimit(fit);
        return fit;
      };
      return bindViewportSquareFit(view, stage, read, () =>
        setLimit(undefined)
      );
    }
  );
  return limit;
}
