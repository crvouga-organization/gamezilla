import {
  CHESS_TURN_GAMES,
  chessTurnGame,
} from '@libs/chess-game-shared-ts/chess-game';
import {
  type AccompaniedGameStoryArgs,
  type CompanionReviewStoryArgs,
  type LiveCompanionStoryArgs,
  renderAccompaniedGame,
  renderAccompaniedResult,
  renderCompanionReview,
  renderLiveAccompaniedGame,
} from '@libs/game-session-client-ts/companion-review-story.example';
import type { JSX } from '@solidjs/web';
import { chessCompanion } from './chess-companion';
import { ChessGameBoard, chessPresentation } from './chess-game-presentation';

const REVIEWED = [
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
];

const GAME = {
  title: 'Chess',
  companion: chessCompanion,
  moves: chessTurnGame.rules.moves(chessTurnGame.rules.initial(), '', REVIEWED),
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

const ACCOMPANIED = [
  'e2e4',
  'e7e5',
  'g1f3',
  'd7d6',
  'f1c4',
  'c8g4',
  'b1c3',
  'g7g6',
];
const ACCOMPANIED_MOVES = chessTurnGame.rules.moves(
  chessTurnGame.rules.initial(),
  '',
  ACCOMPANIED
);

export type AccompaniedArgs = AccompaniedGameStoryArgs & {
  readonly suggested: string | null;
};

export function ChessReviewStory(props: CompanionReviewStoryArgs): JSX.Element {
  return renderCompanionReview(GAME, props);
}

export function ChessResultStory(): JSX.Element {
  return renderAccompaniedResult(GAME, REVIEWED.length);
}

export function ChessAccompaniedGameStory(props: AccompaniedArgs): JSX.Element {
  return renderAccompaniedGame(
    {
      title: 'Chess',
      moves: ACCOMPANIED_MOVES.map((move) => move.label),
      board: (
        <ChessGameBoard
          position={ACCOMPANIED_MOVES.at(-1)?.after ?? ''}
          lastAction={ACCOMPANIED.at(-1) ?? null}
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

const FOLLOWED = [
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
];

export function ChessLiveCompanionStory(
  props: LiveCompanionStoryArgs
): JSX.Element {
  return renderLiveAccompaniedGame(
    {
      title: GAME.title,
      board: GAME.board,
      moves: chessTurnGame.rules.moves(
        chessTurnGame.rules.initial(),
        '',
        FOLLOWED
      ),
      games: CHESS_TURN_GAMES,
      presentation: { ...chessPresentation, id: chessTurnGame.rules.id },
    },
    props
  );
}

export function ChessPhaseStory(): JSX.Element {
  const actions = [
    'e2e4',
    'e7e5',
    'g1f3',
    'd7d6',
    'd2d4',
    'c8g4',
    'd4e5',
    'g4f3',
    'd1f3',
    'd6e5',
    'f1c4',
    'g8f6',
    'f3b3',
    'd8e7',
    'b1c3',
    'c7c6',
    'c1g5',
    'b7b5',
    'c3b5',
    'c6b5',
    'c4b5',
    'b8d7',
    'e1c1',
    'a8d8',
    'd1d7',
    'd8d7',
    'h1d1',
    'e7e6',
    'b5d7',
    'f6d7',
    'b3b8',
    'd7b8',
    'd1d8',
  ];
  const rules = chessTurnGame.rules;
  return renderCompanionReview(
    { ...GAME, moves: rules.moves(rules.initial(), '', actions) },
    { ply: actions.length, report: true }
  );
}
