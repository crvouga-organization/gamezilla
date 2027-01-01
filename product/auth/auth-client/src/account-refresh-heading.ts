import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import { createUniqueId } from 'solid-js';

function focusResult(id: string): void {
  const label = document.getElementById(id);
  const result = label?.closest<HTMLElement>('h2, h3, h4') ?? label;
  if (!result) return;
  commitNavigation(
    'within-page',
    () => {
      result.tabIndex = -1;
    },
    { replacement: result, restoreTo: result }
  );
  if (document.activeElement === result)
    result.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'instant',
    });
}

/** Only a requested refresh should hand off focus when its button goes away. */
export function useAccountRefreshHeading(
  ready: () => boolean,
  account?: () => string
) {
  const id = `account-result-${createUniqueId()}`;
  const active = useScreenActive();
  const [requested, setRequested] = createSteadySignal(
    () => (active() ? account?.() : null),
    () => false
  );
  createSteadyEffect(
    () => requested() && active() && ready(),
    (finished) => {
      if (!finished) return;
      setRequested(false);
      focusResult(id);
    }
  );
  return {
    id,
    requested,
    request: () => setRequested(true),
    cancel: () => setRequested(false),
  };
}
