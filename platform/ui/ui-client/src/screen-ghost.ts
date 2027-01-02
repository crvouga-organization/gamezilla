// @io-wall-ok timers

import { normalizePath } from '@platform/ui-shared/href';

const MAX_GHOST_STACK = 2;
const POP_CLEANUP_MS = 320;
const PUSH_FALLBACK_MS = 1200;
const STACK_SCRIM_OPACITY = 0.14;
const MODAL_SCRIM_OPACITY = 0.24;
const MODAL_RECEDE_SCALE = 0.95;
const MODAL_RECEDE_Y_PX = 8;

export type GhostPresentation = 'stack' | 'modal';

export type GhostSwipePhase = {
  readonly active: boolean;
  readonly settling: boolean;
  readonly dismissing: boolean;
  readonly progress: number;
  readonly durationMs?: number | undefined;
  readonly presentation?: GhostPresentation | undefined;
};

type ScrollOffset = { readonly top: number; readonly left: number };

type GhostNode = {
  readonly path: string;
  readonly el: HTMLDivElement;
  readonly scrim: HTMLDivElement;
};

type GhostState = {
  host: HTMLElement | undefined;
  activePush: GhostNode | null;
  activePop: GhostNode | null;
  activeSwipe: GhostNode | null;
  swipePresentation: GhostPresentation;
  pushTimer: ReturnType<typeof setTimeout> | null;
  popTimer: ReturnType<typeof setTimeout> | null;
  readonly stack: GhostNode[];
};

function isReducedMotion(host: HTMLElement): boolean {
  if (host.closest('[data-reduced-motion="true"]') !== null) return true;
  const view = host.ownerDocument.defaultView;
  return (
    view !== null &&
    typeof view.matchMedia === 'function' &&
    view.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function inlineSign(host: HTMLElement): 1 | -1 {
  const dir =
    host.closest('[dir]')?.getAttribute('dir') ??
    host.ownerDocument.documentElement.getAttribute('dir');
  return dir === 'rtl' ? -1 : 1;
}

function canAnimateHost(el: HTMLElement | undefined): el is HTMLElement {
  return (
    el !== undefined &&
    el.isConnected &&
    el.closest('[data-mode="wide"]') === null &&
    !isReducedMotion(el)
  );
}

function findActiveScreenChild(host: HTMLElement): HTMLElement | null {
  for (const child of host.children) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.hasAttribute('data-screen-ghost')) continue;
    if (child.hidden || child.style.display === 'none') continue;
    if (child.getAttribute('data-tab-active') === 'false') continue;
    return child;
  }
  return null;
}

function isHiddenSourceElement(el: Element): boolean {
  if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return true;
  if (el.hasAttribute('hidden')) return true;
  if (el.getAttribute('data-tab-active') === 'false') return true;
  return el instanceof HTMLElement && el.style.display === 'none';
}

function stripCloneAttrs(el: Element): void {
  el.removeAttribute('id');
  el.removeAttribute('name');
  el.removeAttribute('tabindex');
  el.removeAttribute('autofocus');
  el.removeAttribute('aria-live');
  el.removeAttribute('data-swipe-edge-back');
  el.removeAttribute('data-swipe-modal');
}

const MAX_CLONE_NODES = 4096;

type CanvasPair = {
  readonly src: HTMLCanvasElement;
  readonly dst: HTMLCanvasElement;
};

type CloneTask = { readonly src: Node; readonly parent: Element };

function cloneSingleNode(
  src: Node,
  canvases: CanvasPair[],
  scrolls: ScrollOffset[]
): Node | null {
  if (!(src instanceof Element)) return src.cloneNode(false);
  if (isHiddenSourceElement(src)) return null;
  const copy = src.cloneNode(false);
  if (!(copy instanceof Element)) return copy;
  stripCloneAttrs(copy);
  if (src instanceof HTMLCanvasElement && copy instanceof HTMLCanvasElement) {
    canvases.push({ src, dst: copy });
  } else if (src instanceof HTMLElement && src.classList.contains('scroll')) {
    scrolls.push({ top: src.scrollTop, left: src.scrollLeft });
  }
  return copy;
}

function enqueueChildClones(src: Node, copy: Node, stack: CloneTask[]): void {
  if (!(copy instanceof Element) || src instanceof HTMLCanvasElement) return;
  const children = src.childNodes;
  for (let i = children.length - 1; i >= 0; i -= 1) {
    const child = children[i];
    if (child !== undefined) stack.push({ src: child, parent: copy });
  }
}

