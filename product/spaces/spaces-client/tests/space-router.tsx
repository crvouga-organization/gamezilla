import { GamesMainMenu } from '@product/spaces-client/games-main-menu';
import {
  type StoredBrowse,
  useStoredBrowse,
} from '@product/spaces-client/use-offline-game-browse';
import { createRouter, memoryHistory } from '@solidjs/router';
import type { JSX } from '@solidjs/web';

function StoredGamesMainMenu(): JSX.Element {
  return <GamesMainMenu browse={useStoredBrowse()} />;
}

export function createSpaceRouter(
  spaceId: string,
  browse: StoredBrowse | null,
  search = ''
) {
  const history = memoryHistory();
  history.set({ value: `/space/${spaceId}${search}` });
  return createRouter({
    routes: [
      {
        path: '/space/:id',
        component: () =>
          browse === null ? (
            <StoredGamesMainMenu />
          ) : (
            <GamesMainMenu browse={browse} />
          ),
      },
    ],
    history: {
      get: history.get,
      set: history.set,
      init: history.listen,
      utils: { go: history.go },
    },
  });
}
