import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  type QuickPlayGame,
  QuickPlayGamesContext,
} from '@product/quick-play-client/quick-play-games';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';

const OPPONENTS = ['computer', 'person'] as const;
const OPPONENTS_AND_PUZZLES = ['computer', 'person', 'puzzle'] as const;
const PUZZLES = ['puzzle'] as const;

function useOpponentGames(): Accessor<readonly QuickPlayGame[]> {
  const { t } = useLingui();
  return createMemo(() => [
    {
      id: 'chess',
      name: t`Chess`,
      goal: t`Trap the other king in checkmate.`,
      alsoCalled: '',
      kinds: OPPONENTS_AND_PUZZLES,
    },
    {
      id: 'connect-four',
      name: t`Connect Four`,
      goal: t`Drop discs to line up four in a row.`,
      alsoCalled: t`connect 4 four in a row`,
      kinds: OPPONENTS,
    },
    {
      id: 'battleship',
      name: t`Battleship`,
      goal: t`Find and sink the hidden fleet.`,
      alsoCalled: t`ships fleet`,
      kinds: OPPONENTS,
    },
    {
      id: 'hearts',
      name: t`Hearts`,
      goal: t`Avoid hearts and the queen of spades.`,
      alsoCalled: t`cards tricks`,
      kinds: OPPONENTS,
    },
    {
      id: 'word-tiles',
      name: t`Word Tiles`,
      goal: t`Build high-scoring words on a shared board.`,
      alsoCalled: t`words letters spelling`,
      kinds: OPPONENTS_AND_PUZZLES,
    },
    {
      id: 'quoridor',
      name: t`Quoridor`,
      goal: t`Race to the opposite side and block with walls.`,
      alsoCalled: t`walls maze`,
      kinds: OPPONENTS,
    },
  ]);
}

function useArcadeAndPuzzleGames(): Accessor<readonly QuickPlayGame[]> {
  const { t } = useLingui();
  return createMemo(() => [
    {
      id: 'pong',
      name: t`Pong`,
      goal: t`Bounce the ball past the other paddle.`,
      alsoCalled: t`paddle tennis ball`,
      kinds: OPPONENTS,
    },
    {
      id: 'light-cycles',
      name: t`Light Cycles`,
      goal: t`Steer clear of trails and outlast your rivals.`,
      alsoCalled: t`bikes trails`,
      kinds: OPPONENTS,
    },
    {
      id: 'sokoban',
      name: t`Sokoban`,
      goal: t`Push each crate onto a target.`,
      alsoCalled: t`boxes crates warehouse`,
      kinds: PUZZLES,
    },
    {
      id: 'numberlink',
      name: t`Numberlink`,
      goal: t`Join matching numbers and fill the board.`,
      alsoCalled: t`numbers lines paths`,
      kinds: PUZZLES,
    },
  ]);
}

/** Names the games on home and in search before any of them is downloaded. */
export function QuickPlayGames(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const opponents = useOpponentGames();
  const others = useArcadeAndPuzzleGames();
  const games = createMemo(() => [...opponents(), ...others()]);
  return (
    <QuickPlayGamesContext value={games}>
      {props.children}
    </QuickPlayGamesContext>
  );
}
