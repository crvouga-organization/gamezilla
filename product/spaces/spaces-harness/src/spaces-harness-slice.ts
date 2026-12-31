import { createInProcessRoomNode } from '@product/space-server-harness/in-process-room-node';
import { createSpacesClient } from '@product/spaces-client/sub-client';
import type { SpaceBlockRelation } from '@product/spaces-server/space-restrictions';
import { createSpacesServer } from '@product/spaces-server/sub-server';
import type {
  GameClientDefinition,
  GameDefinition,
} from '@product/spaces-shared/game';
import { SPACES_SUB } from '@product/spaces-shared/sub';
import type { HarnessSlice } from '@product/test-world-harness/slices';
import { SPACES_HARNESS_ACTIONS } from './space-actions';
import { askToJoinWithoutAnswer } from './space-join-interruption';

export function spacesHarnessSlice(registry: {
  readonly games: readonly GameDefinition[];
  readonly clients: readonly GameClientDefinition[];
  readonly blocks?: SpaceBlockRelation;
}): HarnessSlice {
  return {
    name: 'spaces',
    sub: SPACES_SUB,
    client: createSpacesClient({
      registry: {
        games: [...registry.games],
        clients: [...registry.clients],
      },
    }),
    server: (deps) => createSpacesServer(deps.rooms, registry.blocks ?? null),
    roomNode: (env, gateway) =>
      createInProcessRoomNode(env, { games: registry.games, gateway }),
    actions: [...SPACES_HARNESS_ACTIONS, askToJoinWithoutAnswer],
  };
}
