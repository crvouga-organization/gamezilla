import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { PlaySession } from '@product/game-ui-client/game-activity';
import { GameCommand, TurnActions } from '@product/game-ui-client/game-command';

import { type JSX, mergeProps } from '@solidjs/web';
import { createMemo, createUniqueId, Show } from 'solid-js';
import type { MultiplayerBoardSlot } from './matchmaking-screen-view';
import type {
  MultiplayerGameCommands,
  MultiplayerGameView,
} from './multiplayer-game-view';
import { MatchMoveMenu } from './multiplayer-move-list';
import {
  type MultiplayerPlaceFrame,
  MultiplayerStagePlace,
} from './multiplayer-place-frame';
import {
  MultiplayerResultCard,
  type MultiplayerResultShown,
} from './multiplayer-result-card';

type ResultProps = MultiplayerPlaceFrame & {
  readonly title: string;
  /** The seats around the board on the final position. */
  readonly board: MultiplayerBoardSlot;
  readonly reactions?: JSX.Element;
  /** How the game ended, why, and the rating change: the screen's announcement. */
  readonly result: MultiplayerResultShown | undefined;
  readonly reporting: boolean;
  readonly game: MultiplayerGameView;
  readonly commands: MultiplayerGameCommands;
  readonly commandBlock: 'device' | 'offline' | null;
  readonly onMoves: () => void;
  readonly onReport: () => void;
};

type ResultActions = ResultProps & {
  readonly disabledReasonId: string | undefined;
};

function useResultActions(props: ResultProps): ResultActions {
  const reasonId = createUniqueId();
  return mergeProps(props, {
    get disabledReasonId() {
      return props.commandBlock === null ? undefined : reasonId;
    },
  });
}

function ResultRestriction(props: {
  readonly match: ResultActions;
}): JSX.Element {
  return (
    <Show when={props.match.disabledReasonId}>
      {(id) => (
        <Supplement purpose="description" id={id()}>
          {props.match.commandBlock === 'device'
            ? t`This device needs control of the space to use this action.`
            : t`Reconnect to use this action.`}
        </Supplement>
      )}
    </Show>
  );
}

function AcceptRematchButton(props: {
  readonly match: Pick<ResultActions, 'commands' | 'disabledReasonId' | 'game'>;
}): JSX.Element {
  return (
    <GameCommand
      intent="accept-rematch"
      run={props.match.commands.acceptRematch}
      disabled={props.match.disabledReasonId !== undefined}
      describedBy={props.match.disabledReasonId}
      label={
        <>
          <Trans>
            Accept
            <Supplement purpose="description">
              {' '}
              the multiplayer rematch
            </Supplement>
          </Trans>
          <Show when={props.match.game.rematchVotes}>
            {(votes) => (
              <>
                {' '}
                ({votes().agreed}/{votes().total})
              </>
            )}
          </Show>
        </>
      }
      dataSet={{ testid: 'multiplayer-accept-rematch' }}
    />
  );
}

function RematchOfferedIndicator(props: {
  readonly match: Pick<ResultProps, 'game'>;
}): JSX.Element {
  return (
    <Action
      purpose="alternative"
      task="accept"
      disabled
      label={
        <Show
          when={props.match.game.rematchVotes}
          fallback={<Trans>Rematch offered</Trans>}
        >
          {(votes) => (
            <Trans>
              Rematch offered ({votes().agreed}/{votes().total})
            </Trans>
          )}
        </Show>
      }
      dataSet={{ testid: 'multiplayer-rematch-offered' }}
    />
  );
}

function RematchSecondary(props: {
  readonly match: ResultActions;
}): JSX.Element {
  return (
    <Show
      when={props.match.game.rematch === 'answer'}
      fallback={
        <Show
          when={props.match.game.rematch === 'offered'}
          fallback={
            <Show when={props.match.game.rematch === 'offer'}>
              <GameCommand
                intent="request-rematch"
                run={props.match.commands.offerRematch}
                disabled={props.match.disabledReasonId !== undefined}
                describedBy={props.match.disabledReasonId}
                label={
                  <Trans>
                    <Supplement purpose="description">
                      Offer a multiplayer{' '}
                    </Supplement>
                    Rematch
                  </Trans>
                }
                dataSet={{ testid: 'multiplayer-offer-rematch' }}
              />
            </Show>
          }
        >
          <RematchOfferedIndicator match={props.match} />
        </Show>
      }
    >
      <GameCommand
        intent="decline-rematch"
        run={props.match.commands.declineRematch}
        disabled={props.match.disabledReasonId !== undefined}
        describedBy={props.match.disabledReasonId}
        label={
          <Trans>
            Decline
            <Supplement purpose="description">
              {' '}
              the multiplayer rematch
            </Supplement>
          </Trans>
        }
        dataSet={{ testid: 'multiplayer-decline-rematch' }}
      />
    </Show>
  );
}

