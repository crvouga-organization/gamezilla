import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GameCue, GameCues } from '@platform/turn-game-shared/game-cue';
import type { GameArrival } from '@platform/turn-game-shared/game-presentation';
import { type Accessor, createSignal, untrack } from 'solid-js';
import {
  endingArrival,
  type GameCueMoment,
  momentCues,
} from './game-cue-moments';
import { useGameCuePort } from './game-cue-port';
import { useGamePresentation } from './turn-games-context';

export function useGameCues(
  moment: Accessor<GameCueMoment>,
  observe?: (now: GameCueMoment, cues: readonly GameCue[]) => void
): Accessor<GameArrival | null> {
  const port = useGameCuePort();
  const presentation = useGamePresentation();
  const [arrival, setArrival] = createSignal<GameArrival | null>(null);
  let resolved:
    | { readonly gameId: string; readonly cues: GameCues | undefined }
    | undefined;
  createSteadyEffect(moment, (now, before) => {
    if (before === undefined) return;
    untrack(() => {
      const cues = momentCues(before, now, (position) => {
        if (now.gameId !== '' && resolved?.gameId === now.gameId)
          return resolved.cues;
        const found = presentation(position).cues;
        if (now.gameId !== '') resolved = { gameId: now.gameId, cues: found };
        return found;
      });
      for (const cue of cues) port.play(cue);
      observe?.(now, cues);
    });
    const ended = endingArrival(before, now);
    if (ended !== null) setArrival(ended);
  });
  return arrival;
}
