import {
  Action,
  type Continuation,
} from '@platform/ui-semantic-client/semantic-action';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import type { JSX } from '@solidjs/web';
import { createContext, Show, useContext } from 'solid-js';

export const ResultPracticeContext = createContext<{
  readonly offers: (step: string) => boolean;
  readonly open: (step: string) => void;
  readonly continuation: Continuation;
} | null>(null);

/** Opens a drill for the final position without changing the shared game. */
export function ResultPractice(props: {
  readonly step: string;
  readonly label: string;
}): JSX.Element {
  const session = useSpaceSessionStatus();
  const course = useContext(ResultPracticeContext);
  const available = () =>
    !session?.readOnly &&
    !session?.following &&
    !session?.paused &&
    course?.offers(props.step);
  return (
    <Show when={available() ? course : null}>
      {(practice) => (
        <Action
          purpose="alternative"
          label={props.label}
          continuation={practice().continuation}
          run={() => practice().open(props.step)}
          dataSet={{ testid: 'result-practice' }}
        />
      )}
    </Show>
  );
}
