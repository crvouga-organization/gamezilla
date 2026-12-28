import { createSignal, merge } from 'solid-js';
import type { MatchmakingScreenViewProps } from './matchmaking-screen-view';
import type { MultiplayerMovesShown } from './multiplayer-game-view';

export function storyPosition(
  moves: MultiplayerMovesShown['moves'],
  shownPly: number
) {
  return {
    shownPly,
    reviewing:
      shownPly >= moves.length
        ? null
        : { after: moves[shownPly - 1]?.name ?? null },
  };
}

export function useStoryReview(args: MatchmakingScreenViewProps) {
  const [chosen, setChosen] = createSignal<number>();
  const current = () => chosen() ?? args.game?.moves?.shownPly ?? 0;
  const choose = (ply: number) =>
    setChosen(Math.max(0, Math.min(ply, args.game?.moves?.moves.length ?? 0)));
  return merge(args, {
    get game() {
      const game = args.game;
      if (!game?.moves || chosen() === undefined) return game;
      return {
        ...game,
        moves: { ...game.moves, ...storyPosition(game.moves.moves, current()) },
      };
    },
    get commands() {
      return {
        ...args.commands,
        chooseMove(ply: number) {
          args.commands.chooseMove(ply);
          choose(ply);
        },
        goToStart() {
          args.commands.goToStart();
          choose(0);
        },
        stepBack() {
          args.commands.stepBack();
          choose(current() - 1);
        },
        stepForward() {
          args.commands.stepForward();
          choose(current() + 1);
        },
        returnToCurrent() {
          args.commands.returnToCurrent();
          setChosen(undefined);
        },
      };
    },
  });
}
