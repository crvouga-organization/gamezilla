import { bindDecisions } from '@platform/dmn-shared/registry';
import { requireSearchRole } from '@product/game-matchmaking-shared/opponent-search';
import { StartPuzzlePlay } from '@product/game-puzzle-shared/play-messages';
import { PUZZLE_SESSIONS } from '@product/game-puzzle-shared/puzzle-sessions';
import { spaceRolesApplicationLayer } from '@product/permissions-harness/application';
import { clientGatingLayer } from '@product/permissions-harness/client';
import { grantKeyOf } from '@product/permissions-shared/capabilities';
import { readMutationPermissionSnapshot } from '@product/permissions-shared/mutation-permission-snapshot';
import { capabilityOf } from '@product/permissions-shared/people';
import type { ServerOperation } from '@product/permissions-shared/server';
import {
  allOperations,
  checkMutationScope,
  replayOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import {
  SPACE_ID,
  SPACE_TABLES,
} from '@product/space-server-harness/space-tables';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import {
  seedPlaceInSpace,
  seedPlaceInSpaceOnDevice,
} from '@product/spaces-harness/space-decision-world';
import {
  chooseGame,
  leadSpaceClassroom,
  roomCommandOperation,
  runRoom,
  showSpaceScreen,
  takePartInSpace,
} from '@product/spaces-harness/space-room-operations';
import { addSpaceUserMutation } from '@product/spaces-shared/add-space-user-mutation';
import type { GameDefinition } from '@product/spaces-shared/game';
import { leaveSpaceMutation } from '@product/spaces-shared/leave-space-mutation';
import { removeSpaceUserMutation } from '@product/spaces-shared/remove-space-user-mutation';
import {
  renameSpaceMutation,
  setSpaceDiscoverableMutation,
} from '@product/spaces-shared/space-settings-mutations';
import { stopSpaceMutation } from '@product/spaces-shared/stop-space-mutation';

import { controlMatchedGame } from './matched-space-control';

const PUZZLE_ROOM: GameDefinition = {
  id: 'puzzle-room',
  commandRouters: [],
  eventRouters: [],
  recoverEffects: () => [],
  sharedModules: [PUZZLE_SESSIONS],
};

const OPERATIONS: Readonly<Record<string, ServerOperation>> = {
  'run the space from their device': runRoom,
  'find an opponent for the space': checkMutationScope(
    'findChessOpponent',
    async (ctx) => {
      await requireSearchRole(
        ctx,
        SPACE_ID,
        await readMutationPermissionSnapshot(ctx)
      );
    }
  ),
  'control a matched game for the space': controlMatchedGame,
  'take part in the space': takePartInSpace,
  'leave the space': replayOperation(leaveSpaceMutation, () => ({
    spaceId: SPACE_ID,
  })),
  'rename a space': replayOperation(renameSpaceMutation, () => ({
    spaceId: SPACE_ID,
    title: 'Renamed',
  })),
  'stop a space': replayOperation(stopSpaceMutation, () => ({
    spaceId: SPACE_ID,
  })),
  'manage who is in the space': allOperations([
    replayOperation(addSpaceUserMutation, () => ({
      spaceId: SPACE_ID,
      userId: 'newcomer',
    })),
    replayOperation(removeSpaceUserMutation, () => ({
      spaceId: SPACE_ID,
      userId: 'newcomer',
    })),
    replayOperation(setSpaceDiscoverableMutation, () => ({
      spaceId: SPACE_ID,
      discoverable: true,
    })),
  ]),
  'make the game choice': chooseGame,
  'change what the space shows': showSpaceScreen,
  'lead the space puzzle': roomCommandOperation(
    StartPuzzlePlay({
      puzzleId: 'decision-puzzle',
      fen: 'decision-position',
      moves: 'a b',
    }),
    { games: [PUZZLE_ROOM] }
  ),
  'lead the space classroom': leadSpaceClassroom,
};

bindDecisions({
  spec: 'space-roles',
  layers: {
    'application decision': spaceRolesApplicationLayer(),
    'server enforcement': serverEnforcementLayer({
      tables: SPACE_TABLES,
      seed: seedPlaceInSpace,
      operationFor: (input) => OPERATIONS[capabilityOf(input)] ?? null,
    }),
    'client gating': clientGatingLayer({
      tables: SPACE_TABLES,
      seed: seedPlaceInSpaceOnDevice,
      probe: (input) => {
        const can = useSpaceCan(SPACE_ID, grantKeyOf(capabilityOf(input)));
        return () => ({ answer: can() ? 'yes' : 'no' });
      },
    }),
  },
});
