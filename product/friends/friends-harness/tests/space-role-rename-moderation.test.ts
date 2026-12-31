import { expect, test } from 'bun:test';
import { DMN_INPUT } from '@product/permissions-shared/people';
import {
  replayOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import {
  SPACE_ID,
  SPACE_TABLES,
} from '@product/space-server-harness/space-tables';
import { seedPlaceInSpace } from '@product/spaces-harness/space-decision-world';
import { renameSpaceMutation } from '@product/spaces-shared/space-settings-mutations';

test.each(['guest', 'account without a subscription', 'subscriber'])(
  '%s host renames a space through the permission replay host',
  async (person) => {
    // regression: space-role-rename-missing-content-rules
    const layer = serverEnforcementLayer({
      tables: SPACE_TABLES,
      seed: seedPlaceInSpace,
      operationFor: () =>
        replayOperation(renameSpaceMutation, () => ({
          spaceId: SPACE_ID,
          title: 'Renamed',
        })),
    });
    expect(
      await layer.decide(
        {
          [DMN_INPUT.who]: person,
          [DMN_INPUT.place]: 'host',
          [DMN_INPUT.capability]: 'rename a space',
        },
        { decisionId: 'space-roles', caseId: person, world: undefined }
      )
    ).toEqual({ answer: 'yes' });
  }
);
