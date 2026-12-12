import type { DenialView } from '@libs/permissions-client-ts/denial-surface-view';
import { DenialSurfaceView } from '@libs/permissions-client-ts/denial-surface-view';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Alert, Alerts } from '@pkgs/ui-root-client-ts/semantic-alert';
import { Narrative, Phrase } from '@pkgs/ui-root-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

function RefusalNotice(props: {
  readonly error: string;
  readonly searching: boolean | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.searching === true}
      fallback={
        <Alert severity="error" dataSet={{ testid: 'multiplayer-error' }}>
          <Trans>That didn't go through.</Trans> {props.error}
        </Alert>
      }
    >
      <Alert severity="error" dataSet={{ testid: 'multiplayer-error' }}>
        <Trans>
          Couldn't stop the search. You're still looking for an opponent. Press
          Stop to try again.
        </Trans>
      </Alert>
    </Show>
  );
}

function OfflineNotice(): JSX.Element {
  return (
    <Alert
      severity="warning"
      cause="offline"
      dataSet={{ testid: 'multiplayer-offline' }}
    >
      <Phrase purpose="citation" update="event">
        <Trans>
          You're offline. Matchmaking picks up where it was when the connection
          returns.
        </Trans>
      </Phrase>
    </Alert>
  );
}

/**
 * Above the game: a command the person may not give (finishing the current
 * game first, signing in), a refused command, and being offline.
 */
export function MultiplayerNotices(props: {
  readonly denial: DenialView | undefined;
  readonly error: string | null;
  readonly online: boolean;
  /** A search is running: a refusal then is about stopping it. */
  readonly searching?: boolean | undefined;
  /**
   * A game in play: no connection is said on its status line instead (a
   * search says it in its own card).
   */
  readonly playing?: boolean | undefined;
  /**
   * The home's dock says no connection, and why searching is refused, over
   * its command instead.
   */
  readonly docked?: boolean | undefined;
  /**
   * Shown on the game's own screen, whose alerts already float in its own
   * stack: a second stack there would leave the first an empty card.
   */
  readonly inGame?: boolean | undefined;
}): JSX.Element {
  const alerts = (): JSX.Element => (
    <>
      <Show when={props.error}>
        {(error) => (
          <RefusalNotice error={error()} searching={props.searching} />
        )}
      </Show>
      <Show
        when={
          !props.online &&
          props.playing !== true &&
          props.searching !== true &&
          props.docked !== true
        }
      >
        <OfflineNotice />
      </Show>
    </>
  );
  return (
    <>
      <Show when={props.docked === true ? undefined : props.denial}>
        {(denied) => <DenialSurfaceView denial={denied()} />}
      </Show>
      <Show
        when={props.inGame === true}
        fallback={
          <Alerts scope="page" lifetime="event">
            {alerts()}
          </Alerts>
        }
      >
        {alerts()}
      </Show>
    </>
  );
}

/** No connection, on a matched game's status line beside its commands. */
export function MultiplayerOfflineLine(): JSX.Element {
  return (
    <Narrative
      purpose="turn"
      meaning="warning"
      update="event"
      testId="multiplayer-offline"
    >
      <Trans>Offline. Your move waits for the connection.</Trans>
    </Narrative>
  );
}
