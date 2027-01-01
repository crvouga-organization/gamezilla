import {
  CHESS_TURN_GAMES,
  chessTurnGame,
} from '@product/chess-game-shared/chess-game';
import {
  type AccompaniedGameStoryArgs,
  type CompanionReviewStoryArgs,
  type LiveCompanionStoryArgs,
  renderAccompaniedGame,
  renderAccompaniedResult,
  renderCompanionReview,
  renderLiveAccompaniedGame,
} from '@product/game-session-client/companion-review-story.example';
import type { JSX } from '@solidjs/web';
import { chessCompanion } from './chess-companion';
import { ChessGameBoard, chessPresentation } from './chess-game-presentation';
import {
  PHASE_GAME_ACTIONS,
  recordedChessCompanion,
} from './chess-phase-game.example';

export function chessStoryMoves(actions: readonly string[]) {
  const { rules } = chessTurnGame;
  const finalPosition = rules.replay(actions, actions.length);
  return rules.moves(finalPosition, '', actions);
}

const REVIEWED_MOVES = chessStoryMoves([
  'e2e4',
  'e7e5',
  'g1f3',
  'd7d6',
  'f1c4',
  'c8g4',
  'b1c3',
  'g7g6',
  'f3e5',
  'g4d1',
  'c4f7',
  'e8e7',
  'c3d5',
]);

const GAME = {
  title: 'Chess',
  outcome: 'won' as const,
  presentation: { ...chessPresentation, id: chessTurnGame.rules.id },
  companion: chessCompanion,
  moves: REVIEWED_MOVES,
  board: (shown: {
    readonly position: string;
    readonly lastAction: string | null;
    readonly suggested: string | null;
  }) => (
    <ChessGameBoard
      position={shown.position}
      lastAction={shown.lastAction}
      suggested={shown.suggested}
      orientation="white"
      interactive={false}
      sound={false}
      syncKey={0}
      onAction={() => undefined}
      testId="review-board"
    />
  ),
};

const ACCOMPANIED_MOVES = REVIEWED_MOVES.slice(0, 8);

export type AccompaniedArgs = AccompaniedGameStoryArgs & {
  readonly suggested: string | null;
};

export function ChessReviewStory(props: CompanionReviewStoryArgs): JSX.Element {
  return renderCompanionReview(GAME, props);
}

export function ChessResultStory(): JSX.Element {
  return renderAccompaniedResult(GAME, REVIEWED_MOVES.length);
}

export function ChessAccompaniedGameStory(props: AccompaniedArgs): JSX.Element {
  return renderAccompaniedGame(
    {
      title: 'Chess',
      moves: ACCOMPANIED_MOVES.map((move) => move.label),
      board: (
        <ChessGameBoard
          position={ACCOMPANIED_MOVES.at(-1)?.after ?? ''}
          lastAction={ACCOMPANIED_MOVES.at(-1)?.action ?? null}
          suggested={props.suggested}
          orientation="white"
          interactive
          sound={false}
          syncKey={0}
          onAction={() => undefined}
          testId="companion-board"
        />
      ),
    },
    { ...props, line: props }
  );
}

const FOLLOWED_MOVES = chessStoryMoves([
  'e2e4',
  'e7e5',
  'g1f3',
  'd7d6',
  'f1c4',
  'b8c6',
  'e1g1',
  'c8g4',
  'h2h3',
  'g4h5',
  'b1c3',
  'c6d4',
  'f3e5',
  'h5d1',
  'c4f7',
  'e8e7',
  'c3d5',
]);

export function ChessLiveCompanionStory(
  props: LiveCompanionStoryArgs
): JSX.Element {
  return renderLiveAccompaniedGame(
    {
      title: GAME.title,
      board: GAME.board,
      moves: FOLLOWED_MOVES,
      games: CHESS_TURN_GAMES,
      presentation: GAME.presentation,
    },
    props
  );
}

export function ChessPhaseStory(): JSX.Element {
  return renderCompanionReview(
    {
      ...GAME,
      companion: recordedChessCompanion,
      moves: chessStoryMoves(PHASE_GAME_ACTIONS),
    },
    { ply: PHASE_GAME_ACTIONS.length, report: true }
  );
}
