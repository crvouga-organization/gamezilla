import { createSteadyEffect } from '@platform/clock-client/steady';
import { changeDestination } from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import {
  DAILY_PUZZLES_PATH,
  dailyPuzzleArchivePath,
  dailyPuzzlePath,
  LINKED_DAILY_PARAM,
} from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { SPACE_GAME_PARAM } from '@product/spaces-client/space-routes';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, untrack, useContext } from 'solid-js';

type Selection = {
  readonly gameId: string;
  readonly number: number;
  /** Keep the oldest visible day in the list even if midnight passes. */
  readonly oldest: number;
};

function createPeriod() {
  return createSignal<'today' | 'archive'>('today');
}

function isArchiveRoom(
  path: string,
  query: string | undefined,
  day: Selection,
  room: string | undefined
) {
  if (!path.startsWith('/space/')) return false;
  const params = new URLSearchParams(query);
  if (!params.has(SPACE_GAME_PARAM) && !params.has(LINKED_DAILY_PARAM))
    return path === room;
  return (
    params.get(SPACE_GAME_PARAM) === day.gameId &&
    params.get(LINKED_DAILY_PARAM) === String(day.number)
  );
}

function createVisit() {
  const router = useRouter();
  const period = createPeriod();
  const [currentPeriod, setPeriod] = period;
  const [selected, select] = createSignal<Selection>();
  let room: string | undefined;
  // Opening a day replaces its public link with the room, then removes the
  // launch parameters. Only that visit has a shortcut back to the archive.
  createSteadyEffect(
    () =>
      selected() || currentPeriod() === 'archive'
        ? router.currentHref?.()
        : undefined,
    (href) => {
      if (!href) return;
      const [path = '', query] = href.split(/[?#]/);
      const day = untrack(selected);
      if (day) {
        if (isArchiveRoom(path, query, day, room)) {
          room = path;
          return;
        }
        room = undefined;
        if (
          path === dailyPuzzleArchivePath(day.gameId) ||
          path === dailyPuzzlePath(day.gameId, day.number)
        )
          return;
        select(undefined);
      }
      if (
        path !== DAILY_PUZZLES_PATH &&
        !path.startsWith(`${DAILY_PUZZLES_PATH}/`)
      )
        setPeriod('today');
    }
  );
  const back = (gameId: string) => {
    if (room === undefined || selected()?.gameId !== gameId) return false;
    changeDestination(router, { returnTo: dailyPuzzleArchivePath(gameId) });
    return true;
  };
  return { period, selected, select, back };
}

const Archive = createContext<ReturnType<typeof createVisit> | null>(null);

/** Kept by the current app session, never included in a shared puzzle link. */
export function DailyArchiveProvider(props: {
  readonly children: JSX.Element;
}) {
  const visit = createVisit();
  return <Archive value={visit}>{props.children}</Archive>;
}

export function useDailyArchive() {
  return useContext(Archive);
}

export function useDailyPeriod() {
  return useDailyArchive()?.period ?? createPeriod();
}
