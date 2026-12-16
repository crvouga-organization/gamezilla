import { usePlayTransitions } from '@libs/spaces-client-ts/game-stage-back';
import type { Accessor } from 'solid-js';

export function usePuzzleExit(unfinished: Accessor<string | null>) {
  const exit = usePlayTransitions(() => {
    const id = unfinished();
    return id === null
      ? { phase: 'setup' }
      : { phase: 'playing', id, action: 'exit' };
  });
  return {
    Dialog: exit.Dialog,
    request: (leave: () => void) => exit.back(leave, leave),
  };
}
