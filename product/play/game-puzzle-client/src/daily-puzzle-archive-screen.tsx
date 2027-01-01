import { t } from '@lingui/core/macro';
import { createSteadySignal } from '@platform/clock-client/steady';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  dailyDayOf,
  dailyNumberOf,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import type { DailyPuzzleGame } from '@product/game-puzzle-daily-shared/daily-puzzle-games';
import {
  type DailyResultRow,
  dailyScore,
} from '@product/game-puzzle-daily-shared/daily-results';
import type { JSX } from '@solidjs/web';
import { createMemo, untrack } from 'solid-js';
import { useDailyArchive } from './daily-archive-visit';
import {
  type DailyDayEntry,
  DailyPuzzleArchiveScreenView,
} from './daily-puzzle-archive-screen-view';
import { dailyScoreText } from './daily-result-text';
import { useDailyResults, useUtcToday } from './use-daily-results';
import { useGameTitle } from './use-game-title';
import { usePrepareGames } from './use-prepare-games';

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
export function DailyPuzzleArchiveScreen(props: {
  readonly games: readonly DailyPuzzleGame[];
}): JSX.Element {
  usePrepareGames();
  const params = useLocalSearchParams<{ gameId?: string }>();
  const router = useRouter();
  const { i18n } = useLingui();
  const title = useGameTitle();
  const results = useDailyResults();
  const today = useUtcToday();
  const archive = useDailyArchive();
  const returned = untrack(() => archive?.selected());
  const selected = () =>
    returned && returned.gameId === params().gameId ? returned : undefined;
  const [oldest, setOldest] = createSteadySignal(
    () => params().gameId,
    () => selected()?.oldest
  );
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
    const first = oldest();
    return dailyDayEntries({
      rows: results.rows(),
      gameId: current.id,
      today: day,
      shown: first === undefined ? PAGE : dailyNumberOf(day) - first + 1,
      locale: i18n().locale,
    });
  });
  const more = () => {
    const first = days().at(-1)?.number;
    return first !== undefined && first > 1
      ? () => setOldest(Math.max(1, first - PAGE))
      : undefined;
  };
  const choose = (number: number) => {
    const current = game();
    if (current)
      archive?.select({
        gameId: current.id,
        number,
        oldest: days().at(-1)?.number ?? number,
      });
  };
  return (
    <DailyPuzzleArchiveScreenView
      game={game()}
      days={days()}
      selected={selected()?.number}
      onChoose={choose}
      onMore={more()}
      navigate={router.push}
    />
  );
}
