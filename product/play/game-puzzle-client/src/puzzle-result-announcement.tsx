import { t } from '@lingui/core/macro';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { PuzzleResultPart } from '@product/game-puzzle-shared/puzzle-result-announcement';
import { puzzleResultAnnouncement } from '@product/game-puzzle-shared/puzzle-result-announcement';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import type { PuzzleAttempt } from './puzzle-feed-client';

function ratingWords(delta: number, after: number): string {
  if (delta > 0) return t`Your puzzle rating went up by ${delta}, to ${after}.`;
  if (delta < 0) {
    const down = -delta;
    return t`Your puzzle rating went down by ${down}, to ${after}.`;
  }
  return t`Your puzzle rating stayed at ${after}.`;
}

function partWords(part: PuzzleResultPart): string {
  if (part.kind === 'wrong') return t`Wrong move. That is not the solution.`;
  if (part.kind === 'solved') return t`Puzzle solved.`;
  if (part.kind === 'finished') return t`You finished the line.`;
  if (part.kind === 'revealed') return t`Solution shown.`;
  if (part.kind === 'skipped') return t`Puzzle skipped.`;
  if (part.kind === 'failed') return t`The attempt already counts as failed.`;
  if (part.kind === 'unrated') return t`This attempt was unrated.`;
  return ratingWords(part.delta, part.ratingAfter);
}

export function PuzzleResultAnnouncement(props: {
  readonly attempt: Pick<PuzzleAttempt, 'status' | 'statusKind' | 'completion'>;
}): JSX.Element {
  const words = createMemo(() =>
    puzzleResultAnnouncement({
      status: props.attempt.status(),
      failed: props.attempt.statusKind() === 'failed',
      completion: props.attempt.completion(),
    })
      .map(partWords)
      .join(' ')
  );
  return (
    <Supplement
      purpose="announcement"
      testId={Handles.puzzleResultAnnouncement}
    >
      {words()}
    </Supplement>
  );
}
