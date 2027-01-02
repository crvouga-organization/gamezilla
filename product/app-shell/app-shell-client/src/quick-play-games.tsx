import { collator } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  type QuickPlayGame,
  QuickPlayGamesContext,
} from '@product/quick-play-client/quick-play-games';
import {
  createQuickMatchVisit,
  QuickMatchContext,
} from '@product/spaces-client/quick-match-visit';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';

const BASE_SENSITIVITY: Intl.CollatorOptions = { sensitivity: 'base' };

const OPPONENTS = ['computer', 'person'] as const;
const TIMED = { players: 2, pace: 'clock' } as const;
const REAL_TIME = { players: 2, pace: 'real-time' } as const;
const HEARTS = { players: 4, pace: { turnSeconds: 30 } } as const;
const OPPONENTS_AND_PUZZLES = ['computer', 'person', 'puzzle'] as const;
const PUZZLES = ['puzzle'] as const;

function useGroupGames() {
  const { t } = useLingui();
  const tiles = (players: 3 | 4): QuickPlayGame => ({
    id: `word-tiles-${players}`,
    name: players === 3 ? t`Word Tiles for three` : t`Word Tiles for four`,
    online: { ...TIMED, players },
    alsoCalled: t`words letters spelling ${players}`,
    goal: t`Build high-scoring words on a shared board.`,
    kinds: OPPONENTS,
  });
  const cycles = (players: 3 | 4): QuickPlayGame => ({
    id: `light-cycles-${players}`,
    name: players === 3 ? t`Light Cycles Trio` : t`Light Cycles Quad`,
    online: { ...REAL_TIME, players },
    alsoCalled:
      players === 3 ? t`bikes trails three 3` : t`bikes trails four 4`,
    goal: t`Steer clear of trails and outlast your rivals.`,
    kinds: OPPONENTS,
  });
  const races = (): readonly QuickPlayGame[] => [
    {
      id: 'quoridor-four',
      name: t`Four-Player Quoridor`,
      online: { ...TIMED, players: 4 },
      alsoCalled: t`walls maze 4`,
      goal: t`Race to the opposite side and block with walls.`,
      kinds: OPPONENTS,
    },
    {
      id: 'quoridor-hill',
      name: t`Quoridor: King of the Hill`,
      online: { ...TIMED, players: 4 },
      alsoCalled: t`walls maze summit`,
      goal: t`Reach the central hill first. Walls slow the others down.`,
      kinds: OPPONENTS,
    },
  ];
  return { tiles, cycles, races };
}

function useOpponentGames(): Accessor<readonly QuickPlayGame[]> {
  const { t } = useLingui();
  const { tiles, races } = useGroupGames();
  return createMemo(() => [
    {
      id: 'chess',
      online: TIMED,
      name: t`Chess`,
      goal: t`Trap the other king in checkmate.`,
      alsoCalled: '',
      kinds: OPPONENTS_AND_PUZZLES,
    },
    {
      id: 'connect-four',
      online: TIMED,
      name: t`Connect Four`,
      goal: t`Drop discs to line up four in a row.`,
      alsoCalled: t`connect 4 four in a row`,
      kinds: OPPONENTS,
    },
    {
      id: 'battleship',
      online: TIMED,
      name: t`Battleship`,
      goal: t`Find and sink the hidden fleet.`,
      alsoCalled: t`ships fleet`,
      kinds: OPPONENTS,
    },
    {
      id: 'hearts',
      online: HEARTS,
      name: t`Hearts`,
      goal: t`Avoid hearts and the queen of spades.`,
      alsoCalled: t`cards tricks`,
      kinds: OPPONENTS,
    },
    {
      id: 'word-tiles',
      variants: [tiles(3), tiles(4)],
      online: TIMED,
      name: t`Word Tiles`,
      goal: t`Build high-scoring words on a shared board.`,
      alsoCalled: t`words letters spelling`,
      kinds: OPPONENTS_AND_PUZZLES,
    },
    {
      id: 'quoridor',
      variants: races(),
      online: TIMED,
      name: t`Quoridor`,
      goal: t`Race to the opposite side and block with walls.`,
      alsoCalled: t`classic walls maze`,
      kinds: OPPONENTS,
    },
  ]);
}

function useArcadeAndPuzzleGames(): Accessor<readonly QuickPlayGame[]> {
  const { t } = useLingui();
  const { cycles } = useGroupGames();
  return createMemo(() => [
    {
      id: 'pong',
      online: REAL_TIME,
      name: t`Pong`,
      goal: t`Bounce the ball past the other paddle.`,
      alsoCalled: t`paddle tennis ball`,
      kinds: OPPONENTS,
    },
    {
      id: 'light-cycles',
      variants: [cycles(3), cycles(4)],
      online: REAL_TIME,
      name: t`Light Cycles`,
      goal: t`Steer clear of trails and outlast your rivals.`,
      alsoCalled: t`duel bikes trails`,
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
  const games = createMemo(() =>
    [...opponents(), ...others()].toSorted((a, b) =>
      collator(undefined, BASE_SENSITIVITY).compare(a.name, b.name)
    )
  );
  const visit = createQuickMatchVisit();
  return (
    <QuickPlayGamesContext value={games}>
      <QuickMatchContext value={visit}>{props.children}</QuickMatchContext>
    </QuickPlayGamesContext>
  );
}
