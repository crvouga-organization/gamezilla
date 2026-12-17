import {
  afterPaint,
  useOptionalFramePort,
  useTimers,
} from '@pkgs/clock-client-ts/solid';
import { createSignal, onCleanup } from 'solid-js';

export function useShownChoice() {
  const frame = useOptionalFramePort();
  const timers = useTimers();
  const [opening, setOpening] = createSignal<string | undefined>(undefined);
  let stop = (): void => undefined;
  onCleanup(() => stop());
  const openAfterShowing = (choice: string, open: () => void): void => {
    stop();
    setOpening(choice);
    stop = afterPaint(frame, timers, () => {
      setOpening(undefined);
      open();
    });
  };
  return { opening, openAfterShowing };
}
