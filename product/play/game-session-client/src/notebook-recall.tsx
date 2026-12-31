import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import { useClockContext } from '@platform/clock-client/solid';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { createSignal, Show } from 'solid-js';
import type { SavedVariation } from './analysis-notebook';
import { type AnalysisSource, rehearsalLine } from './companion-analysis';
import {
  createRehearsal,
  type Rehearsal,
  rehearsalSides,
} from './companion-rehearsal';
import type { Notebook } from './notebook-progress';

type Review = { entry: SavedVariation; player: GameSide; due: number };

function pendingReviews(entries: readonly SavedVariation[], now: number) {
  const queue: Review[] = [];
  let next = Infinity;
  for (const entry of entries) {
    for (const player of GAME_SIDES) {
      const data = entry.practice?.[player];
      if (!data) continue;
      if (data.due <= now) queue.push({ entry, player, due: data.due });
      else next = Math.min(next, data.due);
    }
  }
  queue.sort((a, b) => a.due - b.due);
  return { queue, next };
}

function replay(source: AnalysisSource, review: Review) {
  const { entry, player } = review;
  if (source.moves[entry.index]?.before !== entry.before) return null;
  const line = rehearsalLine(source, entry.index, entry.actions);
  if (!line) return null;
  const { root } = line;
  if (!rehearsalSides(line.variation(), root).includes(player)) return null;
  return { line, root };
}

export function nextRehearsal(
  source: AnalysisSource,
  book: Notebook,
  now: () => number
): Rehearsal | undefined {
  for (const review of pendingReviews(book.entries(), now()).queue) {
    const position = replay(source, review);
    if (!position) continue;
    const { entry, player } = review;
    const round = createRehearsal(
      position.line,
      position.root,
      player,
      (kind) => book.record(entry, player, kind, now())
    );
    return { ...round, queued: true };
  }
  return undefined;
}

export function DuePractice(props: {
  source: AnalysisSource;
  book: Notebook;
  start: (round: Rehearsal) => void;
  continuing?: boolean;
}) {
  const time = useClockContext();
  const [invalid, flag] = createSignal(false);
  const due = createDisplayTimedValue(
    (now) => pendingReviews(props.book.entries(), now),
    ({ next }, now) =>
      Number.isFinite(next) ? Math.min(now + 86_400_000, next) : null
  );
  function start() {
    const round = nextRehearsal(props.source, props.book, () =>
      time.clock.now()
    );
    if (round) props.start(round);
    else flag(true);
  }
  return (
    <Show
      when={
        due().queue.length > 0 &&
        !props.book.pending() &&
        props.book.error() !== 'practice'
      }
    >
      <Action
        purpose="alternative"
        label={
          props.continuing ? (
            <Trans>Next due exercise</Trans>
          ) : (
            <Trans>Practice due lines</Trans>
          )
        }
        run={start}
        dataSet={{ testid: 'companion-practice-due' }}
      />
      <Show when={invalid()}>
        <Narrative purpose="metadata" update="event">
          <Trans>
            Couldn’t replay these exercises. Check the positions in Saved lines.
          </Trans>
        </Narrative>
      </Show>
    </Show>
  );
}
