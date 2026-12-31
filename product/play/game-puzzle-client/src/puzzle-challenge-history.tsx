// @io-wall-ok locale

import { assert } from '@platform/assert-shared/singleton';
import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { formatPuzzleClock } from '@product/game-puzzle-shared/puzzle-clock';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type {
  PuzzleChallengeEntry,
  PuzzleChallengeMode,
} from './puzzle-challenge';
import {
  indexPuzzleChallengeEntries,
  retryPuzzles,
} from './puzzle-challenge-misses';
import { recurringThemes } from './puzzle-challenge-themes';
import { usePuzzleGame } from './puzzle-feed-game-context';
import type { PuzzleChallengeRun } from './use-puzzle-challenge-history';

function recentBests(runs: readonly PuzzleChallengeRun[], now: number) {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const previous = new Date(now).setHours(-24, 0, 0, 0);
  let next = new Date(now).setHours(24, 0, 0, 0);
  let today: number | undefined;
  let yesterday: number | undefined;
  for (const { at, solved } of runs) {
    if (at > now) next = Math.min(next, at);
    else if (at >= midnight) today = Math.max(today ?? 0, solved);
    else if (at >= previous) yesterday = Math.max(yesterday ?? 0, solved);
  }
  return { today, yesterday, next };
}

function RecentBests(props: {
  mode: PuzzleChallengeMode;
  runs: readonly PuzzleChallengeRun[];
}) {
  const { i18n } = useLingui();
  const scores = createDisplayTimedValue(
    (now) => recentBests(props.runs, now),
    ({ next }) => next
  );
  const score = (value: number | undefined) =>
    value === undefined ? '—' : i18n().number(value);
  return (
    <Show
      when={scores().today !== undefined || scores().yesterday !== undefined}
    >
      <Entry
        behavior="read"
        title={
          props.mode === 'sprint' ? (
            <Trans>Recent bests · Puzzles solved</Trans>
          ) : (
            <Trans>Recent bests · Streak</Trans>
          )
        }
        description={
          <Trans>
            Today {score(scores().today)} · Yesterday{' '}
            {score(scores().yesterday)}
          </Trans>
        }
        dataSet={{ testid: 'puzzle-run-recent-bests' }}
      />
    </Show>
  );
}

function RunEntry(props: { run: PuzzleChallengeRun }): JSX.Element {
  const { t, i18n } = useLingui();
  const details = () => {
    const { elapsedMs, wrong, skipped } = props.run;
    if (elapsedMs === null)
      return wrong ? t`Wrong move` : t`All puzzles played`;
    return t`${formatPuzzleClock(elapsedMs)} · ${wrong} wrong · ${skipped} skipped`;
  };
  return (
    <Entry
      behavior="read"
      title={
        props.run.elapsedMs === null
          ? t`Streak ${props.run.solved}`
          : t`${props.run.solved} solved`
      }
      description={details()}
      value={i18n().date(new Date(props.run.at), {
        dateStyle: 'short',
        timeStyle: 'short',
      })}
      valueKind="timestamp"
    />
  );
}

type Practice = {
  puzzles: readonly PuzzleChallengeEntry[];
  practice: (puzzles: readonly PuzzleChallengeEntry[]) => void;
};

function MissedPuzzlePractice(props: {
  run: PuzzleChallengeRun;
  puzzles: ReadonlyMap<string, PuzzleChallengeEntry>;
  practice: Practice['practice'];
}) {
  const { t } = useLingui();
  const puzzles = createMemo(() => retryPuzzles(props.run, props.puzzles));
  const count = () => props.run.wrong + props.run.skipped;
  return (
    <Show when={count() > 0}>
      <Show
        when={puzzles().length}
        fallback={
          <Entry
            behavior="read"
            title={<Trans>Missed puzzles unavailable on this device</Trans>}
          />
        }
      >
        <Entry
          behavior="open"
          title={t`Practice missed puzzles`}
          description={
            <Trans>
              {puzzles().length} of {count()} available · Untimed and unscored
            </Trans>
          }
          run={() => props.practice(puzzles())}
        />
      </Show>
    </Show>
  );
}

