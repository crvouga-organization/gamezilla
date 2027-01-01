import type { ClassroomProgress } from '@product/how-to-play-client/classroom';
import { SpacesNavProvider } from '@product/spaces-client/spaces-nav-context';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import type { GameClientRegistration } from './game-client';
import { PracticeBesidePlay } from './practice-beside-play';

export function PracticeJourney(props: {
  readonly game: GameClientRegistration;
  readonly progress?: ClassroomProgress;
  readonly children: JSX.Element;
}): JSX.Element {
  const course = () => {
    if (!props.game.lesson) throw new Error('Expected a game with lessons');
    return props.game.lesson;
  };
  const [skills, setSkills] = createSignal<readonly string[]>([]);
  const progress: ClassroomProgress = {
    completed: (id) => skills().includes(id),
    finish: (id) => setSkills((ids) => [...ids, id]),
  };
  return (
    <SpacesNavProvider>
      <PracticeBesidePlay
        gameId={props.game.id}
        title={props.game.title}
        lesson={course()}
        cues={props.game.presentation?.cues}
        progress={props.progress ?? progress}
      >
        {props.children}
      </PracticeBesidePlay>
    </SpacesNavProvider>
  );
}
