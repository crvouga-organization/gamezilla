import { formatPuzzleRating } from '@libs/game-puzzle-shared-ts/rating';
import type { PuzzleStats } from '@libs/game-puzzle-shared-ts/stats';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Heading, Narrative } from '@pkgs/ui-root-client-ts/semantic-content';

import { Sparkline } from '@pkgs/ui-root-client-ts/sparkline';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { Surface } from '@pkgs/ui-root-client-ts/surface';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';

function signed(change: number): string {
  return change > 0 ? `+${change}` : String(change);
}

function Extremes(props: { readonly series: readonly number[] }): JSX.Element {
  return (
    <StackHorizontal justify="between">
      <Narrative purpose="range">
        <Trans>Lowest {Math.min(...props.series)}</Trans>
      </Narrative>
      <Narrative purpose="range">
        <Trans>Highest {Math.max(...props.series)}</Trans>
      </Narrative>
    </StackHorizontal>
  );
}

export type PuzzleRatingCardProps = {
  readonly stats: PuzzleStats;
  /** The summary names the figure for tests; the trend repeats it. */
  readonly ratingTestId?: string | undefined;
  readonly chartTestId?: string | undefined;
};

/**
 * The puzzle rating on one card: the number, how far it has moved over the
 * drawn series, and the series as a chart with its lowest and highest said
 * in numbers. With nothing rated yet it is the number alone.
 */
export function PuzzleRatingCard(props: PuzzleRatingCardProps): JSX.Element {
  const series = () => props.stats.ratingSeries;
  const drawn = createMemo(() => (series().length > 1 ? series() : undefined));
  const change = (): number => (series().at(-1) ?? 0) - (series()[0] ?? 0);
  return (
    <Surface kind="panel" padding="lg" gap="md" self="stretch">
      <StackHorizontal align="end" justify="between" gap="md">
        <StackVertical gap="xs">
          <Narrative purpose="annotation">
            <Trans>Puzzle rating</Trans>
          </Narrative>
          <Heading purpose="rating" testId={props.ratingTestId}>
            {formatPuzzleRating({
              rating: props.stats.currentRating,
              provisional: props.stats.provisional,
            })}
          </Heading>
        </StackVertical>
        <Show when={drawn()}>
          <Narrative purpose="result" movement={{ delta: change() }}>
            {signed(change())}
          </Narrative>
        </Show>
      </StackHorizontal>
      <Show when={drawn()}>
        {(values) => (
          <>
            <Sparkline
              values={values()}
              size="lg"
              filled
              testId={props.chartTestId}
            />
            <Extremes series={values()} />
          </>
        )}
      </Show>
    </Surface>
  );
}
