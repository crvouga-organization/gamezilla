import { t } from '@lingui/core/macro';
import {
  dailyNumberOf,
  lastDailyDayOf,
} from '@platform/turn-game-shared/daily-puzzles';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  type DailyStanding,
  dailyStanding,
} from '@product/game-puzzle-daily-shared/daily-results';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import { bundledPuzzleId } from '@product/game-puzzle-shared/bundled-content';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { type Accessor, createMemo } from 'solid-js';
import { daysInARow } from './daily-result-text';
import { useDailyResults, useUtcToday } from './use-daily-results';
import { useDailyShare } from './use-daily-share';

export type AttemptDaily = {
  readonly line: string;
  readonly onShare: (() => void) | undefined;
};

export function attemptDailyLine(
  standing: DailyStanding,
  today: number
): string {
  const day = t`Daily puzzle No. ${standing.number}`;
  if (standing.score?.counts === true && standing.game.current > 0)
    return `${day} · ${daysInARow(standing.game.current)}`;
  return standing.number === dailyNumberOf(today) ? day : t`${day} · Practice`;
}

export function useAttemptDaily(
  attempt: Accessor<ContentAttempt>
): Accessor<AttemptDaily | null> {
  const game = useContentGame();
  const myId = useMyId();
  const today = useUtcToday();
  const results = useDailyResults();
  const share = useDailyShare();
  const day = createMemo(() => {
    const { daily } = game.content;
    const now = today();
    const { mode, owner_id: owner, puzzle_id: puzzle } = attempt();
    if (daily === undefined || now === null) return null;
    if (mode !== 'ordinary' || owner !== myId()) return null;
    const id = bundledPuzzleId(game.id, puzzle);
    return id === null ? null : lastDailyDayOf(daily, id, now);
  });
  return createMemo(() => {
    const played = day();
    const now = today();
    if (played === null || now === null) return null;
    const standing = dailyStanding(results.rows(), game.id, played, now);
    return {
      line: attemptDailyLine(standing, now),
      onShare:
        standing.score === null
          ? undefined
          : () => share({ id: game.id, title: game.title }, standing),
    };
  });
}
