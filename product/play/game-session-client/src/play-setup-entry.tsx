import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { GameCommand } from '@product/game-ui-client/game-command';
import { PreparationStep } from '@product/game-ui-client/game-menu-screen';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { createClockChoice } from './clock-choice';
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
  const [where, setWhere] = createSignal<'space' | 'local'>('space');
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
