import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { PlaySession } from '@product/game-ui-client/game-activity';
import { GameCommand, TurnActions } from '@product/game-ui-client/game-command';

import { type JSX, mergeProps } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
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
        <Show
          when={props.match.game.rematchVotes}
          fallback={
            <Trans>
              Accept
              <Supplement purpose="description">
                {' '}
                the multiplayer rematch
              </Supplement>
            </Trans>
          }
        >
          {(votes) => (
            <Trans>
              Accept the multiplayer rematch ({votes().agreed}/{votes().total})
            </Trans>
          )}
        </Show>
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
  const beside = () => props.match.game.rematch === 'answer';
  return (
    <Show when={props.match.game.newOpponent}>
      <GameCommand
        intent="find-opponent"
        rematchOffered={beside()}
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
            <Show when={clock()}>
              {(control) => (
                <Show when={beside()} fallback={<> · {control()}</>}>
                  <Supplement purpose="description"> · {control()}</Supplement>
                </Show>
              )}
            </Show>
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

/**
 * The matched game is over: the whole final position, held still, and
 * beside it (under it on a phone) a card that says how it ended and what
 * it did to the person's rating. Then one bar: a new opponent at the same
 * clock, a rematch, and the moves, which also sit beside a wide board.
 */
export function MultiplayerResultView(props: ResultProps): JSX.Element {
  const actions = useResultActions(props);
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
        seats={props.game.players}
        notices={props.notices}
        status={null}
        outcome={
          <Show when={props.result}>
            <MultiplayerResultCard result={props.result} />
            <Show when={props.reactions}>
              {(reactions) => (
                <Section purpose="alternativeActions" name={t`Reactions`}>
                  {reactions()}
                </Section>
              )}
            </Show>
          </Show>
        }
        next={<ResultPrimaryAction match={actions} />}
        commands={
          <TurnActions
            scope="result"
            name={t`What next`}
            dataSet={{
              phase:
                props.game.newOpponent &&
                (props.game.rematch === 'offer' ||
                  props.game.rematch === 'offered')
                  ? 'rematch-available'
                  : props.game.rematch,
            }}
          >
            <RematchSecondary match={actions} />
            <Show when={props.game.rematch === 'answer'}>
              <NewOpponent match={actions} />
            </Show>
            <Review match={props} />
            <Flip match={props} />
            <Report match={actions} />
          </TurnActions>
        }
      >
        {props.board({})}
      </PlaySession>
      <ResultRestriction match={actions} />
    </MultiplayerStagePlace>
  );
}
