import { type Accessor, createContext, useContext } from 'solid-js';
import type { QuickPlayKind } from './quick-play-kind';

export type OnlineFormat = {
  readonly players: number;
  readonly pace: 'clock' | 'real-time' | { readonly turnSeconds: number };
};

export type QuickPlayGame = {
  readonly id: string;
  readonly name: string;
  readonly alsoCalled: string;
  readonly goal: string;
  readonly kinds: readonly QuickPlayKind[];
  readonly online?: OnlineFormat;
  readonly variants?: readonly QuickPlayGame[];
};

const NO_GAMES: Accessor<readonly QuickPlayGame[]> = () => [];

export const QuickPlayGamesContext =
  createContext<Accessor<readonly QuickPlayGame[]>>(NO_GAMES);

export function useQuickPlayGames(): Accessor<readonly QuickPlayGame[]> {
  return useContext(QuickPlayGamesContext);
}

export function startsAs(
  game: Pick<QuickPlayGame, 'kinds'>,
  asked: QuickPlayKind
): QuickPlayKind | null {
  if (game.kinds.includes(asked)) return asked;
  return asked === 'computer' && game.kinds.includes('puzzle')
    ? 'puzzle'
    : null;
}
