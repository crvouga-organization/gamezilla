import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { SprintPuzzle, SprintResult } from './puzzle-sprint';
import { SprintSetup } from './puzzle-sprint-review';
import {
  PracticeResults,
  SprintBest,
  SprintPlay,
  SprintStart,
} from './puzzle-sprint-view';
import { useSprintBest } from './use-puzzle-sprint';
import { useSprintBank } from './use-sprint-bank';
import { useSprintHistory } from './use-sprint-history';

type Attempt = {
  mode: 'survival' | 'retry' | 'practice';
  puzzles: readonly SprintPuzzle[];
};

type Report =
  | { mode: 'survival'; summary: SprintResult; retry?: SprintResult }
  | { mode: 'practice'; summary: SprintResult };

function SurvivalRules(): JSX.Element {
  return (
    <Narrative purpose="guidance">
      <Trans>
        Solve full lines from your past rated puzzles. Take as long as you like.
        The first wrong move ends your streak. Your rating stays the same.
      </Trans>
    </Narrative>
  );
}

function SurvivalResults(props: {
  result: SprintResult;
  retry: () => void;
  retryResult: SprintResult | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const result = props.result;
  const outcome = () => {
    if (props.retryResult?.solved) return t`Missed puzzle solved`;
    if (props.retryResult?.wrong) return t`Wrong move on retry`;
    if (result.wrong)
      return t`Wrong move on puzzle ${result.solved + result.invalid + 1}`;
    return result.completed ? t`All puzzles played` : t`Streak ended`;
  };
  return (
    <Section purpose="report">
      <Narrative purpose="result" update="event">
        {outcome()}
      </Narrative>
      <Narrative purpose="guidance">
        <Trans>Final streak: {result.solved}</Trans>
      </Narrative>
      <Show when={result.invalid > 0}>
        <Narrative purpose="guidance">
          <Trans>Unavailable puzzles excluded: {result.invalid}</Trans>
        </Narrative>
      </Show>
      <Show when={result.retry.length > 0 && !props.retryResult?.solved}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Retry missed puzzle`}
          run={props.retry}
        />
      </Show>
    </Section>
  );
}

function SurvivalReport(props: {
  report: Report;
  start: (attempt: Attempt) => void;
}): JSX.Element {
  const { report } = props;
  const { summary } = report;
  if (report.mode === 'practice')
    return (
      <PracticeResults
        result={summary}
        retry={() => props.start({ mode: 'practice', puzzles: summary.retry })}
      />
    );
  return (
    <SurvivalResults
      result={summary}
      retryResult={report.retry}
      retry={() => props.start({ mode: 'retry', puzzles: summary.retry })}
    />
  );
}

type SurvivalProps = { owner: string; onExit: () => void };

export function PuzzleSurvival(props: SurvivalProps): JSX.Element {
  const { puzzles, isLoading } = useSprintBank(props.owner);
  const scores = useSprintBest(props.owner, 'survival');
  const history = useSprintHistory(props.owner, 'survival');
  const [playing, start] = createSignal<Attempt | null>(null);
  const [result, setResult] = createSignal<Report | null>(null);
  const finish = (summary: SprintResult) => {
    const mode = playing()?.mode;
    if (!mode) return;
    if (mode === 'retry') {
      setResult((last) =>
        last?.mode === 'survival' ? { ...last, retry: summary } : last
      );
    } else {
      if (mode === 'survival') history.record(summary);
      setResult({ mode, summary });
    }
    start(null);
  };
  return (
    <Show
      when={playing()}
      keyed
      fallback={
        <SprintSetup
          mode="survival"
          result={result()?.summary ?? null}
          report={
            <Show when={result()} keyed fallback={<SurvivalRules />}>
              {(report) => <SurvivalReport report={report} start={start} />}
            </Show>
          }
        >
          <SprintBest mode="survival" scores={scores} />
          <SprintStart
            mode="survival"
            runs={history.runs()}
            ready={!isLoading()}
            again={!!result()}
            puzzles={puzzles()}
            practice={(misses) => start({ mode: 'practice', puzzles: misses })}
            play={() => start({ mode: 'survival', puzzles: puzzles() })}
            onExit={props.onExit}
          />
        </SprintSetup>
      }
    >
      {(run) => (
        <SprintPlay
          mode={run.mode}
          puzzles={run.puzzles}
          finish={finish}
          recordStreak={scores.record}
        />
      )}
    </Show>
  );
}
