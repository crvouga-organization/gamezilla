import { type Accessor, createMemo } from 'solid-js';
import { GameScreenHistory } from './game-screen-history';
import { type Launch, launchPlay, type PlayState } from './play-navigation';
import { useOptionalSpaceOpenRooms } from './space-open-rooms-store';
import { useSpaceRoomSessionId } from './space-room-context';

export type ModeVisit = {
  readonly launch: (
    game: string,
    screen: string,
    event: Launch
  ) => { startImmediately: boolean };
  readonly configuring: Accessor<boolean>;
  readonly entry: Accessor<PlayState>;
  readonly showSetup: () => void;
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
  return {
    launch: (game, screen, event) => {
      const entry = launchPlay(event);
      history.launch(key(), game, screen, event);
      return { startImmediately: entry.matches('launching') };
    },
    configuring: () => history.configuring(key()),
    entry: () => launchPlay(history.launchEvent(key())),
    showSetup: () => history.showSetup(key()),
    openLinked: (game, screen) => history.openLinked(key(), game, screen),
    shows: (id, over) => history.shows(key(), id, over),
    showsPuzzle: (id, over) => history.showsPuzzle(key(), id, over),
    dismiss: (id) => history.dismiss(key(), id),
    review: (id) => history.review(key(), id),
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