function cloneVisibleSubtree(
  root: HTMLElement,
  canvases: CanvasPair[],
  scrolls: ScrollOffset[]
): Node | null {
  const rootCopy = cloneSingleNode(root, canvases, scrolls);
  if (rootCopy === null) return null;
  const stack: CloneTask[] = [];
  enqueueChildClones(root, rootCopy, stack);
  for (let step = 0; step < MAX_CLONE_NODES && stack.length > 0; step += 1) {
    const task = stack.pop();
    if (task === undefined) break;
    const copy = cloneSingleNode(task.src, canvases, scrolls);
    if (copy === null) continue;
    task.parent.appendChild(copy);
    enqueueChildClones(task.src, copy, stack);
  }
  return rootCopy;
}

function restoreCanvasBitmaps(canvases: readonly CanvasPair[]): void {
  for (const { src, dst } of canvases) {
    if (src.width <= 0 || src.height <= 0) continue;
    dst.width = src.width;
    dst.height = src.height;
    try {
      dst.getContext('2d')?.drawImage(src, 0, 0);
    } catch {
      continue;
    }
  }
}

function restoreScrollOffsets(
  ghost: GhostNode,
  scrolls: readonly ScrollOffset[]
): void {
  if (scrolls.length === 0) return;
  const dstScrolls = ghost.el.querySelectorAll<HTMLElement>('.scroll');
  const limit = Math.min(scrolls.length, dstScrolls.length);
  for (let i = 0; i < limit; i += 1) {
    const offset = scrolls[i];
    const dst = dstScrolls[i];
    if (offset === undefined || dst === undefined) continue;
    if (offset.top > 0) dst.scrollTop = offset.top;
    if (offset.left > 0) dst.scrollLeft = offset.left;
  }
}

function restoreClonedVisuals(
  ghost: GhostNode,
  canvases: readonly CanvasPair[],
  scrolls: readonly ScrollOffset[]
): void {
  restoreCanvasBitmaps(canvases);
  restoreScrollOffsets(ghost, scrolls);
}

function createGhostNode(
  host: HTMLElement,
  source: HTMLElement,
  path: string
): {
  readonly node: GhostNode;
  readonly canvases: CanvasPair[];
  readonly scrolls: ScrollOffset[];
} {
  const doc = host.ownerDocument;
  const wrapper = doc.createElement('div');
  wrapper.className = 'box absolute inset-0';
  wrapper.setAttribute('data-screen-ghost', path);
  wrapper.setAttribute('aria-hidden', 'true');
  wrapper.setAttribute('inert', '');
  wrapper.style.contain = 'layout style paint';
  const canvases: CanvasPair[] = [];
  const scrolls: ScrollOffset[] = [];
  const clone = cloneVisibleSubtree(source, canvases, scrolls);
  if (clone !== null) wrapper.append(clone);
  const scrim = doc.createElement('div');
  scrim.className = 'screenUnderlayScrim';
  scrim.setAttribute('aria-hidden', 'true');
  wrapper.append(scrim);
  return { node: { path, el: wrapper, scrim }, canvases, scrolls };
}

function resetGhostStyles(ghost: GhostNode): void {
  ghost.el.classList.remove(
    'screenUnderlay',
    'screenPopLeave',
    'screenModalLeave'
  );
  ghost.el.removeAttribute('data-underlay-state');
  ghost.el.removeAttribute('data-underlay-presentation');
  ghost.el.style.transform = '';
  ghost.el.style.transitionDuration = '';
  ghost.scrim.style.opacity = '';
  ghost.scrim.style.transitionDuration = '';
}

function detachPushGhost(state: GhostState): void {
  if (state.pushTimer !== null) {
    globalThis.clearTimeout(state.pushTimer);
    state.pushTimer = null;
  }
  if (state.activePush === null) return;
  state.activePush.el.remove();
  resetGhostStyles(state.activePush);
  state.activePush = null;
}

function detachPopGhost(state: GhostState): void {
  if (state.popTimer !== null) {
    globalThis.clearTimeout(state.popTimer);
    state.popTimer = null;
  }
  if (state.activePop === null) return;
  state.activePop.el.remove();
  state.activePop = null;
}

function detachSwipeGhost(state: GhostState): void {
  if (state.activeSwipe === null) return;
  state.activeSwipe.el.remove();
  resetGhostStyles(state.activeSwipe);
  state.activeSwipe = null;
}

