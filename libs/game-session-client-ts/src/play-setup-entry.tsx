import { t } from '@lingui/core/macro';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { ClockChoice, createClockChoice } from './clock-choice';
import { FriendInvitees } from './friend-invitees';
import {
  FrameAgreedSections,
  FramePrimaryOption,
  primaryRuleOption,
} from './game-frame-agreed-view';
import { createFrameChoices } from './game-frame-choice';
import type { FrameInvitee } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';
import { PlayFriendPersonRow } from './play-friend-person-row';
import type { FriendSettings } from './use-game-session-choices';

export function EntryDock(props: {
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
      title={
        <Show
          when={props.listed.length > 0}
          fallback={<Trans>People in this space</Trans>}
        >
          <Trans>Invite someone here to play</Trans>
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
            description={<Trans>Nobody else is here yet.</Trans>}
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
              name={t`Invite ${invitee().plainName} to play`}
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

export function useFriendSettings(props: {
  readonly session: FramePlaceProps;
}) {
  const [where, setWhere] = createSignal('space');
  const clock = createClockChoice();
  const local = () =>
    props.session.entry?.local === true && where() === 'local';
  const settings = (): FriendSettings | null => {
    const selection = props.session.entry?.clock
      ? clock.selection()
      : undefined;
    if (selection === null) return null;
    return {
      local: local(),
      minutes: selection?.minutes ?? 0,
      increment: selection?.increment ?? 0,
    };
  };
  return { where, setWhere, settings, local, clock };
}
function FriendEntryRules(props: {
  readonly session: FramePlaceProps;
}): JSX.Element {
  const entryRules = () => {
    const options = props.session.setup?.options;
    return options && options.groups.length > 0
      ? { ...options, clock: null }
      : null;
  };
  const promoted = () =>
    props.session.quickStart ? primaryRuleOption(entryRules()) : null;
  return (
    <Show when={props.session.canCreate ? entryRules() : null}>
      {(options) => (
        <>
          <Show when={props.session.quickStart}>
            <FramePrimaryOption
              options={options()}
              onChoose={props.session.onChoose}
            />
          </Show>
          <FrameAgreedSections
            options={options()}
            excludeOptionId={promoted()?.id}
            onChoose={props.session.onChoose}
          />
        </>
      )}
    </Show>
  );
}

type FriendChoices = {
  session: FramePlaceProps;
  choices: ReturnType<typeof useFriendSettings>;
};

/** How the game with a friend is played: on which devices and on what clock. */
export function FriendTerms(props: FriendChoices): JSX.Element {
  const { where, setWhere } = props.choices;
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
        <ClockChoice choices={props.choices.clock} />
      </Show>
      <FriendEntryRules session={props.session} />
    </>
  );
}

/** Who is here to play: each one press from a game with them. */
export function FriendOpponents(props: FriendChoices): JSX.Element {
  return (
    <Show
      when={
        props.session.canCreate && !props.choices.local()
          ? props.session.opponents
          : null
      }
    >
      {(people) => (
        <Opponents
          settings={props.choices.settings()}
          session={props.session}
          listed={people()}
        />
      )}
    </Show>
  );
}
