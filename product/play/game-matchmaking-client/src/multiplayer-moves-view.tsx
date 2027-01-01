import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useStepNavigation,
} from '@platform/ui-semantic-client/semantic-action';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Transfer } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { ReviewJump } from '@product/game-session-client/review-jump';
import { PlaySession } from '@product/game-ui-client/game-activity';
import {
  StageDetails,
  TurnActions,
} from '@product/game-ui-client/game-command';

import type { JSX } from '@solidjs/web';
import { onCleanup, Show, untrack } from 'solid-js';
import type { MatchmakingScreenViewProps } from './matchmaking-screen-view';
import type {
  MultiplayerGameCommands,
  MultiplayerGameView,
  MultiplayerMovesShown,
  MultiplayerRecordView,
} from './multiplayer-game-view';
import { MultiplayerMoveList } from './multiplayer-move-list';
import { MultiplayerStagePlace } from './multiplayer-place-frame';

type StepsProps = {
  readonly moves: MultiplayerMovesShown;
  readonly commands: MultiplayerGameCommands;
};

function movesBehind(game: MultiplayerGameView) {
  const moves = game.moves;
  return game.watching && moves ? moves.moves.length - moves.shownPly : 0;
}

function ReviewTitle(props: {
  game: MultiplayerGameView;
  live: boolean;
}): JSX.Element {
  return (
    <Show when={props.game.moves?.reviewing} fallback={<Trans>Moves</Trans>}>
      {(reviewing) => (
        <Phrase purpose="outcome" update="event" testId="multiplayer-reviewing">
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
            <Show when={props.live && movesBehind(props.game) > 0}>
              <Plural
                value={movesBehind(props.game)}
                one=" · # move behind"
                other=" · # moves behind"
              />
            </Show>
          </Phrase>
        </Phrase>
      )}
    </Show>
  );
}

type ReviewStepProps = {
  readonly match: StepsProps;
  readonly steps: ReturnType<typeof useStepNavigation>;
};

function ReviewStart(props: ReviewStepProps): JSX.Element {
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
      run={() => props.steps.goTo(0, props.match.commands.goToStart)}
      dataSet={{ testid: 'multiplayer-review-start' }}
    />
  );
}

function ReviewCurrent(props: ReviewStepProps): JSX.Element {
  return (
    <Action
      scope="item"
      purpose="alternative"
      label={
        <Trans>
          End
          <Supplement purpose="description">
            {' '}
            · Return to the current position
          </Supplement>
        </Trans>
      }
      task="jump"
      disabled={props.match.moves.reviewing === null}
      run={() =>
        props.steps.goTo(
          props.match.moves.moves.length,
          props.match.commands.returnToCurrent
        )
      }
      dataSet={{ testid: 'multiplayer-return-to-current' }}
    />
  );
}

function ReviewSteps(props: ReviewStepProps): JSX.Element {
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
        continuation={props.steps.previous}
        run={() =>
          props.steps.goTo(
            props.match.moves.shownPly - 1,
            props.match.commands.stepBack
          )
        }
        dataSet={{ testid: 'multiplayer-review-back' }}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={
          <Trans>
            Next<Supplement purpose="description"> move</Supplement>
          </Trans>
        }
        task="next"
        disabled={props.match.moves.reviewing === null}
        continuation={props.steps.next}
        run={() =>
          props.steps.goTo(
            props.match.moves.shownPly + 1,
            props.match.commands.stepForward
          )
        }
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
  const steps = useStepNavigation(() => props.moves.moves.length + 1);
  return (
    <TurnActions
      scope="review"
      name={t`Moves`}
      previous={props.commands.stepBack}
      next={props.commands.stepForward}
    >
      <ReviewStart match={props} steps={steps} />
      <ReviewSteps match={props} steps={steps} />
      <ReviewCurrent match={props} steps={steps} />
    </TurnActions>
  );
}

function ReviewHistory(props: {
  readonly game: MultiplayerGameView;
  readonly commands: MultiplayerGameCommands;
}): JSX.Element {
  return (
    <>
      <Show when={props.game.moves}>
        {(moves) => (
          <>
            <MultiplayerMoveList
              moves={moves()}
              perTurn={props.game.players}
              onChoose={props.commands.chooseMove}
            />
            <Show when={moves().moves.length > 40}>
              <StageDetails
                label={t`Go to move`}
                task="seek"
                testId="multiplayer-open-jump"
                editor={(close) => (
                  <ReviewJump
                    prefix="multiplayer"
                    current={moves().shownPly}
                    total={moves().moves.length}
                    onSeek={(ply) => {
                      props.commands.chooseMove(ply);
                      close();
                    }}
                  />
                )}
              />
            </Show>
          </>
        )}
      </Show>
      <Show when={props.game.record}>
        {(record) => (
          <StageDetails label={t`Game record`} testId="multiplayer-open-record">
            <GameRecord record={record()} copy={props.commands.copy} />
          </StageDetails>
        )}
      </Show>
    </>
  );
}

function ReturnLabel(props: {
  readonly game: MultiplayerGameView;
  readonly finished: boolean;
}) {
  return (
    <Show
      when={props.finished}
      fallback={
        <Show
          when={movesBehind(props.game) > 0}
          fallback={<Trans>Back to the game</Trans>}
        >
          <Trans>Back to live</Trans>
        </Show>
      }
    >
      <Trans>Back to the result</Trans>
    </Show>
  );
}

export function MultiplayerMovesView(props: {
  readonly match: MatchmakingScreenViewProps;
  readonly game: MultiplayerGameView;
  readonly notices: JSX.Element;
  readonly status: JSX.Element;
  readonly onClose: () => void;
}): JSX.Element {
  onCleanup(untrack(() => props.match.commands.returnToCurrent));
  return (
    <MultiplayerStagePlace
      stage={props.match.stage}
      boardPending={props.match.boardPending}
      clock={props.game.timeControl}
      target={props.game.target}
      stakes={props.game.stakes}
      title={
        <ReviewTitle game={props.game} live={props.match.stage === 'playing'} />
      }
    >
      <PlaySession
        task="match-review"
        seats={props.game.players}
        notices={props.notices}
        status={props.status}
        history={
          <ReviewHistory game={props.game} commands={props.match.commands} />
        }
        next={
          <Action
            purpose="primary"
            scope="choice"
            label={
              <ReturnLabel
                game={props.game}
                finished={props.match.stage === 'finished'}
              />
            }
            task="return"
            run={props.onClose}
            dataSet={{ testid: 'multiplayer-moves-close' }}
          />
        }
        commands={
          <Show when={props.game.moves}>
            {(moves) => (
              <MoveSteps moves={moves()} commands={props.match.commands} />
            )}
          </Show>
        }
      >
        {props.match.board({ reviewing: true })}
      </PlaySession>
    </MultiplayerStagePlace>
  );
}
