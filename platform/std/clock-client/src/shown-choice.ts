import { createSignal, onCleanup } from 'solid-js';
import { afterPaint, useOptionalClockContext } from './solid';

export function useShownChoice() {
  const time = useOptionalClockContext();
  const [opening, setOpening] = createSignal<string | undefined>(undefined);
  let pendingChoice: string | undefined;
  let stop = (): void => undefined;
  onCleanup(() => {
    pendingChoice = undefined;
    stop();
  });
  const openAfterShowing = (choice: string, open: () => void): void => {
    if (pendingChoice === choice) return;
    stop();
    const timers = time?.timers;
    if (timers === undefined) {
      pendingChoice = undefined;
      open();
      return;
    }
    pendingChoice = choice;
    setOpening(choice);
    stop = afterPaint(time?.frame, timers, () => {
      pendingChoice = undefined;
      setOpening(undefined);
      open();
    });
  };
  return { opening, openAfterShowing };
}
