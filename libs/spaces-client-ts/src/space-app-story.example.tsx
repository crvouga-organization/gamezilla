import { CLIENT_CONFIG_SUB } from '@libs/app-config-shared-ts/sub';
import {
  AppStory,
  type AppStoryProps,
} from '@libs/app-root-client-ts/app-story.example';
import { AUTH_SUB } from '@libs/auth-shared-ts/sub';
import { BILLING_SUB } from '@libs/billing-shared-ts/sub';
import { FRIENDS_SUB } from '@libs/friends-shared-ts/sub';
import { PERMISSIONS_SUB } from '@libs/permissions-shared-ts/sub';
import { PROFILE_CLIENT } from '@libs/profile-client-ts/sub-client';
import { PROFILE_SUB } from '@libs/profile-shared-ts/sub';
import type { GameClientDefinition } from '@libs/spaces-shared-ts/game';
import { SPACES_SUB } from '@libs/spaces-shared-ts/sub';
import { composeSubs } from '@libs/sub-shared-ts/compose';
import {
  createInMemoryNetworkStatePort,
  networkStateNone,
} from '@pkgs/device-shared-ts/network-state';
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
