import { bindDecisions } from '@platform/dmn-shared/registry';
import { useGameSessionCan } from '@product/game-session-client/use-game-session-can';
import { resourceRolesApplicationLayer } from '@product/permissions-harness/application';
import { clientGatingLayer } from '@product/permissions-harness/client';
import { grantKeyOf } from '@product/permissions-shared/capabilities';
import type { CaseInput } from '@product/permissions-shared/people';
import {
  capabilityOf,
  identityFor,
  personOf,
  spacePresenceOf,
} from '@product/permissions-shared/people';
import { serverEnforcementLayer } from '@product/permissions-shared/server';
import {
  SPACE_ID,
  SPACE_TABLES,
} from '@product/space-server-harness/space-tables';
import { seedPlaceInSpaceOnDevice } from '@product/spaces-harness/space-decision-world';
import { gamesHeldTo } from '../conformance-world';
import {
  performGameSessionDecision,
  seedGameSessionDecision,
} from './game-session-decision-operations';

const GAMES = gamesHeldTo('product/play/specs/game-session-access.dmn');

function creatorOf(input: CaseInput, actorId: string): string {
  return spacePresenceOf(input) === 'host' ? actorId : 'someone-else';
}

function memberOf(input: CaseInput): string {
  const identity = identityFor(personOf(input));
  return identity.accountId ?? identity.actorId;
}

bindDecisions({
  spec: 'game-session-access',
  layers: {
    'application decision': resourceRolesApplicationLayer((input, actorId) => ({
      spacePresence: spacePresenceOf(input),
      gameSessionCreatorId: creatorOf(input, actorId),
    })),
    'server enforcement': serverEnforcementLayer({
      tables: SPACE_TABLES,
      seed: seedGameSessionDecision,
      operationFor: () => performGameSessionDecision(GAMES),
    }),
    'client gating': clientGatingLayer({
      tables: SPACE_TABLES,
      seed: seedPlaceInSpaceOnDevice,
      probe: (input) => {
        const can = useGameSessionCan(
          () => SPACE_ID,
          () => ({ creator: creatorOf(input, memberOf(input)) }),
          grantKeyOf(capabilityOf(input))
        );
        return () => ({ answer: can() ? 'yes' : 'no' });
      },
    }),
  },
});
