import { expect, test } from 'bun:test';
import { addSpaceUserMutation } from '../src/add-space-user-mutation';
import { leaveSpaceMutation } from '../src/leave-space-mutation';
import { removeSpaceUserMutation } from '../src/remove-space-user-mutation';
import { SPACE_MUTATION_NAMES } from '../src/space-mutation-names';
import {
  renameSpaceMutation,
  setSpaceDiscoverableMutation,
} from '../src/space-settings-mutations';
import { startSpaceMutation } from '../src/start-space-mutation';
import { stopSpaceMutation } from '../src/stop-space-mutation';

test('SPACE_MUTATION_NAMES matches every space mutation definition', () => {
  expect<Record<keyof typeof SPACE_MUTATION_NAMES, string>>(
    SPACE_MUTATION_NAMES
  ).toEqual({
    addSpaceUser: addSpaceUserMutation.name,
    leaveSpace: leaveSpaceMutation.name,
    removeSpaceUser: removeSpaceUserMutation.name,
    renameSpace: renameSpaceMutation.name,
    setSpaceDiscoverable: setSpaceDiscoverableMutation.name,
    startSpace: startSpaceMutation.name,
    stopSpace: stopSpaceMutation.name,
  });
});
