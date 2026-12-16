import {
  CompanionResultGuidance,
  type CompanionReview,
} from '@libs/game-session-client-ts/companion-review-view';
import { t } from '@lingui/core/macro';
import {
  GameInformation,
  PendingPlayfield,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import { GameCommand, TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { MultiplayerBoardSlot } from './matchmaking-screen-view';
import type {
  MultiplayerGameCommands,
  MultiplayerGameView,
} from './multiplayer-game-view';
import { MultiplayerMoveList } from './multiplayer-move-list';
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
  readonly board: MultiplayerBoardSlot | undefined;
  /** How the game ended, why, and the rating change: the screen's announcement. */
  readonly result: MultiplayerResultShown | undefined;
  readonly game: MultiplayerGameView;
  readonly commands: MultiplayerGameCommands;
  /** Rematch commands need a connection. */
  readonly online: boolean;
  readonly onMoves: () => void;
  /** The moves sheet is open over the board, with its own list. */
  readonly movesOpen?: boolean | undefined;
  readonly companionReview?: CompanionReview | null | undefined;
};

function AcceptRematchButton(props: {
  readonly match: Pick<ResultProps, 'commands' | 'online' | 'game'>;
}): JSX.Element {
  return (
    <GameCommand
      intent="accept-rematch"
      run={props.match.commands.acceptRematch}
      disabled={!props.match.online}
      label={
        <Show
          when={props.match.game.rematchVotes}
          fallback={
            <Trans>
              Accept
              <Supplement purpose="description"> the multiplayer</Supplement>{' '}
              rematch
            </Trans>
          }
        >
          {(votes) => (
            <Trans>
              Accept
              <Supplement purpose="description"> the multiplayer</Supplement>{' '}
              rematch ({votes().agreed}/{votes().total})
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

function RematchSecondary(props: { readonly match: ResultProps }): JSX.Element {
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
                disabled={!props.match.online}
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
        disabled={!props.match.online}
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
  readonly match: Pick<ResultProps, 'game' | 'commands' | 'online'>;
}): JSX.Element {
  const many = () => props.match.game.players > 2;
  const clock = () => props.match.game.timeControl;
  return (
    <Show when={props.match.game.newOpponent}>
      <GameCommand
        intent="find-opponent"
        rematchOffered={props.match.game.rematch === 'answer'}
        run={props.match.commands.newOpponent}
        disabled={!props.match.online}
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
        dataSet={{ testid: 'multiplayer-open-moves' }}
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
          dataSet={{ testid: 'multiplayer-flip-board' }}
        />
      )}
    </Show>
  );
}

function ResultPrimaryAction(props: {
  readonly match: ResultProps;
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
  return (
    <MultiplayerStagePlace
      stage={props.stage}
      clock={props.clock}
      target={props.target}
      title={props.title}
    >
      <PlaySession
        task="match-result"
        notices={props.notices}
        status={null}
        outcome={
          <MultiplayerResultCard
            result={props.result}
            review={
              <Show when={props.companionReview}>
                {(review) => <CompanionResultGuidance review={review()} />}
              </Show>
            }
          />
        }
        next={<ResultPrimaryAction match={props} />}
        commands={
          <TurnActions scope="result" name={t`What next`}>
            <RematchSecondary match={props} />
            <Review match={props} />
            <Flip match={props} />
            <Show when={props.game.rematch === 'answer'}>
              <NewOpponent match={props} />
            </Show>
          </TurnActions>
        }
        history={
          <Show when={!props.movesOpen && props.game.moves}>
            {(moves) => (
              <GameInformation topic="match-moves">
                <MultiplayerMoveList
                  moves={moves()}
                  perTurn={props.game.players}
                  onChoose={(ply) => {
                    props.commands.chooseMove(ply);
                    props.onMoves();
                  }}
                />
              </GameInformation>
            )}
          </Show>
        }
      >
        {props.board?.({}) ?? <PendingPlayfield />}
      </PlaySession>
    </MultiplayerStagePlace>
  );
}
