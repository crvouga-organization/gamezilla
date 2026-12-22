// @io-wall-ok filesystem
import { requestedPath } from '@libs/scenario-player-harness-ts/plain-environment';
import { installSourceEdit } from '@pkgs/property-shared-ts/mutation-runner';
import { readDetectionRequest } from './detection-request';
import { LOADED_EDIT } from './loaded-edit';

const { edit } = readDetectionRequest(await Bun.file(requestedPath()).json());
installSourceEdit(edit, () => {
  LOADED_EDIT.times += 1;
});
