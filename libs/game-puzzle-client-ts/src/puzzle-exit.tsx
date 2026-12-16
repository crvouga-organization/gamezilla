import { usePlayTransitions } from '@libs/spaces-client-ts/game-stage-back';
import type { PlayOrigin } from '@libs/spaces-client-ts/play-navigation';
import type { Accessor } from 'solid-js';

// The library owns its nested trail. The machine owns leaving a board.
export function usePuzzleExit(
  puzzle: Accessor<{ id: string; complete: boolean } | null>
) {
  const exit = usePlayTransitions(() => {
    const current = puzzle();
    if (!current) return { phase: 'setup' };
    return current.complete
      ? { phase: 'finished', id: current.id }
      : { phase: 'playing', id: current.id, action: 'exit' };
  });
  return {
    Dialog: exit.Dialog,
    request: (leave: (destination: PlayOrigin) => void) =>
      exit.back(leave, () => leave('setup')),
  };
}
