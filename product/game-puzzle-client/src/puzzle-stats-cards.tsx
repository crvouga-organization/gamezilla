import type { PuzzleStats } from '@product/game-puzzle-shared/stats';
import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Summary } from '@platform/ui-records-client/summary';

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
          label: <Trans>Streak</Trans>,
          value: String(props.stats.currentStreak),
          detail: <Trans>Best {props.stats.bestStreak}</Trans>,
        },
      ]}
    />
  );
}
