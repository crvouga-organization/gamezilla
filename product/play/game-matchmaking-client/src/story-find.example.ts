import type { PlayStakes } from '@libs/game-matchmaking-shared-ts/match-choice';
import { createSignal } from 'solid-js';
import type { MatchmakingScreenViewProps } from './matchmaking-screen-view';

export function useStoryFind(match: MatchmakingScreenViewProps) {
  const [chosen, setChosen] = createSignal<string | null>(null);
  const [stakes, setStakes] = createSignal<PlayStakes | null>(null);
  return {
    find: () => ({
      ...match.find,
      timeControl: chosen() ?? match.find.timeControl,
      stakes: stakes() ?? match.find.stakes,
    }),
    chooseTimeControl: (timeControl: string) => {
      match.onChooseTimeControl(timeControl);
      setChosen(timeControl);
    },
    chooseStakes: (next: PlayStakes) => {
      match.onChooseStakes(next);
      setStakes(next);
    },
  };
}
