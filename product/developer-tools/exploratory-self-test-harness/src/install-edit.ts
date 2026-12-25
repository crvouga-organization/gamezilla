// @io-wall-ok filesystem

import { installSourceEdit } from '@platform/property-shared/mutation-runner';
import { requestedPath } from '@product/scenario-player-harness/plain-environment';
import { readDetectionRequest } from './detection-request';
import { LOADED_EDIT } from './loaded-edit';

const { edit } = readDetectionRequest(await Bun.file(requestedPath()).json());
installSourceEdit(edit, () => {
  LOADED_EDIT.times += 1;
});
