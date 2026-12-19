import { Preparation } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { SprintPuzzle, SprintResult } from './puzzle-sprint';
import { SprintBest, SprintPlay, SprintStart } from './puzzle-sprint-view';
import { useSprintBest } from './use-puzzle-sprint';
import { useSprintBank } from './use-sprint-bank';
import { useSprintHistory } from './use-sprint-history';

type Attempt = {
  mode: 'survival' | 'retry';
  puzzles: readonly SprintPuzzle[];
};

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
  practice: SprintResult | null;
}): JSX.Element {
  const { t } = useLingui();
  const result = props.result;
  const outcome = () => {
    if (props.practice?.solved) return t`Missed puzzle solved`;
    if (props.practice?.wrong) return t`Wrong move on retry`;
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
      <Show when={result.retry.length > 0 && !props.practice?.solved}>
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

type SurvivalProps = { owner: string; onExit: () => void };

export function PuzzleSurvival(props: SurvivalProps): JSX.Element {
  const { puzzles, isLoading } = useSprintBank(props.owner);
  const scores = useSprintBest(props.owner, 'survival');
  const history = useSprintHistory(props.owner, 'survival');
  const [playing, start] = createSignal<Attempt | null>(null);
  const [result, setResult] = createSignal<SprintResult | null>(null);
  const [practice, setPractice] = createSignal<SprintResult | null>(null);
  const finish = (summary: SprintResult) => {
    if (playing()?.mode === 'retry') setPractice(summary);
    else {
      history.record(summary);
      setResult(summary);
      setPractice(null);
    }
    start(null);
  };
  return (
    <Show
      when={playing()}
      keyed
      fallback={
        <Preparation activity="table" id="puzzle-survival-setup">
          <Section purpose="directory">
            <Heading purpose="section">
              <Trans>Puzzle survival</Trans>
            </Heading>
            <Show when={result()} keyed fallback={<SurvivalRules />}>
              {(summary) => (
                <SurvivalResults
                  result={summary}
                  practice={practice()}
                  retry={() => start({ mode: 'retry', puzzles: summary.retry })}
                />
              )}
            </Show>
            <SprintBest mode="survival" scores={scores} />
            <SprintStart
              mode="survival"
              runs={history.runs()}
              ready={!isLoading()}
              again={!!result()}
              total={puzzles().length}
              play={() => start({ mode: 'survival', puzzles: puzzles() })}
              onExit={props.onExit}
            />
          </Section>
        </Preparation>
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
