// @io-wall-ok locale
import { formatPuzzleClock } from '@libs/game-puzzle-shared-ts/puzzle-clock';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { createTimedValue } from '@pkgs/clock-client-ts/solid';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { usePuzzleGame } from './puzzle-game-context';
import type { SprintMode, SprintPuzzle } from './puzzle-sprint';
import { indexSprintPuzzles, retryPuzzles } from './sprint-misses';
import { recurringThemes } from './sprint-themes';
import type { SprintRun } from './use-sprint-history';

function recentBests(runs: readonly SprintRun[], now: number) {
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

function RecentBests(props: { mode: SprintMode; runs: readonly SprintRun[] }) {
  const { i18n } = useLingui();
  const scores = createTimedValue(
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
          props.mode === 'timed' ? (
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

function RunEntry(props: { run: SprintRun }): JSX.Element {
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
  puzzles: readonly SprintPuzzle[];
  practice: (puzzles: readonly SprintPuzzle[]) => void;
};

function PracticeMisses(props: {
  run: SprintRun;
  puzzles: ReadonlyMap<string, SprintPuzzle>;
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
          title={t`Practice misses`}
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

function PracticeThemesContent(props: {
  runs: readonly SprintRun[];
  puzzles: ReadonlyMap<string, SprintPuzzle>;
  practice: Practice['practice'];
  themes: NonNullable<ReturnType<typeof usePuzzleGame>['client']['themes']>;
  practiceThemes: readonly string[];
}) {
  const { t } = useLingui();
  const topics = createMemo(() =>
    props.practiceThemes.filter((choice) =>
      props.themes.choices.includes(choice)
    )
  );
  const suggestions = createMemo(() =>
    recurringThemes(props.runs, props.puzzles, topics())
  );
  return (
    <Show when={suggestions().length}>
      <Entry
        behavior="read"
        title={<Trans>Recurring themes</Trans>}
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
            title={t`Practice ${props.themes.label(item.theme)}`}
            description={
              <Trans>
                {item.misses} puzzles missed or skipped across {item.runs} runs
                · {item.puzzles.length} to practice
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

function PracticeThemes(props: {
  runs: readonly SprintRun[];
  puzzles: ReadonlyMap<string, SprintPuzzle>;
  practice: Practice['practice'];
}) {
  const { themes } = usePuzzleGame().client;
  return (
    <Show when={themes?.practice}>
      {(practiceThemes) => (
        <Show when={themes}>
          {(loadedThemes) => (
            <PracticeThemesContent
              runs={props.runs}
              puzzles={props.puzzles}
              practice={props.practice}
              themes={loadedThemes()}
              practiceThemes={practiceThemes()}
            />
          )}
        </Show>
      )}
    </Show>
  );
}

function RunList(props: Practice & { runs: readonly SprintRun[] }) {
  const available = createMemo(() => indexSprintPuzzles(props.puzzles));
  return (
    <>
      <PracticeThemes
        runs={props.runs}
        puzzles={available()}
        practice={props.practice}
      />
      <For each={props.runs}>
        {(run) => (
          <>
            <RunEntry run={run} />
            <PracticeMisses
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
  mode: SprintMode;
  runs: readonly SprintRun[] | null;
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
      'sprint history runs must be non-empty'
    );
    const average = i18n().number(
      runs.reduce((sum, run) => sum + run.solved, 0) / runs.length,
      { maximumFractionDigits: 1 }
    );
    const change = i18n().number(latest.solved - previous.solved, {
      signDisplay: 'exceptZero',
    });
    return props.mode === 'timed'
      ? t`Last ${runs.length} sprints · Average solved ${average} · Latest vs previous ${change}`
      : t`Last ${runs.length} runs · Average streak ${average} · Latest vs previous ${change}`;
  };
}

export function SprintHistory(props: HistoryProps): JSX.Element {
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
