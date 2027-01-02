import {
  LiveSpacePillReservation,
  useActivityLocation,
  useAppFrameDockedPill,
} from '@platform/ui-client/app-bar';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

/**
 * The row a `Resume` will take above the tab bar, held empty while the
 * person's live spaces are still being read, so the pill arriving later does
 * not push the screen's last controls up. It gives way to the pill, and is
 * for a phone only: a wide screen puts the pill inside the bar.
 */
export function ResumePlace(props: {
  readonly expected: boolean;
}): JSX.Element {
  const location = useActivityLocation();
  const resumeShown = useAppFrameDockedPill();
  return (
    <Show when={props.expected && location() === 'dock' && !resumeShown()}>
      <LiveSpacePillReservation />
    </Show>
  );
}
