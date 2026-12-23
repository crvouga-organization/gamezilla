import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createEffect, Show, untrack } from 'solid-js';
import { dailyResult, useDailyChoice } from './puzzle-daily';
import { usePuzzleGame } from './puzzle-game-context';
import { usePuzzleEntityAndInteractions } from './puzzle-play-queries';
import { usePuzzleProfileRating } from './use-effective-puzzle-rating';
import { usePuzzleCandidatesQuery } from './use-puzzle-candidates-query';

function ChooseDaily(props: {
  daily: ReturnType<typeof useDailyChoice>;
}): JSX.Element {
  const profile = usePuzzleProfileRating();
  const args = {
    ownerId: useMyId(),
    rating: profile.rating,
    currentPuzzleId: () => null,
    themes: () => [],
    halfWindow: () => null,
  };
  const unseen = usePuzzleCandidatesQuery({
    ...args,
    historyFilter: () => 'neverSeen',
  });
  const all = usePuzzleCandidatesQuery({ ...args, historyFilter: () => 'any' });
  createEffect(
    () =>
      profile.isLoading() || unseen.isLoading() || all.isLoading()
        ? null
        : { fresh: unseen.rows(), pool: all.rows() },
    (rows) => {
      if (rows) untrack(() => props.daily.choose(rows.fresh, rows.pool));
    }
  );
  return null;
}

type DailyActions = {
  pendingPuzzle: string | null;
  onStart: (id: string) => void;
};

export function DailyAction(
  props: DailyActions & {
    id: string;
    result: ReturnType<typeof dailyResult>;
    available: boolean;
  }
): JSX.Element {
  const blocked = () =>
    props.pendingPuzzle !== null && props.pendingPuzzle !== props.id;
  const label = () => {
    if (props.pendingPuzzle === props.id) return t`Resume daily puzzle`;
    if (props.result === 'solved') return t`Replay daily puzzle`;
    return props.result === 'missed'
      ? t`Retry daily puzzle`
      : t`Play daily puzzle`;
  };
  return (
    <Section purpose="actions">
      <Action
        scope="item"
        purpose="alternative"
        label={label()}
        disabled={blocked() || !props.available}
        run={() => props.onStart(props.id)}
        dataSet={{ testid: 'chess-puzzle-daily' }}
      />
      <Narrative purpose="guidance">
        <Show
          when={blocked()}
          fallback={
            <Show
              when={props.available}
              fallback={<Trans>Waiting for the daily puzzle to sync.</Trans>}
            >
              <Show
                when={props.result === 'solved'}
                fallback={
                  <Trans>
                    Picked for you on this device. Changes at midnight UTC.
                  </Trans>
                }
              >
                <Trans>
                  Solved today. A new puzzle arrives at midnight UTC.
                </Trans>
              </Show>
            </Show>
          }
        >
          <Trans>Finish your current puzzle first.</Trans>
        </Show>
      </Narrative>
    </Section>
  );
}

export function DailyPuzzle(props: DailyActions): JSX.Element {
  const daily = useDailyChoice(useMyId(), usePuzzleGame().namespace);
  return (
    <Show when={daily.ready()}>
      <Show
        when={daily.current()}
        keyed
        fallback={<ChooseDaily daily={daily} />}
      >
        {(choice) => {
          const puzzle = usePuzzleEntityAndInteractions(() => choice.id);
          return (
            <DailyAction
              id={choice.id}
              pendingPuzzle={props.pendingPuzzle}
              onStart={props.onStart}
              result={dailyResult(choice, puzzle.interactions)}
              available={
                puzzle.interactionsReady &&
                !puzzle.isLoading &&
                !!puzzle.fen &&
                !!puzzle.movesStr
              }
            />
          );
        }}
      </Show>
    </Show>
  );
}
