import { useMyId } from '@libs/auth-client-ts/use-current-user';
import type { ContentAttempt } from '@libs/game-puzzle-shared-ts/attempt-types';
import { bundledPuzzleId } from '@libs/game-puzzle-shared-ts/bundled-content';
import {
  type DailyStanding,
  dailyStanding,
} from '@libs/game-puzzle-shared-ts/daily-results';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { t } from '@lingui/core/macro';
import { lastDailyDayOf } from '@pkgs/turn-game-shared-ts/daily-puzzles';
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
  isToday: boolean
): string {
  const day = t`Daily puzzle No. ${standing.number}`;
  if (standing.score?.counts === true && standing.game.current > 0)
    return `${day} · ${daysInARow(standing.game.current)}`;
  return isToday ? day : t`${day} · Practice`;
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
      line: attemptDailyLine(standing, played === now),
      onShare:
        standing.score === null
          ? undefined
          : () => share({ id: game.id, title: game.title }, standing),
    };
  });
}
