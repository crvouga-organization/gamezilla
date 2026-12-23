import type { PuzzleGameLogEntry } from '@product/game-puzzle-shared/stats';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

/** How a played puzzle went, then how hard it was, wherever the log names it. */
export function PuzzleLogOutcome(props: {
  readonly entry: PuzzleGameLogEntry;
  readonly testId: string;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Phrase
      purpose="citation"
      testId={props.testId}
      dataSet={{ puzzle: props.entry.puzzleId }}
    >
      <Switch fallback={<Trans>Abandoned</Trans>}>
        <Match when={props.entry.outcome === 'solved'}>
          <Trans>Solved</Trans>
        </Match>
        <Match when={props.entry.outcome === 'failed'}>
          <Trans>Failed</Trans>
        </Match>
      </Switch>
      {' · '}
      <Phrase purpose="measurement" meaning="inactive">
        {t`Puzzle\u00a0rating\u00a0${props.entry.puzzleRating}`}
      </Phrase>
    </Phrase>
  );
}
