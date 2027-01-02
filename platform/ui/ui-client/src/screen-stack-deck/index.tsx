import { foregroundInput } from '@platform/clock-client/display-refresh';
import {
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyRenderEffect,
} from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createSignal,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { KeepAlivePane } from '../screen-focus/index';
import { captureElementPopGhost } from '../screen-ghost';
import { useOptionalReducedMotion } from '../theme-context/index';
import { useLayoutMode } from '../use-layout-mode';

const DECK_PUSH_MS = 320;
const DECK_POP_MS = 280;

export type ScreenStackDeckProps = {
  /** True when the kept-alive root screen is active; false when detail is shown. */
  readonly showingRoot: Accessor<boolean>;
  /** Stable identifier for the kept-alive root pane. */
  readonly rootId: string;
  /** KeepAlive sizing policy for the root pane (`'viewport'` or `'content'`). */
  readonly rootSize?: 'viewport' | 'content' | undefined;
  /** Root screen content, mounted once and kept alive while detail screens open. */
  readonly root: () => JSX.Element;
  /** Detail screen content shown when `showingRoot()` is false. */
  readonly children: JSX.Element;
};

type DeckPhase = 'pushLeaving' | 'popReturning' | undefined;

function useDeckPopGhost(args: {
  readonly showingRoot: Accessor<boolean>;
  readonly canAnimate: () => boolean;
  readonly hostEl: () => HTMLDivElement | undefined;
  readonly detailEl: () => HTMLDivElement | undefined;
}): () => void {
  let stopGhost: (() => void) | undefined;
  const clearGhost = (): void => {
    stopGhost?.();
    stopGhost = undefined;
  };
  onCleanup(clearGhost);
  createSteadyRenderEffect(args.showingRoot, (atRoot, wasAtRoot) => {
    clearGhost();
    if (wasAtRoot !== false || !atRoot || !args.canAnimate()) return;
    const host = untrack(args.hostEl);
    const detail = untrack(args.detailEl);
    if (
      host !== undefined &&
      detail !== undefined &&
      detail.childElementCount > 0
    ) {
      stopGhost = captureElementPopGhost(host, detail);
    }
  });
  return clearGhost;
}

function useDeckMotion(args: {
  readonly showingRoot: Accessor<boolean>;
  readonly hostEl: () => HTMLDivElement | undefined;
  readonly detailEl: () => HTMLDivElement | undefined;
}) {
  const mode = useLayoutMode();
  const reduced = useOptionalReducedMotion();
  const frame = untrack(useOptionalFramePort);
  const timers = untrack(useOptionalTimers);
  const [rootMounted, setRootMounted] = createSignal(untrack(args.showingRoot));
  const [rootPhase, setRootPhase] = createSignal<DeckPhase>(undefined);
  const [detailAnim, setDetailAnim] = createSignal<string | undefined>(
    undefined
  );
  const canAnimate = (): boolean =>
    untrack(mode) !== 'wide' &&
    untrack(() => reduced?.()) !== true &&
    frame?.synchronizedWithPaint === true &&
    timers !== undefined;
  const clearGhost = useDeckPopGhost({ ...args, canAnimate });
  let stopTimer: (() => void) | undefined;
  let stopHold: (() => void) | undefined;
  const clearEffect = (): void => {
    stopTimer?.();
    stopTimer = undefined;
    stopHold?.();
    stopHold = undefined;
  };
  onCleanup(clearEffect);
  createSteadyEffect(args.showingRoot, (atRoot, wasAtRoot) => {
    if (atRoot) setRootMounted(true);
    clearEffect();
    setRootPhase(undefined);
    setDetailAnim(undefined);
    if (wasAtRoot === undefined || wasAtRoot === atRoot || !canAnimate()) {
      return;
    }
    stopHold = foregroundInput()?.hold();
    setRootPhase(atRoot ? 'popReturning' : 'pushLeaving');
    if (!atRoot) setDetailAnim('screenPushEnter');
    const id = timers?.setTimeout(
      () => {
        stopTimer = undefined;
        clearGhost();
        clearEffect();
        setRootPhase(undefined);
        setDetailAnim(undefined);
      },
      atRoot ? DECK_POP_MS : DECK_PUSH_MS
    );
    stopTimer = () => timers?.clearTimeout(id);
  });
  return { rootMounted, rootPhase, detailAnim };
}

/**
 * Product-agnostic root/detail screen stack deck.
 *
 * Keeps the root view mounted so returning from a detail view takes one frame,
 * keeps the root visible as a dimmed sliding underlay during push so the
 * background is never blank, and animates outgoing detail views left-to-right
 * off the stack on pop.
 */
export function ScreenStackDeck(props: ScreenStackDeckProps): JSX.Element {
  const [hostEl, setHostEl] = createSignal<HTMLDivElement>();
  const [detailEl, setDetailEl] = createSignal<HTMLDivElement>();
  const { rootMounted, rootPhase, detailAnim } = useDeckMotion({
    showingRoot: () => props.showingRoot(),
    hostEl,
    detailEl,
  });
  const contentSized = () => props.rootSize === 'content';
  const transitioning = () =>
    rootPhase() !== undefined || detailAnim() !== undefined;
  const clipViewport = () =>
    !contentSized() || !props.showingRoot() || transitioning();
  return (
    <div
      ref={setHostEl}
      class={
        clipViewport()
          ? 'box flex-1 min-h-0 relative overflow-clip'
          : 'box relative'
      }
      style={
        !clipViewport() && contentSized() ? { flex: '1 0 auto' } : undefined
      }
    >
      <Show when={rootMounted()}>
        <KeepAlivePane
          active={props.showingRoot}
          paneId={props.rootId}
          size={props.rootSize}
          deckPhase={rootPhase}
        >
          {props.root()}
        </KeepAlivePane>
      </Show>
      <div
        ref={setDetailEl}
        class={[
          props.showingRoot() ? 'contents' : 'box flex-1 min-h-0',
          detailAnim(),
        ]}
      >
        {props.children}
      </div>
    </div>
  );
}
