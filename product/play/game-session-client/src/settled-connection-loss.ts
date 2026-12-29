import { useTimers } from '@platform/clock-client/solid';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';

export const CONNECTION_LOSS_SETTLE_MS = 3_000;

export function createSettledConnectionLoss(
  lost: Accessor<boolean>
): Accessor<boolean> {
  const timers = useTimers();
  const gone = createMemo(lost);
  const [settled, setSettled] = createSignal(false);
  createEffect(gone, (isLost) => {
    if (!isLost) {
      setSettled(false);
      return;
    }
    const timer = timers.setTimeout(
      () => setSettled(true),
      CONNECTION_LOSS_SETTLE_MS
    );
    return () => timers.clearTimeout(timer);
  });
  return () => gone() && settled();
}

export function createLossAfterFirstConnection(
  lost: Accessor<boolean>,
  arriving: Accessor<boolean> = () => false
): Accessor<boolean> {
  const settled = createSettledConnectionLoss(lost);
  const [connectedOnce, setConnectedOnce] = createSignal(false);
  createEffect(lost, (isLost) => {
    if (!isLost) setConnectedOnce(true);
  });
  return () => lost() && (settled() || !(connectedOnce() || arriving()));
}
