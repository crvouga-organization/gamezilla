import { createTimedValue, useClock } from '@pkgs/clock-client-ts/solid';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  GAME_SIDES,
  type GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { createMemo, For, Show, untrack } from 'solid-js';
import {
  type SavedVariation,
  sameVariation,
  useAnalysisNotebook,
} from './analysis-notebook';
import type { AnalysisLine } from './companion-analysis';
import type { RehearsalResult } from './companion-rehearsal';

export type Notebook = ReturnType<typeof useAnalysisNotebook>;

export function usePracticeBook(line: AnalysisLine, index: number) {
  const scope = line.source.notebook;
  const book = useAnalysisNotebook(scope?.owner ?? '', scope?.record ?? '');
  const clock = useClock();
  const record = createMemo(() => {
    const actions = line.variation().map((move) => move.action);
    const saved = book
      .entries()
      .find((entry) =>
        sameVariation(entry, { index, before: line.recorded.before, actions })
      );
    if (!saved) return undefined;
    return (player: GameSide, kind: RehearsalResult) =>
      book.record(saved, player, kind, clock.now());
  });
  return { book, record };
}

const day = 86_400_000;
function ReviewWhen(props: { due: number }) {
  const days = createTimedValue(
    (now) => Math.max(0, Math.ceil((props.due - now) / day)),
    (left) => (left > 0 ? props.due - (left - 1) * day : null)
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