function NewOpponent(props: {
  readonly match: Pick<ResultActions, 'game' | 'commands' | 'disabledReasonId'>;
}): JSX.Element {
  const many = () => props.match.game.players > 2;
  const clock = () => props.match.game.timeControl;
  return (
    <Show when={props.match.game.newOpponent}>
      <GameCommand
        intent="find-opponent"
        rematchOffered={false}
        run={props.match.commands.newOpponent}
        disabled={props.match.disabledReasonId !== undefined}
        describedBy={props.match.disabledReasonId}
        label={
          <>
            <Show
              when={many()}
              fallback={
                <Trans>
                  <Supplement purpose="description">Find a </Supplement>New
                  opponent
                </Trans>
              }
            >
              <Trans>
                <Supplement purpose="description">Find </Supplement>New players
              </Trans>
            </Show>
            <Show when={clock()}>{(control) => <> · {control()}</>}</Show>
          </>
        }
        dataSet={{ testid: 'multiplayer-new-opponent' }}
      />
    </Show>
  );
}

function Review(props: {
  readonly match: Pick<ResultProps, 'game' | 'onMoves'>;
}): JSX.Element {
  const played = (): boolean =>
    (props.match.game.moves?.moves.length ?? 0) > 0 ||
    props.match.game.record !== null;
  return (
    <Show when={played()}>
      <Action
        purpose="alternative"
        label={<Trans>Review</Trans>}
        name={
          props.match.game.moves === null ? t`Game record` : t`Review moves`
        }
        task="history"
        run={() => props.match.onMoves()}
        dataSet={{ testid: 'multiplayer-open-moves', kind: 'board-tool' }}
      />
    </Show>
  );
}

function Flip(props: {
  readonly match: Pick<ResultProps, 'game' | 'commands'>;
}): JSX.Element {
  return (
    <Show when={props.match.game.flip}>
      {(flip) => (
        <Action
          purpose="alternative"
          label={<Trans>Flip board</Trans>}
          task="flip-board"
          selected={flip().flipped}
          run={props.match.commands.flip}
          dataSet={{ testid: 'multiplayer-flip-board', kind: 'board-tool' }}
        />
      )}
    </Show>
  );
}

function Report(props: {
  readonly match: Pick<ResultActions, 'game' | 'onReport' | 'disabledReasonId'>;
}): JSX.Element {
  return (
    <Show when={props.match.game.reportable.length > 0}>
      <Action
        purpose="alternative"
        label={<Trans>Report</Trans>}
        name={t`Report unfair play`}
        task="report"
        disabled={props.match.disabledReasonId !== undefined}
        describedBy={props.match.disabledReasonId}
        run={() => props.match.onReport()}
        dataSet={{ testid: 'multiplayer-report', kind: 'board-tool' }}
      />
    </Show>
  );
}

function ResultPrimaryAction(props: {
  readonly match: ResultActions;
}): JSX.Element {
  return (
    <Show
      when={props.match.game.rematch === 'answer'}
      fallback={<NewOpponent match={props.match} />}
    >
      <AcceptRematchButton match={props.match} />
    </Show>
  );
}

function ResultCommands(props: {
  readonly match: ResultActions;
  readonly dialog?: boolean;
}): JSX.Element {
  const reply = () => props.dialog && props.match.game.rematch === 'answer';
  const phase = () => {
    const { rematch, newOpponent } = props.match.game;
    return newOpponent && (rematch === 'offer' || rematch === 'offered')
      ? 'rematch-available'
      : rematch;
  };
  return (
    <>
      <TurnActions
        scope="result"
        name={t`What next`}
        dataSet={{ phase: phase() }}
      >
        <RematchSecondary match={props.match} />
        <Show when={!reply()}>
          <Review match={props.match} />
          <Report match={props.match} />
        </Show>
        <Show when={!props.dialog}>
          <Flip match={props.match} />
        </Show>
      </TurnActions>
      <Show when={reply()}>
        <Report match={props.match} />
      </Show>
    </>
  );
}

/** An incoming rematch takes precedence over a new search. The board retains its tools. */
export function MultiplayerResultView(props: ResultProps): JSX.Element {
  const actions = useResultActions(props);
  const reactions = createMemo(() => props.reactions);
  return (
    <MultiplayerStagePlace
      stage={props.stage}
      boardPending={props.boardPending}
      clock={props.clock}
      target={props.target}
      stakes={props.stakes}
      title={props.title}
      boardMenu={<MatchMoveMenu match={props} />}
    >
      <PlaySession
        task="match-result"
        controlsCovered={props.reporting}
        seats={props.game.players}
        notices={props.notices}
        status={null}
        outcome={<MultiplayerResultCard result={props.result} />}
        next={<ResultPrimaryAction match={actions} />}
        commands={<ResultCommands match={actions} />}
        resultCommands={
          <>
            <ResultCommands match={actions} dialog />
            <Show when={reactions()}>
              {(content) => (
                <Section purpose="alternativeActions" name={t`Reactions`}>
                  {content()}
                </Section>
              )}
            </Show>
          </>
        }
      >
        {props.board({})}
      </PlaySession>
      <ResultRestriction match={actions} />
    </MultiplayerStagePlace>
  );
}
