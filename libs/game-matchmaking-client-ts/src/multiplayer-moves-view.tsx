import { CompanionReviewCommands } from '@libs/game-session-client-ts/companion-review-commands';
import {
  type CompanionReview,
  CompanionReviewPanel,
} from '@libs/game-session-client-ts/companion-review-view';
import { t } from '@lingui/core/macro';
import { TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Transfer } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type {
  MultiplayerGameCommands,
  MultiplayerGameView,
  MultiplayerMovesShown,
  MultiplayerRecordView,
} from './multiplayer-game-view';
import { MultiplayerMoveList } from './multiplayer-move-list';

type StepsProps = {
  readonly moves: MultiplayerMovesShown;
  readonly commands: MultiplayerGameCommands;
};

function Reviewing(props: StepsProps): JSX.Element {
  return (
    <Show when={props.moves.reviewing}>
      {(reviewing) => (
        <Section purpose="accessory" testId="multiplayer-reviewing">
          <Narrative purpose="outcome" update="event">
            <Supplement purpose="description">
              <Show
                when={reviewing().after}
                fallback={
                  <Trans>
                    You are reviewing an earlier position, at the start of the
                    game. No piece can be moved on it.
                  </Trans>
                }
              >
                {(move) => (
                  <Trans>
                    You are reviewing an earlier position, after {move()}. No
                    piece can be moved on it.
                  </Trans>
                )}
              </Show>
            </Supplement>
            <Phrase purpose="reference" repeated>
              <Show
                when={reviewing().after}
                fallback={<Trans>At the start</Trans>}
              >
                {(move) => <Trans>After {move()}</Trans>}
              </Show>
            </Phrase>
          </Narrative>
          <Action
            scope="item"
            purpose="alternative"
            label={
              <Trans>
                Return
                <Supplement purpose="description">
                  {' '}
                  to current position
                </Supplement>
              </Trans>
            }
            task="jump"
            run={props.commands.returnToCurrent}
            dataSet={{ testid: 'multiplayer-return-to-current' }}
          />
        </Section>
      )}
    </Show>
  );
}

function ReviewStart(props: { readonly match: StepsProps }): JSX.Element {
  return (
    <Action
      scope="item"
      purpose="alternative"
      label={
        <Trans>
          <Supplement purpose="description">Go to the </Supplement>Start
        </Trans>
      }
      task="first"
      disabled={props.match.moves.shownPly === 0}
      run={props.match.commands.goToStart}
      dataSet={{ testid: 'multiplayer-review-start' }}
    />
  );
}

function ReviewCurrent(props: { readonly match: StepsProps }): JSX.Element {
  return (
    <Action
      scope="item"
      purpose="alternative"
      label={
        <Trans>
          <Supplement purpose="description">Return to the </Supplement>Current
          <Supplement purpose="description"> position</Supplement>
        </Trans>
      }
      task="jump"
      disabled={props.match.moves.reviewing === null}
      run={props.match.commands.returnToCurrent}
      dataSet={{ testid: 'multiplayer-review-current' }}
    />
  );
}

function ReviewSteps(props: { readonly match: StepsProps }): JSX.Element {
  return (
    <>
      <Action
        scope="item"
        purpose="alternative"
        label={
          <Trans>
            Back<Supplement purpose="description"> one move</Supplement>
          </Trans>
        }
        task="previous"
        disabled={props.match.moves.shownPly === 0}
        run={props.match.commands.stepBack}
        dataSet={{ testid: 'multiplayer-review-back' }}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={
          <Trans>
            Forward<Supplement purpose="description"> one move</Supplement>
          </Trans>
        }
        task="next"
        disabled={props.match.moves.reviewing === null}
        run={props.match.commands.stepForward}
        dataSet={{ testid: 'multiplayer-review-forward' }}
      />
    </>
  );
}

function GameRecord(props: {
  readonly record: MultiplayerRecordView;
  readonly copy: (text: string) => Promise<void>;
}): JSX.Element {
  return (
    <Section purpose="form">
      <Transfer
        purpose="record"
        label={<Trans>Game record</Trans>}
        value={props.record.record}
        copy={props.copy}
        explanation={t`Copy the complete game record.`}
        acknowledgement={t`Game record copied`}
        dataSet={{ testid: 'multiplayer-game-record' }}
        copyDataSet={{ testid: 'multiplayer-copy-game-record' }}
      />
      <Transfer
        purpose="position"
        label={<Trans>Final position</Trans>}
        value={props.record.finalPosition}
        copy={props.copy}
        acknowledgement={t`Final position copied`}
        dataSet={{ testid: 'multiplayer-final-position' }}
        copyDataSet={{ testid: 'multiplayer-copy-final-position' }}
      />
    </Section>
  );
}

function MoveSteps(props: StepsProps): JSX.Element {
  return (
    <TurnActions
      scope="review"
      name={t`Moves`}
      previous={props.commands.stepBack}
      next={props.commands.stepForward}
    >
      <ReviewStart match={props} />
      <ReviewSteps match={props} />
      <ReviewCurrent match={props} />
    </TurnActions>
  );
}

/**
 * The matched game's moves, a sheet over the board: choose a move, step
 * back and forward, go to either end, and the board behind shows the
 * position chosen here. Closing it returns the board to the game as it
 * stands. Once the game is over, its record and final position can be
 * copied from here.
 */
export function MultiplayerMovesView(props: {
  readonly game: MultiplayerGameView;
  readonly commands: MultiplayerGameCommands;
  readonly onClose: () => void;
  readonly visible?: boolean | undefined;
  readonly companionReview?: CompanionReview | null | undefined;
}): JSX.Element {
  const close = (): void => {
    props.commands.returnToCurrent();
    props.onClose();
  };
  return (
    <Surface
      purpose="history"
      visible={props.visible ?? true}
      onClose={close}
      title={<Trans>Moves</Trans>}
      closeDataSet={{ testid: 'multiplayer-moves-close' }}
      dataSet={{ screen: 'matchmaking-moves' }}
    >
      <Section purpose="workflow">
        <Show when={props.visible !== false ? props.companionReview : null}>
          {(review) => (
            <CompanionReviewPanel
              review={review()}
              ply={props.game.moves?.shownPly ?? 0}
              onSeek={props.commands.chooseMove}
              opened={props.game.moves?.shownPly === 0}
            />
          )}
        </Show>
        <Show when={props.game.moves}>
          {(moves) => (
            <>
              <Reviewing moves={moves()} commands={props.commands} />
              <MultiplayerMoveList
                moves={moves()}
                perTurn={props.game.players}
                onChoose={props.commands.chooseMove}
              />
              <MoveSteps moves={moves()} commands={props.commands} />
              <CompanionReviewCommands
                review={props.companionReview}
                ply={moves().shownPly}
                onSeek={props.commands.chooseMove}
              />
            </>
          )}
        </Show>
        <Show when={props.game.record}>
          {(record) => (
            <GameRecord record={record()} copy={props.commands.copy} />
          )}
        </Show>
      </Section>
    </Surface>
  );
}
