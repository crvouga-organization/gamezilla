import type { DailyGame } from '@libs/game-puzzle-daily-shared-ts/daily-games';
import {
  type DailyResultRow,
  dailyScore,
} from '@libs/game-puzzle-daily-shared-ts/daily-results';
import { t } from '@lingui/core/macro';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  dailyDayOf,
  dailyNumberOf,
  UTC_DAY_MS,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import {
  useLocalSearchParams,
  useRouter,
} from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal } from 'solid-js';
import {
  type DailyDayEntry,
  DailyPuzzleDaysScreenView,
} from './daily-puzzle-days-screen-view';
import { dailyScoreText } from './daily-result-text';
import { useDailyResults, useUtcToday } from './use-daily-results';
import { useGameTitle } from './use-game-title';

const PAGE = 30;

function dayText(day: number, locale: string): string {
  return dateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(day * UTC_DAY_MS);
}

export function dailyDayEntries(options: {
  readonly rows: readonly DailyResultRow[];
  readonly gameId: string;
  readonly today: number;
  readonly shown: number;
  readonly locale: string;
}): readonly DailyDayEntry[] {
  const { rows, gameId, today, shown, locale } = options;
  const results = new Map(
    rows.filter((row) => row.game_id === gameId).map((row) => [row.day, row])
  );
  const latest = dailyNumberOf(today);
  const length = Math.max(0, Math.min(shown, latest));
  return Array.from({ length }, (_, i) => {
    const number = latest - i;
    const day = dailyDayOf(number);
    const row = results.get(day);
    const score = row === undefined ? null : dailyScore(row);
    const result = dailyScoreText(score);
    return {
      number,
      date: dayText(day, locale),
      result:
        score !== null && score.solved && !score.counts
          ? t`${result} · Practice`
          : result,
      state:
        score === null
          ? 'open'
          : score.solved || score.solvedLater
            ? 'solved'
            : 'missed',
    };
  });
}

/** `/daily/:gameId`: every day of one game's daily puzzle, newest first. */
export function DailyPuzzleDaysScreen(props: {
  readonly games: readonly DailyGame[];
}): JSX.Element {
  const params = useLocalSearchParams<{ gameId?: string }>();
  const router = useRouter();
  const { i18n } = useLingui();
  const title = useGameTitle();
  const results = useDailyResults();
  const today = useUtcToday();
  const [shown, setShown] = createSignal(PAGE);
  const game = createMemo(() => {
    const found = props.games.find((entry) => entry.id === params().gameId);
    return found === undefined
      ? null
      : { id: found.id, title: title(found.id) };
  });
  const days = createMemo((): readonly DailyDayEntry[] => {
    const current = game();
    const day = today();
    if (current === null || day === null) return [];
    return dailyDayEntries({
      rows: results.rows(),
      gameId: current.id,
      today: day,
      shown: shown(),
      locale: i18n().locale,
    });
  });
  const more = () => {
    const day = today();
    return day !== null && dailyNumberOf(day) > shown()
      ? () => setShown((count) => count + PAGE)
      : undefined;
  };
  return (
    <DailyPuzzleDaysScreenView
      game={game()}
      days={days()}
      onMore={more()}
      navigate={router.push}
    />
  );
}
