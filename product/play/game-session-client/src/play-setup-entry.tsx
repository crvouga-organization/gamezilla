import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import { GameCommand } from '@product/game-ui-client/game-command';
import { PreparationStep } from '@product/game-ui-client/game-menu-screen';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { BotSeatChoice } from './bot-seat-choice';
import { ClockChoice, createClockChoice } from './clock-choice';
import {
  FrameAgreedSections,
  FramePrimaryOption,
  primaryRuleOption,
} from './game-frame-agreed-view';
import type { FramePlaceProps } from './game-session-screen-view';
import type { FriendSettings } from './use-game-session-choices';

export function FriendDraftAction(props: {
  readonly session: Pick<FramePlaceProps, 'onChallenge'>;
  readonly settings: FriendSettings | null;
  readonly local: boolean;
  readonly invite?: (() => void) | undefined;
}): JSX.Element {
  return (
    <PreparationStep task="opening">
      <Show when={props.invite}>
        {(invite) => (
          <Action
            purpose="primary"
            scope="lobby"
            label={<Trans>Invite a friend</Trans>}
            run={() => invite()()}
            dataSet={{ testid: 'game-session-invite' }}
          />
        )}
      </Show>
      <GameCommand
        intent="open-table"
        quiet={props.invite !== undefined}
        label={
          props.local ? <Trans>Start game</Trans> : <Trans>I'm ready</Trans>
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
  const promoted = () => primaryRuleOption(entryRules());
  return (
    <Show when={props.session.canCreate ? entryRules() : null}>
      {(options) => (
        <>
          <FramePrimaryOption
            options={options()}
            onChoose={props.session.onChoose}
          />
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
        <SetupChoice
          dataSet={{ testid: 'friend-device' }}
          label={t`Play on`}
          value={where()}
          change={setWhere}
          options={[
            {
              key: 'space',
              label: t`Separate devices`,
              testid: 'friend-device-space',
            },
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
      <For keyed={false} each={props.session.setup?.seats}>
        {(seat) => (
          <Show when={seat().choices?.bots && !seat().reserved}>
            <BotSeatChoice
              seat={seat()}
              friends
              choose={(input) => {
                void props.session.onChoose(input).catch(() => undefined);
              }}
            />
          </Show>
        )}
      </For>
    </>
  );
}
