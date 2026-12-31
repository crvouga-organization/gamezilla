import { useLingui } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';

import type { ProgressSegmentState } from '@platform/ui-semantic-client/semantic-session';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { packSolvedLine } from './puzzle-pack-solved-line';

export type PuzzlePacksLibraryProgress = {
  readonly completed: number;
  readonly total: number;
  readonly started?: boolean | undefined;
  readonly segments?: readonly ProgressSegmentState[] | undefined;
};

/**
 * Where the person stands with a pack: how many of its puzzles are solved.
 * On one of its puzzles' cards the line names the pack first, so the count
 * reads as the pack's, never as the puzzle's own; on a solved puzzle's card
 * it says the puzzle is solved, then where the pack stands.
 */
export function ContentProgressLine(props: {
  progress: PuzzlePacksLibraryProgress;
  /** The pack's name, when the card is one of its puzzles. */
  pack?: string | undefined;
  /** The card's puzzle is solved. */
  solved?: boolean | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const count = () =>
    t`${props.progress.completed}\u00a0of\u00a0${props.progress.total}`;
  const solved = () =>
    packSolvedLine(props.progress.completed, props.progress.total).replaceAll(
      ' ',
      '\u00a0'
    );
  return (
    <Phrase purpose="citation" testId="content-progress">
      <Show when={props.pack} fallback={solved()}>
        {(pack) => (
          <>
            {props.solved === true
              ? t`Solved · ${count()} in ${pack()}`
              : t`Pack: ${pack()} · ${solved()}`}
          </>
        )}
      </Show>
    </Phrase>
  );
}
