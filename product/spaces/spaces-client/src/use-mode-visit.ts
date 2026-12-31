import { type Accessor, createMemo, untrack } from 'solid-js';
import { GameScreenHistory } from './game-screen-history';
import { useOptionalSpaceOpenRooms } from './space-open-rooms-store';
import { useSpaceRoomSessionId } from './space-room-context';

export type ModeVisit = {
  readonly openLinked: (game: string, screen: string) => void;
  readonly shows: (id: string, over: boolean) => boolean;
  readonly showsPuzzle: (id: string, over: boolean) => boolean;
  readonly dismiss: (id: string) => void;
  readonly review: (id: string) => void;
  readonly spent: () => Map<string, number>;
};

export function useModeVisit(): ModeVisit {
  const rooms = useOptionalSpaceOpenRooms();
  const history = rooms?.history ?? new GameScreenHistory();
  const space = useSpaceRoomSessionId();
  const key = (): string => space() ?? '';
  const keyNow = (): string => untrack(key);
  return {
    openLinked: (game, screen) => history.openLinked(keyNow(), game, screen),
    shows: (id, over) => history.shows(key(), id, over),
    showsPuzzle: (id, over) => history.showsPuzzle(key(), id, over),
    dismiss: (id) => history.dismiss(keyNow(), id),
    review: (id) => history.review(keyNow(), id),
    spent: () => history.spent(key()),
  };
}

export function useShownInMode<T>(
  item: Accessor<T | null>,
  id: (value: T) => string,
  over: (value: T) => boolean,
  followingResult: (value: T) => boolean
): Accessor<T | null> {
  const visit = useModeVisit();
  return createMemo(() => {
    const value = item();
    if (value === null) return null;
    const finished = over(value);
    if (finished && followingResult(value)) return value;
    return visit.shows(id(value), finished) ? value : null;
  });
}
