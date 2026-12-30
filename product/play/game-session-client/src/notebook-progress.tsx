import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import { useClockContext } from '@platform/clock-client/solid';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { createMemo, For, Show, untrack } from 'solid-js';
import {
  type SavedVariation,
  sameVariation,
  useAnalysisNotebook,
} from './analysis-notebook';
import type { AnalysisLine } from './companion-analysis';
import type { RehearsalResult } from './companion-rehearsal';

export type Notebook = ReturnType<typeof useAnalysisNotebook>;

export type PracticeBook = ReturnType<typeof usePracticeBook>;

export function usePracticeBook(line: AnalysisLine) {
  const scope = line.source.notebook;
  const book = useAnalysisNotebook(scope?.owner ?? '', scope?.record ?? '');
  const time = useClockContext();
  const current = createMemo(
    (): SavedVariation => ({
      index: line.index,
      before: line.recorded.before,
      actions: line.variation().map((move) => move.action),
    })
  );
  const saved = createMemo(() =>
    book.entries().find((entry) => sameVariation(entry, current()))
  );
  const recordResult = createMemo(() => {
    const entry = saved();
    if (!entry) return undefined;
    return (player: GameSide, kind: RehearsalResult) =>
      book.record(entry, player, kind, time.clock.now());
  });
  return { ...book, current, saved, recordResult };
}

const DAY_MS = 86_400_000;
function ReviewWhen(props: { due: number }) {
  const days = createDisplayTimedValue(
    (now) => Math.max(0, Math.ceil((props.due - now) / DAY_MS)),
    (left) => (left > 0 ? props.due - (left - 1) * DAY_MS : null)
  );
  return (
    <Show when={days() > 0} fallback={<Trans>Review now</Trans>}>
      <Plural value={days()} one="Review in # day" other="Review in # days" />
    </Show>
  );
}

export function NotebookProgress(props: {
  entry: SavedVariation;
  line: AnalysisLine;
  preview?: boolean;
}) {
  const { game } = untrack(() => props.line.source);
  const sides = createMemo(() =>
    GAME_SIDES.filter((side) => props.entry.practice?.[side])
  );
  return (
    <Show when={sides().length}>
      <Narrative
        purpose="metadata"
        update="event"
        testId={props.preview ? undefined : 'companion-line-progress'}
      >
        <For each={sides()}>
          {(side, index) => (
            <Show when={props.entry.practice?.[side]}>
              {(review) => (
                <Phrase
                  purpose="metadata"
                  testId={
                    props.preview
                      ? undefined
                      : 'companion-line-progress-' + side
                  }
                >
                  {index() ? ' · ' : ''}
                  {game.sideLabel(side)}
                  {' · '}
                  <ReviewWhen due={review().due} />
                  <Show when={!props.preview && review().misses > 0}>
                    {' · '}
                    <Plural
                      value={review().misses}
                      one="# attempt with help"
                      other="# attempts with help"
                    />
                  </Show>
                </Phrase>
              )}
            </Show>
          )}
        </For>
      </Narrative>
    </Show>
  );
}
