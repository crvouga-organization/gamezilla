import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';
import type { GameArrival } from '@pkgs/turn-game-shared-ts/game-presentation';
import { type Accessor, createEffect, createSignal, untrack } from 'solid-js';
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
  createEffect(moment, (now, before) => {
    if (before === undefined) return;
    untrack(() => {
      const cues = momentCues(
        before,
        now,
        (position) => presentation(position).cues
      );
      for (const cue of cues) port.play(cue);
      observe?.(now, cues);
    });
    const ended = endingArrival(before, now);
    if (ended !== null) setArrival(ended);
  });
  return arrival;
}