function storeGhostInStack(state: GhostState, node: GhostNode): void {
  const existing = state.stack.findIndex((entry) => entry.path === node.path);
  if (existing >= 0) state.stack.splice(existing, 1);
  state.stack.push(node);
  if (state.stack.length > MAX_GHOST_STACK) {
    state.stack.splice(0, state.stack.length - MAX_GHOST_STACK);
  }
}

function captureGhostLeave(
  state: GhostState,
  direction: 'push' | 'pop',
  fromPath: string,
  presentation: GhostPresentation
): boolean {
  detachPushGhost(state);
  detachPopGhost(state);
  detachSwipeGhost(state);
  if (!canAnimateHost(state.host)) return false;
  const active = findActiveScreenChild(state.host);
  if (active === null || active.hasAttribute('data-tab-pane')) return false;
  const {
    node: ghost,
    canvases,
    scrolls,
  } = createGhostNode(state.host, active, normalizePath(fromPath));
  if (direction === 'push') {
    ghost.el.classList.add('screenUnderlay');
    ghost.el.setAttribute('data-underlay-state', 'holding');
    ghost.el.setAttribute('data-underlay-presentation', presentation);
    state.host.prepend(ghost.el);
    restoreClonedVisuals(ghost, canvases, scrolls);
    state.activePush = ghost;
    storeGhostInStack(state, ghost);
    state.pushTimer = globalThis.setTimeout(
      () => detachPushGhost(state),
      PUSH_FALLBACK_MS
    );
    return true;
  }
  ghost.el.classList.add(
    presentation === 'modal' ? 'screenModalLeave' : 'screenPopLeave'
  );
  state.host.append(ghost.el);
  restoreClonedVisuals(ghost, canvases, scrolls);
  state.activePop = ghost;
  const cleanup = (): void => detachPopGhost(state);
  ghost.el.addEventListener('animationend', cleanup, { once: true });
  state.popTimer = globalThis.setTimeout(cleanup, POP_CLEANUP_MS);
  return true;
}

