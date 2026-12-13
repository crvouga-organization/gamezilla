import { GameSetupMode } from '@libs/spaces-client-ts/game-setup-mode';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import {
  PlayConditions,
  PreparationStep,
} from '@pkgs/game-ui-client-ts/game-subject';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { createFrameChoices } from './game-frame-choice';
import { FrameLobbyPage } from './game-frame-shell';
import type { FrameInvitee } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';
import { PlayFriendPersonRow } from './play-friend-person-row';

function EntryDock(props: {
  readonly session: Pick<FramePlaceProps, 'opponents' | 'onChoose' | 'mode'>;
}): JSX.Element {
  return (
    <PreparationStep
      task="opening"
      progress={
        <Narrative
          purpose="instruction"
          update="event"
          testId="play-friend-entry-line"
        >
          <Show
            when={(props.session.opponents?.length ?? 0) > 0}
            fallback={
              <Trans>
                Open a table, then people in this space take its seats.
              </Trans>
            }
          >
            <Trans>Invite someone, or open a table anyone here can join.</Trans>
          </Show>
        </Narrative>
      }
    >
      <GameCommand
        intent="open-table"
        label={<Trans>Open table</Trans>}
        run={() =>
          props.session.onChoose({
            operation: 'create',
            mode: props.session.mode,
          })
        }
        dataSet={{ testid: 'game-session-create' }}
      />
    </PreparationStep>
  );
}

function Opponents(
  props: {
    readonly session: Pick<FramePlaceProps, 'people' | 'onChallenge'>;
  } & { readonly listed: readonly FrameInvitee[] }
): JSX.Element {
  const choices = createFrameChoices(() => undefined);
  return (
    <Collection
      scope="topic"
      title={
        <Show
          when={props.listed.length > 0}
          fallback={<Trans>People in this space</Trans>}
        >
          <Trans>People in this space · {props.listed.length}</Trans>
        </Show>
      }
      dataSet={{ testid: 'play-friend-opponents' }}
    >
      <Show
        when={props.listed.length > 0}
        fallback={
          <Entry
            behavior="read"
            title={<Trans>Nobody else is in this space yet</Trans>}
            description={<Trans>Open a table, then share the space.</Trans>}
            dataSet={{ testid: 'play-friend-nobody' }}
          />
        }
      >
        <For each={props.listed}>
          {(invitee) => (
            <PlayFriendPersonRow
              choices={choices}
              id="play-friend-challenge"
              invitee={invitee}
              people={props.session.people}
              caption={<Trans>Invite to play</Trans>}
              operation={() => props.session.onChallenge(invitee.person)}
            />
          )}
        </For>
      </Show>
    </Collection>
  );
}

/**
 * Play a Friend before any game: what the game is, then the people in the
 * space, each one press from a game with them, and Open table for a table
 * anyone here may sit at. Opening this screen creates nothing. Someone who
 * may not open a table is told the host does.
 */
export function PlaySetupEntry(props: {
  readonly session: FramePlaceProps;
}): JSX.Element {
  return (
    <FrameLobbyPage
      status={props.session.status}
      error={props.session.error}
      phase={props.session.phase}
      connection={props.session.connection}
      screenId={props.session.mode}
      dock={
        <Show when={props.session.canCreate}>
          <EntryDock session={props.session} />
        </Show>
      }
    >
      <GameSetupMode />
      <PlayConditions
        play="friends"
        phase="entry"
        name={props.session.title}
        goal={props.session.goal}
      />
      <Show when={props.session.canCreate ? props.session.opponents : null}>
        {(people) => <Opponents session={props.session} listed={people()} />}
      </Show>
      <Show when={!props.session.canCreate}>
        <Alert severity="neutral">
          <Trans>Waiting for the host to start a game.</Trans>
        </Alert>
      </Show>
      {props.session.otherGame}
    </FrameLobbyPage>
  );
}
