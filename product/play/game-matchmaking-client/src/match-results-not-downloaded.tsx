import { Trans } from '@platform/lingui-solid-client/macro';
import { Failure } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

/**
 * Why the person's match results are not on this device, worded the same in
 * the match activity and the leaderboard: offline until they reconnect, or a
 * download that failed and can be tried again.
 */
export function MatchResultsNotDownloaded(props: {
  readonly sync: 'offline' | 'failed';
  readonly onRetry: () => Promise<unknown>;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.sync === 'offline'}>
        <Failure
          read="absent"
          scope="section"
          title={<Trans>Your match results aren’t on this device yet</Trans>}
          offline
          retry={props.onRetry}
        />
      </Match>
      <Match when={props.sync === 'failed'}>
        <Failure
          read="absent"
          scope="section"
          title={<Trans>Match results couldn’t load</Trans>}
          retry={props.onRetry}
        />
      </Match>
    </Switch>
  );
}
