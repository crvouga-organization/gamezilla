import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';

type Log =
  | {
      readonly moves: readonly unknown[];
      readonly actions: readonly string[] | undefined;
    }
  | {
      readonly moves: readonly { readonly uci: string }[];
    };

export function reviewPublicActions(
  enabled: () => boolean | undefined,
  log: () => Log | null,
  displayedPly: () => number
): GameBoardProps['publicActions'] {
  if (!enabled()) return undefined;
  return () => {
    if (!enabled()) return [];
    const ply = displayedPly();
    if (!Number.isInteger(ply) || ply <= 0) return [];
    const record = log();
    if (!record || ply > record.moves.length) return [];
    if ('actions' in record) {
      const actions = record.actions;
      return actions?.length === record.moves.length
        ? actions.slice(0, ply)
        : [];
    }
    return record.moves.slice(0, ply).map((move) => move.uci);
  };
}
