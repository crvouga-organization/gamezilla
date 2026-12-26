import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { formatPuzzleClock } from '@product/game-puzzle-shared/puzzle-clock';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PuzzleChallengeResult } from './puzzle-challenge';

export function PuzzleSprintRules(): JSX.Element {
  return (
    <Narrative purpose="guidance">
      <Trans>
        You have 60 seconds to solve puzzles you’ve played before. Finish all
        the moves in a puzzle to score a point. If you skip or make a wrong
        move, you’ll go straight to the next puzzle. Your rating stays the same.
      </Trans>
    </Narrative>
  );
}

export function PuzzleSprintResults(props: {
  result: PuzzleChallengeResult;
  retry: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const result = props.result;
  return (
    <Section purpose="report">
      <Narrative purpose="result">
        {result.elapsedMs === null
          ? result.completed
            ? t`Practice complete`
            : t`Practice ended early`
          : result.expired
            ? t`Time’s up`
            : result.completed
              ? t`Sprint complete`
              : t`Sprint ended early`}
      </Narrative>
      <Narrative purpose="guidance" update="event">
        <Trans>
          {result.solved} solved · {result.wrong} wrong · {result.skipped}{' '}
          skipped
        </Trans>
      </Narrative>
      <Narrative purpose="guidance">
        {result.elapsedMs === null ? (
          <Trans>Practice leaves scores and ratings unchanged.</Trans>
        ) : (
          <Trans>Time used {formatPuzzleClock(result.elapsedMs)}</Trans>
        )}
      </Narrative>
      <Show when={result.invalid > 0}>
        <Narrative purpose="guidance">
          <Trans>Unavailable puzzles excluded: {result.invalid}</Trans>
        </Narrative>
      </Show>
      <Show when={result.retry.length > 0}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Retry missed puzzles`}
          run={props.retry}
        />
      </Show>
    </Section>
  );
}
