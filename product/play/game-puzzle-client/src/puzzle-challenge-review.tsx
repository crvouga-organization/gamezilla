import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Preparation } from '@product/game-ui-client/game-menu-screen';
import { SpaceGameSelect } from '@product/spaces-client/game-setup-mode';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type {
  PuzzleChallengeMiss,
  PuzzleChallengeMode,
  PuzzleChallengeResult,
} from './puzzle-challenge';
import { PuzzleReviewBoard } from './puzzle-review-board';

function MissedLine(props: { miss: PuzzleChallengeMiss }): JSX.Element {
  const { puzzle } = props.miss;
  const [solveIdx, seek] = createSignal(puzzle.idx);
  return (
    <PuzzleReviewBoard
      scope="statistics"
      companionId={undefined}
      initialPosition={puzzle.start}
      moves={puzzle.line.join(' ')}
      reviewCursor={{ solveIdx, seek, hideFutureMoves: true }}
    />
  );
}

function PuzzleChallengeReview(props: {
  misses: readonly PuzzleChallengeMiss[];
  close: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const [index, select] = createSignal(0);
  const current = () => props.misses[index()];
  return (
    <>
      <Show when={current()} keyed>
        {(miss) => (
          <>
            <Narrative purpose="guidance" update="event">
              {miss.outcome === 'wrong'
                ? t`Puzzle ${miss.number} · Wrong move`
                : t`Puzzle ${miss.number} · Skipped`}
            </Narrative>
            <MissedLine miss={miss} />
          </>
        )}
      </Show>
      <Show when={props.misses.length > 1}>
        <Narrative purpose="guidance">
          <Trans>
            Missed puzzle {index() + 1} of {props.misses.length}
          </Trans>
        </Narrative>
        <Section purpose="actions">
          <Action
            scope="item"
            purpose="alternative"
            label={t`Previous missed puzzle`}
            disabled={index() === 0}
            run={() => select(index() - 1)}
          />
          <Action
            scope="item"
            purpose="alternative"
            label={t`Next missed puzzle`}
            disabled={index() === props.misses.length - 1}
            run={() => select(index() + 1)}
          />
        </Section>
      </Show>
      <Action
        scope="item"
        purpose="support"
        label={t`Back to results`}
        run={props.close}
      />
    </>
  );
}

export function PuzzleChallengeSetup(props: {
  mode: PuzzleChallengeMode;
  result: PuzzleChallengeResult | null;
  report: JSX.Element;
  help: JSX.Element;
  /** Starts a run. Out of the way while misses are under review. */
  next: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  const label = usePuzzleModeLabel();
  const { t } = useLingui();
  const [reviewing, review] = createSignal(false);
  const misses = () => props.result?.misses;
  return (
    <Preparation
      activity="table"
      id={
        props.mode === 'sprint'
          ? 'puzzle-sprint-setup'
          : 'puzzle-survival-setup'
      }
      next={<Show when={!(reviewing() && misses())}>{props.next}</Show>}
    >
      <Collection scope="directory" title={label(props.mode)} help={props.help}>
        <Section purpose="directory">
          <Show
            when={reviewing() && misses()}
            fallback={
              <>
                <SpaceGameSelect />
                {props.report}
                <Show when={misses()?.length}>
                  <Action
                    scope="item"
                    purpose="alternative"
                    label={
                      misses()?.length === 1
                        ? t`Review missed puzzle`
                        : t`Review missed puzzles`
                    }
                    run={() => review(true)}
                  />
                </Show>
                {props.children}
              </>
            }
          >
            {(items) => (
              <PuzzleChallengeReview
                misses={items()}
                close={() => review(false)}
              />
            )}
          </Show>
        </Section>
      </Collection>
    </Preparation>
  );
}
