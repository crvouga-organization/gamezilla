import type { CoachPrompt } from '@pkgs/game-coach-client-ts/guidance';
import {
  type PracticeEvent,
  practicePrompt,
  practiceVoice,
} from '@pkgs/game-practice-shared-ts/practice-voice';
import { RoomPuzzleStage } from '@pkgs/game-ui-client-ts/game-activity';
import type { RoomPuzzlePack } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal } from 'solid-js';

type RoomPuzzleProps = { pack: RoomPuzzlePack; gameId: string };
type RoomMoment = {
  readonly id: number;
  readonly active: boolean;
  readonly complete: boolean;
  readonly movement: RoomPuzzlePack['activity'];
};

function roomEvent(
  now: RoomMoment,
  before: RoomMoment | undefined
): PracticeEvent | undefined {
  if (!now.active) return;
  if (!before?.active || before.id !== now.id)
    return now.complete ? undefined : { kind: 'started' };
  if (now.complete) return before.complete ? undefined : { kind: 'solved' };
  const moved = now.movement?.moves !== before.movement?.moves;
  return moved ? { kind: 'step' } : undefined;
}

function useRoomPrompt(props: RoomPuzzleProps) {
  const [prompt, setPrompt] = createSignal<CoachPrompt>();
  let event = 0;
  const moment = (): RoomMoment => ({
    id: props.pack.selected,
    active:
      !props.pack.disabled && props.pack.seat >= 0 && props.pack.vacant >= 0,
    complete: props.pack.complete,
    movement: props.pack.activity,
  });
  createEffect(moment, (now, before) => {
    const found = roomEvent(now, before);
    if (found)
      setPrompt({
        scope: 'room-puzzle',
        key: `${now.id}:${++event}`,
        ...practicePrompt(
          practiceVoice(found, {
            game: props.gameId,
            easy: false,
            misses: 0,
            hinted: false,
          })
        ),
      });
    else if (!now.active || before?.id !== now.id) setPrompt(undefined);
  });
  return prompt;
}

export function CoachedRoomPuzzle(props: RoomPuzzleProps): JSX.Element {
  const prompt = useRoomPrompt(props);
  return <RoomPuzzleStage pack={props.pack} prompt={prompt()} />;
}