export function underlayTransformFor(
  presentation: GhostPresentation,
  progress: number,
  sign: 1 | -1
): string {
  const clamped = Math.min(1, Math.max(0, progress));
  if (presentation === 'modal') {
    const scale = MODAL_RECEDE_SCALE + (1 - MODAL_RECEDE_SCALE) * clamped;
    const y = MODAL_RECEDE_Y_PX * (1 - clamped);
    return `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
  }
  const pct = -24 * (1 - clamped) * sign;
  return `translate3d(${pct.toFixed(3)}%, 0, 0)`;
}

export function underlayScrimFor(
  presentation: GhostPresentation,
  progress: number
): string {
  const clamped = Math.min(1, Math.max(0, progress));
  const max =
    presentation === 'modal' ? MODAL_SCRIM_OPACITY : STACK_SCRIM_OPACITY;
  return String(Math.round(max * (1 - clamped) * 1000) / 1000);
}

function paintSwipeGhostFrame(state: GhostState, progress: number): void {
  if (state.activeSwipe === null || state.host === undefined) return;
  const sign = inlineSign(state.host);
  state.activeSwipe.el.style.transform = underlayTransformFor(
    state.swipePresentation,
    progress,
    sign
  );
  state.activeSwipe.scrim.style.opacity = underlayScrimFor(
    state.swipePresentation,
    progress
  );
}

function ensureSwipeGhostMounted(
  state: GhostState,
  host: HTMLElement,
  targetPath: string,
  presentation: GhostPresentation
): GhostNode | null {
  if (state.activeSwipe !== null && state.activeSwipe.path === targetPath) {
    state.swipePresentation = presentation;
    return state.activeSwipe;
  }
  detachSwipeGhost(state);
  const found = state.stack.findLast((entry) => entry.path === targetPath);
  if (found === undefined) return null;
  resetGhostStyles(found);
  found.el.classList.add('screenUnderlay');
  found.el.setAttribute('data-underlay-state', 'swiping');
  found.el.setAttribute('data-underlay-presentation', presentation);
  if (found.el.parentElement !== host) host.prepend(found.el);
  state.activeSwipe = found;
  state.swipePresentation = presentation;
  return found;
}

function applySwipeGhostTransition(args: {
  readonly state: GhostState;
  readonly host: HTMLElement;
  readonly node: GhostNode;
  readonly swipe: GhostSwipePhase;
  readonly presentation: GhostPresentation;
}): void {
  const { state, host, node, swipe, presentation } = args;
  if (swipe.dismissing) {
    const dur = `${swipe.durationMs ?? 240}ms`;
    node.el.setAttribute('data-underlay-state', 'dismissing');
    node.el.style.transitionDuration = dur;
    node.el.style.transform = 'translate3d(0, 0, 0) scale(1)';
    node.scrim.style.transitionDuration = dur;
    node.scrim.style.opacity = '0';
    return;
  }
  if (swipe.settling) {
    const sign = inlineSign(host);
    node.el.setAttribute('data-underlay-state', 'settling');
    node.el.style.transitionDuration = '';
    node.el.style.transform = underlayTransformFor(presentation, 0, sign);
    node.scrim.style.transitionDuration = '';
    node.scrim.style.opacity = underlayScrimFor(presentation, 0);
    return;
  }
  node.el.setAttribute('data-underlay-state', 'swiping');
  paintSwipeGhostFrame(state, swipe.progress);
}

function syncSwipeGhost(
  state: GhostState,
  swipe: GhostSwipePhase,
  underlayPath: string | undefined
): void {
  if (!swipe.active && !swipe.settling && !swipe.dismissing) {
    detachSwipeGhost(state);
    return;
  }
  if (!canAnimateHost(state.host) || underlayPath === undefined) return;
  if (
    state.host.querySelector('[data-tab-pane][data-underlay-state]') !== null
  ) {
    detachSwipeGhost(state);
    return;
  }
  const presentation = swipe.presentation ?? 'stack';
  const node = ensureSwipeGhostMounted(
    state,
    state.host,
    normalizePath(underlayPath),
    presentation
  );
  if (node !== null) {
    applySwipeGhostTransition({
      state,
      host: state.host,
      node,
      swipe,
      presentation,
    });
  }
}

export function captureElementPopGhost(
  host: HTMLElement,
  source: HTMLElement
): (() => void) | undefined {
  if (!canAnimateHost(host) || !source.isConnected) return undefined;
  const { node: ghost, canvases, scrolls } = createGhostNode(host, source, '');
  const inner = ghost.el.firstElementChild;
  if (inner instanceof HTMLElement && inner.classList.contains('contents')) {
    inner.classList.remove('contents');
    inner.classList.add('box', 'flex-1', 'min-h-0');
  }
  ghost.el.classList.add('screenPopLeave');
  host.append(ghost.el);
  restoreClonedVisuals(ghost, canvases, scrolls);
  let removed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cleanup = (): void => {
    if (removed) return;
    removed = true;
    if (timer !== null) {
      globalThis.clearTimeout(timer);
      timer = null;
    }
    ghost.el.remove();
  };
  ghost.el.addEventListener('animationend', cleanup, { once: true });
  timer = globalThis.setTimeout(cleanup, POP_CLEANUP_MS);
  return cleanup;
}

export type ScreenGhostController = {
  readonly registerHost: (el: HTMLElement | undefined) => () => void;
  readonly captureLeave: (
    direction: 'push' | 'pop',
    fromPath: string,
    presentation?: GhostPresentation
  ) => boolean;
  readonly startPush: () => void;
  readonly finishPush: () => void;
  readonly syncSwipe: (
    swipe: GhostSwipePhase,
    underlayPath: string | undefined
  ) => void;
  readonly paintSwipeFrame: (progress: number) => void;
  readonly clearStack: () => void;
};

export function createScreenGhostController(): ScreenGhostController {
  const state: GhostState = {
    host: undefined,
    activePush: null,
    activePop: null,
    activeSwipe: null,
    swipePresentation: 'stack',
    pushTimer: null,
    popTimer: null,
    stack: [],
  };
  return {
    registerHost: (el) => {
      state.host = el;
      return () => {
        if (state.host !== el) return;
        detachPushGhost(state);
        detachPopGhost(state);
        detachSwipeGhost(state);
        state.host = undefined;
      };
    },
    captureLeave: (direction, fromPath, presentation = 'stack') =>
      captureGhostLeave(state, direction, fromPath, presentation),
    startPush: () => {
      state.activePush?.el.setAttribute('data-underlay-state', 'pushing');
    },
    finishPush: () => detachPushGhost(state),
    syncSwipe: (swipe, underlayPath) =>
      syncSwipeGhost(state, swipe, underlayPath),
    paintSwipeFrame: (progress) => paintSwipeGhostFrame(state, progress),
    clearStack: () => {
      detachSwipeGhost(state);
      state.stack.length = 0;
    },
  };
}
