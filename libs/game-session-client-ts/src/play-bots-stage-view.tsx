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
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FrameGameMenu, sessionFacts } from './game-frame-commands-view';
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
    props.play.canCancel ||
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

function coachItems(coach: Props['coach']): readonly TurnOperation[] {
  if (coach === null || coach === undefined) return [];
  return [
    {
      id: 'hint',
      label: t`Hint`,
      intent: 'coach-hint',
      testId: 'play-bots-hint',
      run: coach.onHint,
      enabled: coach.canHint,
    },
  ];
}

function coachExplainsTurn(props: Props): boolean {
  return (
    props.coach != null &&
    props.status?.plainTurn === true &&
    props.connection !== 'offline-local' &&
    !frameStageHeldUp(props)
  );
}

function PlayActions(props: { readonly session: Props }): JSX.Element {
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
          ...coachItems(props.session.coach),
        ]}
      >
        <ClaimWinAction session={props.session} />
        <GameResponse
          facts={sessionFacts(props.session)}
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
        <Show
          when={commandsOffered(props.session)}
          fallback={
            <Perspective
              viewer="player"
              reversible={props.session.canFlip === true}
            />
          }
        >
          <FrameGameMenu session={props.session} />
        </Show>
      </TurnActions>
    </Show>
  );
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
      facts={<SessionTerms status={props.session.status} />}
      turnExplained={coachExplainsTurn(props.session)}
      statusLine={
        <>
          <Show when={props.session.connection === 'offline-local'}>
            <Narrative purpose="annotation" update="event">
              <Trans>
                You're offline. Your game against the bot can continue.
              </Trans>
            </Narrative>
          </Show>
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
        </>
      }
      actions={<PlayActions session={props.session} />}
    />
  );
}
