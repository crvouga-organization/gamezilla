import { useLingui } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Guidance } from '@product/game-companion-client/guidance';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { AttemptPrompt } from './use-puzzle-pack-attempt-cues';

type AttemptCompanionProps = {
  readonly solved: boolean;
  readonly description: string;
  readonly prompt: AttemptPrompt | undefined;
  readonly spectating?: boolean | undefined;
  /** The attempt cannot be played (read-only, rules changed, unopenable). */
  readonly blocked?: boolean | undefined;
};

function usePackMessage(props: AttemptCompanionProps) {
  const { t } = useLingui();
  return () => {
    if (props.solved) return t`Puzzle solved! Review the board or keep going.`;
    const query = props.prompt?.query;
    switch (query?.['topic']) {
      case 'path-cut':
        return t`One path was cut. Which end still has room to go around?`;
      case 'pair-connected':
        return t`Pair connected. Check which ends have only one way out.`;
      case 'crate-home':
        return t`On target! Can you still get behind the other crates?`;
      case 'push':
        return t`Before pushing again, check where you can stand afterward.`;
      case 'word-accepted':
        return t`Word accepted. Look for a letter that can join another word.`;
      default:
        // The companion is always present, so a missing cue still needs a
        // standing line. Keep the goal behind the help button when no cue
        // has arrived, and stay neutral when the attempt cannot be played.
        if (props.spectating) return t`Watching the host solve this puzzle.`;
        if (props.blocked)
          return (
            props.description.trim() ||
            t`Try a move. You can undo it or restart at any time.`
          );
        if (props.prompt === undefined)
          return t`Try a move. You can undo it or restart at any time.`;
        return (
          props.description.trim() ||
          t`Try a move. You can undo it or restart at any time.`
        );
    }
  };
}

export function AttemptCompanion(props: AttemptCompanionProps): JSX.Element {
  const message = usePackMessage(props);
  const mood = () => {
    if (props.solved) return 'pleased';
    if (props.prompt?.query['topic'] === 'path-cut') return 'concerned';
    return props.prompt?.query.concept === 'puzzleProgress'
      ? 'curious'
      : 'calm';
  };
  return (
    <>
      <Show
        when={!props.solved && !props.spectating && props.prompt?.hintMessage}
      >
        {(line) => (
          <Narrative
            purpose="guidance"
            update="event"
            testId="puzzle-hint-explanation"
          >
            {line()}
          </Narrative>
        )}
      </Show>
      <Guidance
        purpose="puzzle"
        prompt={props.prompt}
        subject={undefined}
        waiting={false}
        message={message()}
        mood={mood()}
      />
    </>
  );
}
