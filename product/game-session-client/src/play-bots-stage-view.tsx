import { t } from '@lingui/core/macro';
import {
  GameCommand,
  GameResponse,
  TurnActions,
  type TurnOperation,
} from '@platform/game-ui-client/game-command';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FramePlayMenu, useBarFacts } from './game-frame-commands-view';
import { FramePlayLine } from './game-frame-play-line';
import { showPlayers } from './game-frame-stage';
import {
  FrameFacts,
  GameSessionBoardLayout,
} from './game-session-board-layout';
import { GameSessionSetupActions } from './game-session-private-setup';
import type { FramePlayProps } from './game-session-screen-view';

type Props = FramePlayProps;

function commandsOffered(props: Props, history: boolean): boolean {
  return (
    props.play.canResign ||
    (props.play.canCancel && !props.play.heldResign) ||
    history
  );
}

function ClaimWinAction(props: {
  readonly session: Pick<Props, 'play' | 'onChoose'>;
}): JSX.Element {
  return (
    <Show when={props.session.play.canClaimWin}>
      <GameCommand
        intent="claim-win"
        label={<Trans>Claim the win</Trans>}
        dataSet={{ testid: 'play-bots-claim-win' }}
        run={() => props.session.onChoose({ operation: 'claimWin' })}
      />
    </Show>
  );
}

function companionItems(
  companion: Props['companion'],
  spent: boolean
): readonly TurnOperation[] {
  const hint = {
    id: 'hint',
    label: t`Hint`,
    intent: 'companion-hint',
  } as const;
  if (spent)
    return [
      {
        ...hint,
        testId: 'play-bots-hint-spent',
        run: () => undefined,
        enabled: false,
      },
    ];
  if (companion === null || companion === undefined) return [];
  return [
    {
      ...hint,
      testId: 'play-bots-hint',
      run: companion.onHint,
      enabled: companion.canHint,
    },
  ];
}

function lessonItems(learn: Props['onLearn']): readonly TurnOperation[] {
  if (learn === undefined) return [];
  return [
    {
      id: 'learn',
      label: t`How to play`,
      intent: 'learn',
      testId: 'play-bots-learn',
      run: learn,
      enabled: true,
    },
  ];
}

function BotTurnActions(props: {
  readonly session: Props;
  readonly bar: ReturnType<typeof useBarFacts>;
}): JSX.Element {
  return (
    <Show
      when={!(props.session.stopped && props.session.onReopen !== undefined)}
      fallback={
        <TurnActions scope="session" name={t`Game actions`}>
          <Action
            purpose="primary"
            label={<Trans>Reopen game</Trans>}
            task="play"
            run={() => props.session.onReopen?.()}
            dataSet={{ testid: 'play-bots-reopen' }}
          />
        </TurnActions>
      }
    >
      <TurnActions
        scope="session"
        name={t`Game actions`}
        operations={[
          ...props.session.play.sessionActions,
          ...companionItems(
            props.session.viewerSide === null ? null : props.session.companion,
            props.bar.hintSpent()
          ),
          ...lessonItems(props.session.onLearn),
        ]}
      >
        <ClaimWinAction session={props.session} />
        <FramePlayMenu
          session={props.session}
          offered={commandsOffered(props.session, props.bar.history())}
          bar={props.bar}
        />
        <GameResponse
          facts={props.bar.facts()}
          spent={props.bar.spent()}
          resign={() => props.session.onConfirm('resign')}
        />
        <Show when={props.session.play.heldResign}>
          <Action
            purpose="alternative"
            label={<Trans>Resign</Trans>}
            task="resign"
            disabled
            dataSet={{ testid: 'play-bots-resign-held' }}
          />
        </Show>
      </TurnActions>
    </Show>
  );
}

function PlayActions(props: { readonly session: Props }): JSX.Element {
  const bar = useBarFacts(props);
  return (
    <Show
      when={props.session.playSetup}
      fallback={<BotTurnActions session={props.session} bar={bar} />}
    >
      {(playSetup) => (
        <>
          <GameSessionSetupActions
            playSetup={playSetup()}
            offline={props.session.connection === 'needed'}
            onRandomSetup={props.session.onRandomSetup}
            onChooseSetup={() =>
              props.session.onChooseSetup?.() ?? Promise.resolve()
            }
          />
          <FramePlayMenu
            session={props.session}
            offered={commandsOffered(props.session, bar.history())}
            bar={bar}
          />
        </>
      )}
    </Show>
  );
}

function unseatedBot(session: Props): string | null {
  if (showPlayers(session)) return null;
  const bot = session.table.others.find((seat) => seat.holder.kind === 'bot');
  return bot?.plainName ?? null;
}

/**
 * Play Bots' board. The host plays against a bot while space guests watch.
 */
export function PlayBotsStagePlace(props: {
  readonly session: Props;
}): JSX.Element {
  return (
    <GameSessionBoardLayout
      session={props.session}
      facts={
        <FrameFacts
          status={props.session.status}
          watchers={props.session.watchers}
          opponent={unseatedBot(props.session)}
        />
      }
      statusLine={<FramePlayLine session={props.session} />}
      actions={<PlayActions session={props.session} />}
    />
  );
}
