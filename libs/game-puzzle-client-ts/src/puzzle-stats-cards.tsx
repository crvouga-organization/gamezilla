import type { PuzzleStats } from '@libs/game-puzzle-shared-ts/stats';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Summary } from '@pkgs/ui-records-client-ts/summary';

import type { JSX } from '@solidjs/web';

export type PuzzleStatsCardsProps = {
  stats: PuzzleStats;
};

/** The player's totals, as one quiet strip of figures. */
export function PuzzleStatsCards(props: PuzzleStatsCardsProps): JSX.Element {
  return (
    <Summary
      state="ready"
      label={t`Puzzle totals`}
      figures={[
        {
          label: <Trans>Played</Trans>,
          value: String(props.stats.totalPlayed),
          valueTestId: 'chess-stats-played',
        },
        {
          label: <Trans>Solved</Trans>,
          value: String(props.stats.totalSolved),
          valueTestId: 'chess-stats-solved',
        },
        {
          label: <Trans>Missed</Trans>,
          value: String(props.stats.totalPlayed - props.stats.totalSolved),
        },
        {
          label: <Trans>Accuracy</Trans>,
          value: `${props.stats.accuracy}%`,
          valueTestId: 'chess-stats-accuracy',
        },
        {
          label: <Trans>Best streak</Trans>,
          value: String(props.stats.bestStreak),
        },
        {
          label: <Trans>Streak</Trans>,
          value: String(props.stats.currentStreak),
        },
      ]}
    />
  );
}
