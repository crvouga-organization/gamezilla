// @io-wall-ok platform
import type {
  AnimateTransform,
  BoardMotionEnvironment,
} from '@platform/chess-board-shared/board-motion';
import { isLowEndDevice } from '@platform/chess-board-shared/board-motion';
import {
  useOptionalVisibilityPort,
  type VisibilityPort,
} from '@platform/clock-client/solid';
import { createMediaQuery } from '@platform/ui-client/media-query';
import { useOptionalReducedMotion } from '@platform/ui-client/theme-context';
import { easing } from '@platform/ui-shared/motion';
import { createContext, createSignal, onCleanup, useContext } from 'solid-js';

const BoardMotionContext = createContext<BoardMotionEnvironment | null>(null);

export const BoardMotionProvider = BoardMotionContext;

const SLIDE_EASING = easing.standard;

function webAnimate(): AnimateTransform | null {
  if (typeof Element === 'undefined') return null;
  if (typeof Element.prototype.animate !== 'function') return null;
  return (element, from, to, durationMs) => {
    const animation = element.animate(
      [{ transform: from }, { transform: to }],
      { duration: durationMs, easing: SLIDE_EASING }
    );
    animation.finished.catch(() => undefined);
    return {
      cancel: () => animation.cancel(),
      onFinish: (callback) => {
        animation.onfinish = callback;
      },
    };
  };
}

function hiddenSignal(visibility?: VisibilityPort): () => boolean {
  if (visibility === undefined) return () => false;
  const [hidden, setHidden] = createSignal(!visibility.isVisible());
  const unsub = visibility.subscribe(() => {
    setHidden(!visibility.isVisible());
  });
  onCleanup(unsub);
  return hidden;
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export function createWallMotionEnvironment(
  reducedMotion?: () => boolean,
  visibility?: VisibilityPort
): BoardMotionEnvironment {
  return {
    animate: webAnimate(),
    prefersReducedMotion:
      reducedMotion ?? createMediaQuery(REDUCED_MOTION_QUERY),
    lowEnd: isLowEndDevice(globalThis.navigator),
    hidden: hiddenSignal(visibility),
    paintedTransform: (element) =>
      element.ownerDocument.defaultView?.getComputedStyle(element).transform ??
      '',
  };
}

export function useBoardMotionEnvironment(): BoardMotionEnvironment {
  const existing = useContext(BoardMotionContext);
  if (existing !== null) return existing;
  return createWallMotionEnvironment(
    useOptionalReducedMotion(),
    useOptionalVisibilityPort()
  );
}
