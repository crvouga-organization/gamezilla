import { t } from '@lingui/core/macro';
import { SessionTerms } from '@pkgs/game-ui-client-ts/game-activity';
import {
  GameCommand,
  GameResponse,
  TurnActions,
  type TurnOperation,
} from '@pkgs/game-ui-client-ts/game-command';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Perspective } from '@pkgs/space-ui-client-ts/visit';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FrameGameMenu, useBarFacts } from './game-frame-commands-view';
import { showPlayers } from './game-frame-stage';
import {
  FrameStageConditionLine,
  FrameStatusView,
  frameStageHeldUp,
} from './game-frame-status-view';
import { GameSessionBoardLayout } from './game-session-board-layout';
import type { FramePlayProps } from './game-session-screen-view';

type Props = FramePlayProps;

function PlayLine(props: { readonly session: Props }): JSX.Element {
  const status = (): Props['status'] => {
    const line = props.session.status;
    if (line === null || !line.plainTurn) return line;
    if (line.actor === 'viewer') return { ...line, description: t`Your turn.` };
    return { ...line, description: t`Bot to move.` };
  };
  return (
    <FrameStatusView
      status={status()}
      context={props.session.record?.turns === false ? 'real-time' : 'play'}
    />
  );
}

function commandsOffered(props: Props): boolean {
  return (
    props.play.canResign ||
    (props.play.canCancel && !props.play.heldResign) ||
    props.record?.history === true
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

function companionExplainsTurn(props: Props): boolean {
  return (
    props.companion != null &&
    props.status?.plainTurn === true &&
    !frameStageHeldUp(props)
  );
}

function PlayActions(props: { readonly session: Props }): JSX.Element {
  const bar = useBarFacts(props);
  return (
    <Show
      when={!(props.session.stopped && props.session.onReopen !== undefined)}
      fallback={
        <TurnActions scope="session" name={t`Game actions`}>
          <Action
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
          ...companionItems(props.session.companion, bar.hintSpent()),
        ]}
      >
        <ClaimWinAction session={props.session} />
        <Show
          when={commandsOffered(props.session) || bar.spent()}
          fallback={
            <Perspective
              viewer="player"
              reversible={props.session.canFlip === true}
            />
          }
        >
          <FrameGameMenu session={props.session} facts={bar.facts()} />
        </Show>
        <GameResponse
          facts={bar.facts()}
          spent={bar.spent()}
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

function unseatedBot(session: Props): string | null {
  if (showPlayers(session)) return null;
  const bot = session.table.others.find((seat) => seat.holder.kind === 'bot');
  return bot?.plainName ?? null;
}

/**
 * Play Bots' board. The opponent is a bot, so there is no draw to offer
 * and nobody else watches the table.
 */
export function PlayBotsStagePlace(props: {
  readonly session: Props;
}): JSX.Element {
  return (
    <GameSessionBoardLayout
      session={props.session}
      facts={
        <SessionTerms
          status={props.session.status}
          opponent={unseatedBot(props.session)}
        />
      }
      turnExplained={companionExplainsTurn(props.session)}
      statusLine={
        <Show
          when={!frameStageHeldUp(props.session)}
          fallback={
            <FrameStageConditionLine
              stopped={props.session.stopped}
              connection={props.session.connection}
              play={props.session.play}
              people={props.session.people}
            />
          }
        >
          <PlayLine session={props.session} />
        </Show>
      }
      actions={<PlayActions session={props.session} />}
    />
  );
}
