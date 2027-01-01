import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { Alert, Alerts } from '@platform/ui-semantic-client/semantic-state';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { TurnUpdate } from '@product/game-ui-client/game-command';
import { AbsenceWait } from '@product/game-ui-client/return-to-game';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { MatchAbsence } from './multiplayer-game-view';

export function MoveFeedback(props: {
  readonly error: string | null;
}): JSX.Element {
  return (
    <Show when={props.error}>
      {(reason) => (
        <Narrative purpose="metadata" update="event" testId="multiplayer-error">
          <Trans>That didn't go through.</Trans> {reason()}
        </Narrative>
      )}
    </Show>
  );
}

function OfflineNotice(): JSX.Element {
  return (
    <Alert cause="offline" dataSet={{ testid: 'multiplayer-offline' }}>
      <Phrase purpose="citation" update="event">
        <Trans>Matchmaking resumes when connected.</Trans>
      </Phrase>
    </Alert>
  );
}

/**
 * Above the game: a command the person may not give (finishing the current
 * game first, signing in), a refused command, and being offline.
 */
export function MultiplayerNotices(props: {
  readonly error: string | null;
  readonly online: boolean;
  /** A running search reports which command failed and what is still active. */
  readonly searching?: boolean | undefined;
  /**
   * Players have a turn status that reports lost connections. Spectators
   * have no turn, so they still need the connection notice.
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
  const session = useSpaceSessionStatus();
  const alerts = (): JSX.Element => (
    <>
      <Show when={props.error}>
        {(error) => (
          <Alert severity="error" dataSet={{ testid: 'multiplayer-error' }}>
            <Show when={!props.searching}>
              <Trans>That didn't go through.</Trans>{' '}
            </Show>
            {error()}
          </Alert>
        )}
      </Show>
      <Show
        when={
          !props.online &&
          (props.playing !== true || session?.readOnly === true) &&
          props.searching !== true &&
          props.docked !== true
        }
      >
        <OfflineNotice />
      </Show>
    </>
  );
  return (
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
  );
}

/** No connection, on a matched game's status line beside its commands. */
export function MultiplayerOfflineLine(props: {
  readonly finished: boolean;
  readonly answering: boolean;
  readonly absence?: MatchAbsence | null | undefined;
}): JSX.Element {
  const wording = () =>
    props.finished ? 'finished' : props.answering ? 'answering' : 'playing';
  return (
    <TurnUpdate
      event="condition"
      warning
      testId="multiplayer-offline"
      wording={wording()}
      deadline={
        props.absence?.who === 'viewer' ? (
          <Show when={props.absence}>
            {(absence) => (
              <AbsenceWait absence={absence()} deadline={absence().deadline} />
            )}
          </Show>
        ) : undefined
      }
      title={
        <Switch
          fallback={<Trans>Offline. Reconnect to continue playing.</Trans>}
        >
          <Match when={props.finished}>
            <Trans>Connect to find an opponent.</Trans>
          </Match>
          <Match when={props.answering}>
            <Trans>Offline. Reconnect to answer the draw offer.</Trans>
          </Match>
          <Match when={props.absence?.who === 'viewer'}>
            <Supplement purpose="description">
              <Trans>Offline. Reconnect to continue playing.</Trans>
            </Supplement>
          </Match>
        </Switch>
      }
    />
  );
}
