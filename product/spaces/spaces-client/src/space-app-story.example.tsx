import {
  createInMemoryNetworkStatePort,
  networkStateNone,
} from '@platform/device-shared/network-state';
import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import { composeSubs } from '@product/app-module-shared/compose';
import {
  AppStory,
  type AppStoryProps,
} from '@product/app-root-client/app-story.example';
import { AUTH_SUB } from '@product/auth-shared/sub';
import { BILLING_SUB } from '@product/billing-shared/sub';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { PROFILE_CLIENT } from '@product/profile-client/sub-client';
import { PROFILE_SUB } from '@product/profile-shared/sub';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import { SPACES_SUB } from '@product/spaces-shared/sub';
import type { JSX } from '@solidjs/web';
import { createDeferredSpacesClient } from './deferred-sub-client';
import { seedPeople } from './example-people.example';
import { exampleRoomTransport } from './example-room.example';
import type { ExampleSpace } from './example-spaces.example';
import { createDeferredGameRegistry } from './game-registry-source';
import { createSpacesClient } from './sub-client';

const SPACES_APP = composeSubs([
  AUTH_SUB,
  BILLING_SUB,
  PROFILE_SUB,
  CLIENT_CONFIG_SUB,
  SPACES_SUB,
  FRIENDS_SUB,
  PERMISSIONS_SUB,
]);

const SPACES_AND_PROFILE = [
  PROFILE_CLIENT,
  createSpacesClient({ registry: { games: [], clients: [] } }),
];

function withGames(clients: readonly GameClientDefinition[]) {
  return [
    PROFILE_CLIENT,
    createDeferredSpacesClient({
      registry: createDeferredGameRegistry(() =>
        Promise.resolve({ games: [], clients })
      ),
    }),
  ];
}

export function spacesApp(
  shown: Partial<
    Pick<AppStoryProps, 'path' | 'visitor' | 'synced' | 'answers'>
  > & {
    readonly running?: readonly ExampleSpace[];
    readonly games?: readonly GameClientDefinition[];
    readonly offline?: boolean;
  } = {}
): () => JSX.Element {
  const subs =
    shown.games === undefined ? SPACES_AND_PROFILE : withGames(shown.games);
  return () => (
    <AppStory
      path={shown.path ?? '/'}
      app={SPACES_APP}
      subs={subs}
      visitor={shown.visitor}
      synced={shown.synced ?? [seedPeople]}
      answers={shown.answers}
      env={(env) => ({
        room: exampleRoomTransport(shown.running ?? [], env),
        ...(shown.offline === true
          ? { network: createInMemoryNetworkStatePort(networkStateNone()) }
          : {}),
      })}
    />
  );
}
