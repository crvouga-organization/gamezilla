import { GameSetupMode } from '@libs/spaces-client-ts/game-setup-mode';
import { t } from '@lingui/core/macro';
import { GameActionButton } from '@pkgs/game-ui-client-ts/game-action-button';
import {
  GameLobbyDock,
  GameModeCard,
} from '@pkgs/game-ui-client-ts/game-lobby';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { ChipGroup } from '@pkgs/ui-root-client-ts/chip-group';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { Notice } from '@pkgs/ui-root-client-ts/notice';
import { Text } from '@pkgs/ui-root-client-ts/text';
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

function EntryDock(
  props: FramePlaceProps & { settings: FriendSettings }
): JSX.Element {
  return (
    <GameLobbyDock>
      <GameActionButton
        variant="solid"
        size="lg"
        title={
          props.settings.local ? (
            <Trans>Start game</Trans>
          ) : (
            <Trans>Play in this space</Trans>
          )
        }
        operation={() => props.onChallenge(undefined, props.settings)}
        dataSet={{ testid: 'game-session-create' }}
      />
    </GameLobbyDock>
  );
}

function Opponents(
  props: FramePlaceProps & {
    settings: FriendSettings;
    readonly listed: readonly FrameInvitee[];
  }
): JSX.Element {
  const choices = createFrameChoices(() => undefined);
  return (
    <MenuSection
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
          <MenuRow
            onClick={props.onShare}
            title={<Trans>Invite a friend</Trans>}
            caption={<Trans>Share this space so a friend can join.</Trans>}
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
              people={props.people}
              caption={<Trans>Invite to play</Trans>}
              operation={() =>
                props.onChallenge(invitee.person, props.settings)
              }
            />
          )}
        </For>
      </Show>
    </MenuSection>
  );
}

export function PlaySetupEntry(props: FramePlaceProps): JSX.Element {
  const [where, setWhere] = createSignal('space');
  const [time, setTime] = createSignal('none');
  const settings = (): FriendSettings => {
    const selection = props.entry?.clock
      ? clocks.find((item) => item.key === time())
      : undefined;
    return {
      local: props.entry?.local === true && where() === 'local',
      minutes: selection?.minutes ?? 0,
      increment: selection?.increment ?? 0,
    };
  };
  return (
    <FrameLobbyPage
      {...props}
      screenId={props.mode}
      dock={
        <Show when={props.canCreate}>
          <EntryDock {...props} settings={settings()} />
        </Show>
      }
    >
      <GameSetupMode />
      <GameModeCard
        eyebrow={
          <>
            <Trans>Play with friends</Trans>
            {'\u00a0· '}
            <Text variant="inherit" testId="play-friend-unrated">
              <Trans>Unrated</Trans>
            </Text>
          </>
        }
        title={props.title}
        summary={props.goal}
        dataSet={{ testid: 'play-friend-mode' }}
      />
      <Show when={props.canCreate && props.entry?.local}>
        <ChipGroup
          label={<Trans>Play on</Trans>}
          selected={where()}
          onSelect={setWhere}
          options={[
            { key: 'space', label: t`Separate devices` },
            { key: 'local', label: t`One device` },
          ]}
        />
      </Show>
      <Show when={props.canCreate && props.entry?.clock}>
        <ChipGroup
          label={<Trans>Time control</Trans>}
          selected={time()}
          onSelect={setTime}
          options={clocks.map(({ key, minutes }) => ({
            key,
            label: minutes === 0 ? t`Untimed` : key,
          }))}
        />
      </Show>
      <Show
        when={props.canCreate && !settings().local ? props.opponents : null}
      >
        {(people) => (
          <Opponents {...props} settings={settings()} listed={people()} />
        )}
      </Show>
      <Show when={!props.canCreate}>
        <Notice>
          <Trans>Waiting for the host to start a game.</Trans>
        </Notice>
      </Show>
      {props.otherGame}
    </FrameLobbyPage>
  );
}
