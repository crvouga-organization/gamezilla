import { requireSearchRole } from '@libs/game-matchmaking-shared-ts/opponent-search';
import { StartPuzzlePlay } from '@libs/game-puzzle-shared-ts/play-messages';
import { PUZZLE_SESSIONS } from '@libs/game-puzzle-shared-ts/puzzle-sessions';
import { spaceRolesApplicationLayer } from '@libs/permissions-harness-ts/application';
import { clientGatingLayer } from '@libs/permissions-harness-ts/client';
import { grantKeyOf } from '@libs/permissions-shared-ts/capabilities';
import { readMutationPermissionSnapshot } from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import { capabilityOf } from '@libs/permissions-shared-ts/people';
import type { ServerOperation } from '@libs/permissions-shared-ts/server';
import {
  allOperations,
  checkMutationScope,
  replayOperation,
  serverEnforcementLayer,
} from '@libs/permissions-shared-ts/server';
import { useSpaceCan } from '@libs/spaces-client-ts/use-space-can';
import {
  SPACE_ID,
  SPACE_TABLES,
  seedPlaceInSpace,
  seedPlaceInSpaceOnDevice,
} from '@libs/spaces-harness-ts/space-decision-world';
import {
  chooseGame,
  leadSpaceClassroom,
  roomCommandOperation,
  runRoom,
  showSpaceScreen,
  takePartInSpace,
} from '@libs/spaces-harness-ts/space-room-operations';
import { addSpaceUserMutation } from '@libs/spaces-shared-ts/add-space-user-mutation';
import type { GameDefinition } from '@libs/spaces-shared-ts/game';
import { leaveSpaceMutation } from '@libs/spaces-shared-ts/leave-space-mutation';
import { removeSpaceUserMutation } from '@libs/spaces-shared-ts/remove-space-user-mutation';
import { renameSpaceMutation } from '@libs/spaces-shared-ts/rename-space-mutation';
import { setSpaceDiscoverableMutation } from '@libs/spaces-shared-ts/set-space-discoverable-mutation';
import { stopSpaceMutation } from '@libs/spaces-shared-ts/stop-space-mutation';
import { bindDecisions } from '@pkgs/dmn-shared-ts/registry';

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
