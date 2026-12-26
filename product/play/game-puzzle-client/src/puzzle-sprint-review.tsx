import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Preparation } from '@product/game-ui-client/game-menu-screen';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { PuzzleReviewBoard } from './puzzle-review-board';
import type { SprintMiss, SprintMode, SprintResult } from './puzzle-sprint';

function MissedLine(props: { miss: SprintMiss }): JSX.Element {
  const { puzzle } = props.miss;
  const [solveIdx, seek] = createSignal(puzzle.idx);
  return (
    <PuzzleReviewBoard
      scope="statistics"
      companionId={undefined}
      fen={puzzle.start}
      moves={puzzle.line.join(' ')}
      reviewCursor={{ solveIdx, seek, hideFutureMoves: true }}
    />
  );
}

function SprintReview(props: {
  misses: readonly SprintMiss[];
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

export function SprintSetup(props: {
  mode: SprintMode;
  result: SprintResult | null;
  report: JSX.Element;
  help: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  const [reviewing, review] = createSignal(false);
  const misses = () => props.result?.misses;
  return (
    <Preparation
      activity="table"
      id={
        props.mode === 'timed' ? 'puzzle-sprint-setup' : 'puzzle-survival-setup'
      }
    >
      <Collection
        scope="directory"
        title={props.mode === 'timed' ? t`Puzzle sprint` : t`Puzzle survival`}
        help={props.help}
      >
        <Section purpose="directory">
          <Show
            when={reviewing() && misses()}
            fallback={
              <>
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
              <SprintReview misses={items()} close={() => review(false)} />
            )}
          </Show>
        </Section>
      </Collection>
    </Preparation>
  );
}
