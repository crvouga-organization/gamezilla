import { t } from '@lingui/core/macro';
import { GameChoiceGrid } from '@pkgs/game-ui-client-ts/game-choice-grid';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { createFrameChoices } from './game-frame-choice';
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
export function EntryDock(props: {
  readonly session: Pick<FramePlaceProps, 'onChallenge'>;
  readonly settings: FriendSettings;
}): JSX.Element {
  return (
    <PreparationStep task="opening">
      <GameCommand
        intent="open-table"
        label={
          props.settings.local ? (
            <Trans>Start game</Trans>
          ) : (
            <Trans>Open table for anyone here</Trans>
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

export function useFriendSettings(props: {
  readonly session: FramePlaceProps;
}) {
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
export function FriendOptions(props: {
  session: FramePlaceProps;
  choices: ReturnType<typeof useFriendSettings>;
}): JSX.Element {
  const { where, time, setWhere, setTime, settings } = props.choices;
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
            { key: 'local', label: t`One device`, testid: 'game-local' },
          ]}
        />
      </Show>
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
      <Show when={props.session.canCreate && props.session.entry?.clock}>
        <GameChoiceGrid
          label={<Trans>Time control</Trans>}
          value={time()}
          onChange={setTime}
          choices={clocks.map(({ key, minutes, increment }) => ({
            value: key,
            title: minutes === 0 ? t`Untimed` : key,
            detail:
              minutes === 0
                ? t`No clock`
                : increment
                  ? t`${minutes} min + ${increment} sec`
                  : t`${minutes} min`,
            dataSet: { testid: 'game-clock-' + key },
          }))}
        />
      </Show>
    </>
  );
}
