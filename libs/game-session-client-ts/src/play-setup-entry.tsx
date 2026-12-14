import { GameSetupMode } from '@libs/spaces-client-ts/game-setup-mode';
import { t } from '@lingui/core/macro';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { PlayConditions } from '@pkgs/game-ui-client-ts/game-subject';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { createFrameChoices } from './game-frame-choice';
import { FrameLobbyPage } from './game-frame-shell';
import type { FrameInvitee } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';
import { PlayFriendPersonRow } from './play-friend-person-row';
import type { FriendSettings } from './use-game-session-choices';

const clocks = [
  { key: 'none', minutes: 0, increment: 0 },
  { key: '3+2', minutes: 3, increment: 2 },
  { key: '5+0', minutes: 5, increment: 0 },
  { key: '10+0', minutes: 10, increment: 0 },
];
function EntryDock(props: {
  readonly session: Pick<FramePlaceProps, 'opponents' | 'onChallenge'>;
  readonly settings: FriendSettings;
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
        label={
          props.settings.local ? (
            <Trans>Start game</Trans>
          ) : (
            <Trans>Play in this space</Trans>
          )
        }
        run={() => props.session.onChallenge(undefined, props.settings)}
        dataSet={{ testid: 'game-session-create' }}
      />
    </PreparationStep>
  );
}

function Opponents(
  props: {
    readonly session: Pick<
      FramePlaceProps,
      'people' | 'onChallenge' | 'onShare'
    >;
    readonly settings: FriendSettings;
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
            behavior="open"
            whenAvailable={props.session.onShare}
            title={<Trans>Invite a friend</Trans>}
            description={<Trans>Share this space so a friend can join.</Trans>}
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
              operation={() =>
                props.session.onChallenge(invitee.person, props.settings)
              }
            />
          )}
        </For>
      </Show>
    </Collection>
  );
}

function EntryPreferences(props: {
  session: FramePlaceProps;
  where: string;
  time: string;
  setWhere: (key: string) => void;
  setTime: (key: string) => void;
}): JSX.Element {
  return (
    <>
      {' '}
      <Show when={props.session.canCreate && props.session.entry?.local}>
        <Choice
          purpose="mode"
          label={<Trans>Play on</Trans>}
          value={props.where}
          change={props.setWhere}
          options={[
            { key: 'space', label: t`Separate devices` },
            { key: 'local', label: t`One device` },
          ]}
        />
      </Show>
      <Show when={props.session.canCreate && props.session.entry?.clock}>
        <Choice
          purpose="mode"
          label={<Trans>Time control</Trans>}
          value={props.time}
          change={props.setTime}
          options={clocks.map(({ key, minutes }) => ({
            key,
            label: minutes === 0 ? t`Untimed` : key,
          }))}
        />
      </Show>
    </>
  );
}
function useFriendSettings(props: { readonly session: FramePlaceProps }) {
  const [where, setWhere] = createSignal('space');
  const [time, setTime] = createSignal('none');
  const settings = (): FriendSettings => {
    const selection = props.session.entry?.clock
      ? clocks.find((item) => item.key === time())
      : undefined;
    return {
      local: props.session.entry?.local === true && where() === 'local',
      minutes: selection?.minutes ?? 0,
      increment: selection?.increment ?? 0,
    };
  };
  return { where, time, setWhere, setTime, settings };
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
  const { where, time, setWhere, setTime, settings } = useFriendSettings(props);
  return (
    <FrameLobbyPage
      status={props.session.status}
      error={props.session.error}
      phase={props.session.phase}
      connection={props.session.connection}
      screenId={props.session.mode}
      dock={
        <Show when={props.session.canCreate}>
          <EntryDock session={props.session} settings={settings()} />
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
      <EntryPreferences
        session={props.session}
        where={where()}
        time={time()}
        setWhere={setWhere}
        setTime={setTime}
      />
      <Show
        when={
          props.session.canCreate && !settings().local
            ? props.session.opponents
            : null
        }
      >
        {(people) => (
          <Opponents
            settings={settings()}
            session={props.session}
            listed={people()}
          />
        )}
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
