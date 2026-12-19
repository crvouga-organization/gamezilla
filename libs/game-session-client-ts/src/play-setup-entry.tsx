import {
  GameSetupMode,
  useSetupGameName,
} from '@libs/spaces-client-ts/game-setup-mode';
import { t } from '@lingui/core/macro';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { PlayConditions } from '@pkgs/game-ui-client-ts/game-subject';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { ClockTimeFields, validClock } from './clock-time-fields';
import { FriendInvitees } from './friend-invitees';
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
  readonly session: Pick<FramePlaceProps, 'onChallenge'>;
  readonly settings: FriendSettings | null;
}): JSX.Element {
  return (
    <PreparationStep task="opening">
      <GameCommand
        intent="open-table"
        label={
          props.settings?.local ? (
            <Trans>Start game</Trans>
          ) : (
            <Trans>Open table for anyone here</Trans>
          )
        }
        disabled={!props.settings}
        run={() =>
          props.settings
            ? props.session.onChallenge(undefined, props.settings)
            : Promise.resolve()
        }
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
    readonly settings: FriendSettings | null;
  } & { readonly listed: readonly FrameInvitee[] }
): JSX.Element {
  const choices = createFrameChoices(() => undefined);
  return (
    <Collection
      scope="topic"
      title={<Trans>People in this space</Trans>}
      dataSet={{ testid: 'play-friend-opponents' }}
    >
      <Show
        when={props.listed.length > 0}
        fallback={
          <Entry
            behavior="open"
            whenAvailable={props.session.onShare}
            title={<Trans>Invite a friend</Trans>}
            dataSet={{ testid: 'play-friend-nobody' }}
          />
        }
      >
        <FriendInvitees listed={props.listed} testId="play-friend-search">
          {(invitee) => (
            <PlayFriendPersonRow
              choices={choices}
              id="play-friend-challenge"
              invitee={
                props.settings ? invitee() : { ...invitee(), disabled: true }
              }
              people={props.session.people}
              caption={<Trans>Invite to play</Trans>}
              operation={() =>
                props.settings
                  ? props.session.onChallenge(invitee().person, props.settings)
                  : Promise.resolve()
              }
            />
          )}
        </FriendInvitees>
      </Show>
    </Collection>
  );
}

function useFriendSettings(props: { readonly session: FramePlaceProps }) {
  const [where, setWhere] = createSignal('space');
  const [time, setTime] = createSignal('none');
  const [minutes, setMinutes] = createSignal('5');
  const [increment, setIncrement] = createSignal('0');
  const local = () =>
    props.session.entry?.local === true && where() === 'local';
  const settings = (): FriendSettings | null => {
    if (props.session.entry?.clock && time() === 'custom') {
      if (!validClock(minutes(), increment())) return null;
      return {
        local: local(),
        minutes: Number(minutes()),
        increment: Number(increment()),
      };
    }
    const selection = props.session.entry?.clock
      ? clocks.find((item) => item.key === time())
      : undefined;
    return {
      local: local(),
      minutes: selection?.minutes ?? 0,
      increment: selection?.increment ?? 0,
    };
  };
  return {
    where,
    time,
    setWhere,
    setTime,
    settings,
    local,
    minutes,
    setMinutes,
    increment,
    setIncrement,
  };
}
function FriendTime(props: { choices: ReturnType<typeof useFriendSettings> }) {
  const { time, setTime, minutes, setMinutes, increment, setIncrement } =
    props.choices;
  return (
    <>
      <Choice
        purpose="mode"
        label={<Trans>Time control</Trans>}
        value={time()}
        change={setTime}
        options={[
          ...clocks.map(({ key, minutes }) => ({
            key,
            label: minutes === 0 ? t`Untimed` : key,
            testid: 'friend-time-' + key,
          })),
          { key: 'custom', label: t`Custom`, testid: 'friend-time-custom' },
        ]}
      />
      <Show when={time() === 'custom'}>
        <ClockTimeFields
          minutes={minutes()}
          increment={increment()}
          onMinutes={setMinutes}
          onIncrement={setIncrement}
        />
      </Show>
    </>
  );
}

function FriendOptions(props: {
  session: FramePlaceProps;
  choices: ReturnType<typeof useFriendSettings>;
}): JSX.Element {
  const { where, setWhere, settings } = props.choices;
  return (
    <>
      <Show when={props.session.canCreate && props.session.entry?.local}>
        <Choice
          purpose="mode"
          label={<Trans>Play on</Trans>}
          value={where()}
          change={setWhere}
          options={[
            { key: 'space', label: t`Separate devices` },
            {
              key: 'local',
              label: t`One device`,
              testid: 'friend-device-local',
            },
          ]}
        />
      </Show>
      <Show when={props.session.canCreate && props.session.entry?.clock}>
        <FriendTime choices={props.choices} />
      </Show>
      <Show
        when={
          props.session.canCreate && !props.choices.local()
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
    </>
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
  const gameName = useSetupGameName();
  const choices = useFriendSettings(props);
  return (
    <FrameLobbyPage
      status={props.session.status}
      error={props.session.error}
      phase={props.session.phase}
      connection={props.session.connection}
      screenId={props.session.mode}
      dock={
        <Show when={props.session.canCreate}>
          <EntryDock session={props.session} settings={choices.settings()} />
        </Show>
      }
    >
      <PlayConditions
        play="friends"
        phase="entry"
        name={gameName ?? props.session.title}
      />
      <GameSetupMode />
      <FriendOptions session={props.session} choices={choices} />
      <Show when={!props.session.canCreate}>
        <Alert severity="neutral">
          <Trans>Waiting for the host to start a game.</Trans>
        </Alert>
      </Show>
      {props.session.otherGame}
    </FrameLobbyPage>
  );
}