function ThemePractice(props: {
  runs: readonly PuzzleChallengeRun[];
  puzzles: ReadonlyMap<string, PuzzleChallengeEntry>;
  practice: Practice['practice'];
}) {
  const { themes } = usePuzzleGame().client;
  if (!themes?.practice) return null;
  const { t } = useLingui();
  const topics = themes.practice.filter((choice) =>
    themes.choices.includes(choice)
  );
  const suggestions = createMemo(() =>
    recurringThemes(props.runs, props.puzzles, topics)
  );
  return (
    <Show when={suggestions().length}>
      <Entry
        behavior="read"
        title={<Trans>Theme Practice</Trans>}
        description={
          <Trans>
            Start with misses, then try other available puzzles on that theme.
            Practice is untimed and unscored.
          </Trans>
        }
      />
      <For each={suggestions()}>
        {(item) => (
          <Entry
            behavior="open"
            title={t`Practice ${themes.label(item.theme)}`}
            description={
              <Trans>
                <Plural value={item.misses} one="# puzzle" other="# puzzles" />{' '}
                missed or skipped across{' '}
                <Plural value={item.runs} one="# run" other="# runs" /> ·{' '}
                {item.puzzles.length} to practice
              </Trans>
            }
            dataSet={{ testid: 'puzzle-practice-theme-' + item.theme }}
            run={() => props.practice(item.puzzles)}
          />
        )}
      </For>
    </Show>
  );
}

function RunList(props: Practice & { runs: readonly PuzzleChallengeRun[] }) {
  const available = createMemo(() =>
    indexPuzzleChallengeEntries(props.puzzles)
  );
  return (
    <>
      <ThemePractice
        runs={props.runs}
        puzzles={available()}
        practice={props.practice}
      />
      <For each={props.runs}>
        {(run) => (
          <>
            <RunEntry run={run} />
            <MissedPuzzlePractice
              run={run}
              puzzles={available()}
              practice={props.practice}
            />
          </>
        )}
      </For>
    </>
  );
}

type HistoryProps = Practice & {
  mode: PuzzleChallengeMode;
  runs: readonly PuzzleChallengeRun[] | null;
};

function useRunSummary(props: HistoryProps) {
  const { t, i18n } = useLingui();
  return () => {
    const runs = props.runs;
    if (!runs?.length) return t`No completed runs on this device yet`;
    const [latest, previous] = runs;
    if (!latest || !previous) return t`1 completed run on this device`;
    assert.positiveInteger(
      runs.length,
      'puzzle challenge history runs must be non-empty'
    );
    const average = i18n().number(
      runs.reduce((sum, run) => sum + run.solved, 0) / runs.length,
      { maximumFractionDigits: 1 }
    );
    const change = i18n().number(latest.solved - previous.solved, {
      signDisplay: 'exceptZero',
    });
    return props.mode === 'sprint'
      ? t`Last ${runs.length} sprints · Average solved ${average} · Latest vs previous ${change}`
      : t`Last ${runs.length} runs · Average streak ${average} · Latest vs previous ${change}`;
  };
}

export function PuzzleChallengeHistory(props: HistoryProps): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const summary = useRunSummary(props);
  return (
    <Show
      when={props.runs}
      fallback={
        <Narrative purpose="guidance">
          <Trans>Run history unavailable on this device.</Trans>
        </Narrative>
      }
    >
      {(runs) => (
        <Collection scope="sequence">
          <Entry
            behavior="disclose"
            topic="gameHistory"
            title={<Trans>Run history</Trans>}
            description={summary()}
            expanded={open()}
            run={() => setOpen((value) => !value)}
          />
          <Show when={open()}>
            <Entry
              behavior="read"
              title={<Trans>Newest first · Up to 10 runs on this device</Trans>}
              description={
                <Trans>Retries and runs ended early are excluded.</Trans>
              }
            />
            <Show when={runs().length}>
              <RecentBests mode={props.mode} runs={runs()} />
            </Show>
            <RunList
              runs={runs()}
              puzzles={props.puzzles}
              practice={props.practice}
            />
          </Show>
        </Collection>
      )}
    </Show>
  );
}
