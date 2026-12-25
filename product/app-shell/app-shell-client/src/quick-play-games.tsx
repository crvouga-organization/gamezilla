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
      alsoCalled: '',
      kinds: OPPONENTS_AND_PUZZLES,
    },
    {
      id: 'connect-four',
      name: t`Connect Four`,
      alsoCalled: t`connect 4 four in a row`,
      kinds: OPPONENTS,
    },
    {
      id: 'battleship',
      name: t`Battleship`,
      alsoCalled: t`ships fleet`,
      kinds: OPPONENTS,
    },
    {
      id: 'hearts',
      name: t`Hearts`,
      alsoCalled: t`cards tricks`,
      kinds: OPPONENTS,
    },
    {
      id: 'word-tiles',
      name: t`Word Tiles`,
      alsoCalled: t`words letters spelling`,
      kinds: OPPONENTS_AND_PUZZLES,
    },
    {
      id: 'quoridor',
      name: t`Quoridor`,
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
      alsoCalled: t`paddle tennis ball`,
      kinds: OPPONENTS,
    },
    {
      id: 'light-cycles',
      name: t`Light Cycles`,
      alsoCalled: t`bikes trails`,
      kinds: OPPONENTS,
    },
    {
      id: 'sokoban',
      name: t`Sokoban`,
      alsoCalled: t`boxes crates warehouse`,
      kinds: PUZZLES,
    },
    {
      id: 'numberlink',
      name: t`Numberlink`,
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
