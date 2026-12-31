import {
  useOptionalVisibilityPort,
  useTimers,
} from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyMemo,
} from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import { useHttpClient } from '@platform/http-context-client/solid';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useConfigService } from '@product/auth-client/config-service-context';
import { useClientRequestAuth } from '@product/auth-client/use-client-request-auth';
import { useMyId } from '@product/auth-client/use-current-user';
import { clientAuthHeaders } from '@product/auth-shared/client-request-auth';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { multiplayerGameFromRoom } from '@product/game-matchmaking-shared/match-intent';
import { matchRoomGameSchema } from '@product/game-matchmaking-shared/match-room';
import {
  type Accessor,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';

const REFRESH_MS = 3000;

export function followMatch(
  timers: Timers,
  read: (signal: AbortSignal) => Promise<MultiplayerGame | null>,
  show: (game: MultiplayerGame | null) => void
) {
  const controller = new AbortController();
  let pending = false;
  const refresh = async () => {
    if (pending || controller.signal.aborted) return;
    pending = true;
    try {
      const game = await read(controller.signal);
      if (controller.signal.aborted) return;
      show(game);
      if (game?.outcome !== 'ongoing') timers.clearInterval(timer);
    } catch {
      return;
    } finally {
      pending = false;
    }
  };
  const timer = timers.setInterval(() => void refresh(), REFRESH_MS);
  void refresh();
  return () => {
    controller.abort();
    timers.clearInterval(timer);
  };
}

export function useWatchedMatch(
  target: Accessor<string | undefined>,
  spaceId: Accessor<string | null | undefined>
) {
  const http = useHttpClient();
  const config = useConfigService();
  const auth = useClientRequestAuth();
  const timers = useTimers();
  const sync = useSyncEngine();
  const visibility = useOptionalVisibilityPort();
  const [visible, setVisible] = createSignal(visibility?.isVisible() ?? true);
  if (visibility)
    onCleanup(visibility.subscribe(() => setVisible(visibility.isVisible())));
  const myId = useMyId();
  const gameId = createMemo(target);
  const key = createSteadyMemo(() => {
    const game = gameId();
    const space = spaceId();
    return game && space
      ? {
          viewer: myId(),
          query: new URLSearchParams({ game, space }).toString(),
        }
      : null;
  });
  const [snapshot, setSnapshot] = createSignal<{
    key: ReturnType<typeof key>;
    game: MultiplayerGame | null;
  }>();
  const current = () =>
    snapshot()?.key === key() ? snapshot()?.game : undefined;
  createSteadyEffect(
    () => (visible() && sync.status().online ? key() : null),
    (session) => {
      const previous = untrack(current);
      if (!session || (previous && previous.outcome !== 'ongoing')) return;
      const path = `${config.getApiUrl().replace(/\/$/, '')}/api/watch-match?${session.query}`;
      return followMatch(
        timers,
        async (signal) => {
          const response = await http.fetch(path, {
            signal,
            headers: untrack(() => clientAuthHeaders(auth)),
          });
          if (response.status === 403 || response.status === 401) return null;
          if (!response.ok) throw new Error('Match temporarily unavailable');
          const board = matchRoomGameSchema.parse(await response.json());
          return multiplayerGameFromRoom(board);
        },
        (game) => setSnapshot({ key: session, game })
      );
    }
  );
  return current;
}
