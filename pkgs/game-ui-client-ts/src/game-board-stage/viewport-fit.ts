import {
  createFitObserver,
  scheduleFitSettle,
  settleBeforePaint,
} from '@pkgs/ui-root-client-ts/observe-element-resize';
import { BREAKPOINT_MIN_TABLET } from '@pkgs/ui-root-shared-ts/breakpoints';
import { spacing } from '@pkgs/ui-root-shared-ts/scale';
import { maxWidth } from '@pkgs/ui-root-shared-ts/sizes';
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

function workspaceFillState(
  content: HTMLElement
): 'pending' | 'filled' | 'none' {
  const workspace = content.querySelector('[data-word-tile-workspace]');
  if (workspace === null) return 'none';
  return workspace.hasAttribute('data-fill') ? 'filled' : 'pending';
}

const SMALLEST_RELAXATION = 0.01;

function drawnHeight(content: HTMLElement): number {
  let top = Number.POSITIVE_INFINITY;
  let bottom = 0;
  for (const child of content.children) {
    if (!(child instanceof HTMLElement) || child.offsetHeight === 0) continue;
    top = Math.min(top, child.offsetTop);
    bottom = Math.max(
      bottom,
      child.offsetTop + Math.max(child.offsetHeight, child.scrollHeight)
    );
  }
  return bottom > top ? bottom - top : content.scrollHeight;
}

function roomierScale(
  box: HTMLElement,
  content: HTMLElement,
  scale: number
): number {
  if (scale === 1) return scale;
  const next = compositeScale(
    box.clientWidth,
    box.clientHeight,
    0,
    drawnHeight(content)
  );
  return next - scale > SMALLEST_RELAXATION ? next : scale;
}

function createRelaxations(content: HTMLElement) {
  let refused = Number.POSITIVE_INFINITY;
  let trying: number | null = null;
  const fitsItself = (): boolean =>
    content.querySelector('[data-board-fits="itself"]') !== null;
  return {
    allowed: (): boolean => drawnHeight(content) < refused,
    tried: (): void => {
      trying = drawnHeight(content);
      if (fitsItself()) refused = trying;
    },
    overflowed: (): void => {
      if (trying !== null) refused = trying;
      trying = null;
    },
    held: (): void => {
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

function pendingWorkspaceRoom(content: HTMLElement, height: number): boolean {
  const workspace = content.querySelector<HTMLElement>(
    '[data-word-tile-workspace][data-fill="true"]'
  );
  if (workspace === null) return false;
  const room = Number.parseFloat(
    workspace.style.getPropertyValue('--word-tile-room')
  );
  return Number.isFinite(room) && room > height;
}

function pendingCompositeRoom(
  box: HTMLElement,
  content: HTMLElement,
  height: number,
  roomLimit?: Accessor<number | undefined>
): boolean {
  return (
    pendingRoomUpdate(box, roomLimit) || pendingWorkspaceRoom(content, height)
  );
}

function fitContents(
  box: HTMLElement,
  content: HTMLElement,
  roomLimit?: Accessor<number | undefined>
) {
  let width = 0;
  let height = 0;
  let scale = 1;
  let fills = false;
  const relaxations = createRelaxations(content);
  const zoom = (next: number): void => {
    scale = next;
    if (next === 1) content.style.removeProperty('zoom');
    else content.style.zoom = String(next);
  };
  const relax = (): void => {
    relaxations.held();
    if (!relaxations.allowed()) return;
    const next = roomierScale(box, content, scale);
    if (next === scale) return;
    relaxations.tried();
    zoom(next);
  };
  const boxChanged = (reset: boolean, filling: boolean): boolean =>
    reset ||
    filling !== fills ||
    width !== box.clientWidth ||
    height !== box.clientHeight;
  return (reset = false) => {
    const state = workspaceFillState(content);
    if (state === 'pending') return scale;
    const filling = state === 'filled';
    if (boxChanged(reset, filling)) {
      fills = filling;
      width = box.clientWidth;
      height = box.clientHeight;
      const wasZoomed = scale !== 1;
      zoom(1);
      relaxations.forget();
      if (wasZoomed) return undefined;
    }
    if (scale === 1 && pendingCompositeRoom(box, content, height, roomLimit))
      return scale;
    if (box.scrollHeight <= height && box.scrollWidth <= width) {
      relax();
      return scale;
    }
    relaxations.overflowed();
    const next = compositeScale(
      width,
      height,
      content.scrollWidth,
      content.scrollHeight
    );
    if (next > 0 && next < scale) zoom(next);
    return scale;
  };
}

const COMPOSITE_FIT_ATTRIBUTES = [
  'data-fill',
  'data-layout',
  'data-has-notice',
  'aria-expanded',
];

const COMPOSITE_SETTLE_PASSES = 6;

type ReadFit = (reset?: boolean) => number | undefined;

function settleFit(read: ReadFit, reset: boolean): void {
  let previous = read(reset);
  for (let pass = 1; pass < COMPOSITE_SETTLE_PASSES; pass++) {
    const next = read();
    if (next === previous) return;
    previous = next;
  }
}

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
  read: ReadFit
): () => void {
  let frame: number | null = null;
  let collapsed = false;
  const schedule = (): void => {
    if (frame !== null) return;
    frame = view.requestAnimationFrame(() => {
      frame = null;
      settleFit(read, collapsed);
      collapsed = false;
    });
  };
  if (typeof MutationObserver === 'undefined') return () => undefined;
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
  return () => {
    childObserver.disconnect();
    stateObserver.disconnect();
    if (frame !== null) view.cancelAnimationFrame(frame);
    frame = null;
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
      const read = fitContents(box, content, roomLimit);
      const stop = settleBeforePaint(view, read, { after: true });
      const observer = createFitObserver(view, read, { after: true });
      for (const element of [box, content, ...content.children])
        observer?.observe(element, { mutations: false });
      const stopChanges = observeCompositeChanges(
        view,
        content,
        observer,
        read
      );
      const onResize = (event: Event): void => {
        if (event.isTrusted && observer !== undefined) scheduleFitSettle(view);
        else read();
      };
      view.addEventListener('resize', onResize);
      return () => {
        stop();
        stopChanges();
        observer?.disconnect();
        view.removeEventListener('resize', onResize);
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

function contentTop(stage: HTMLElement): number {
  let top = stage.getBoundingClientRect().top;
  for (const parent of ancestorsOf(stage)) top += parent.scrollTop;
  return top;
}

function belowStage(stage: HTMLElement, rect: DOMRect): number {
  const cell = stage.parentElement;
  const layout = cell?.parentElement;
  if (!cell || !layout) return 0;
  const gap = Number.parseFloat(getComputedStyle(layout).rowGap) || 0;
  let below = 0;
  for (const row of followingSiblingsOf(cell)) {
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
    cancelSettle = settleBeforePaint(view, read);
    observer = createFitObserver(view, read);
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
    if (observer === undefined) attach();
    else if (event?.isTrusted === true) scheduleFitSettle(view);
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
          height - contentTop(stage) - chrome - below - spacing[4];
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
