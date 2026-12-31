// @io-wall-ok filesystem process

import { installSourceEdit } from '@platform/property-shared/mutation-runner';
import { requestedPath } from '@product/scenario-player-harness/plain-environment';
import { readDetectionRequest } from './detection-request';
import { LOADED_EDIT } from './loaded-edit';

const { edit } = readDetectionRequest(await Bun.file(requestedPath()).json());
const loaded = (): void => {
  LOADED_EDIT.times += 1;
};

if (edit.file.endsWith('.tsx')) {
  const { tsxCompiler } = await import(
    '@platform/bun-test-solid-client/compile-tsx'
  );
  installSourceEdit(edit, loaded, (source, path) => ({
    loader: 'js',
    contents: tsxCompiler({
      settings: ['edited'],
      writer: `edit.${process.pid}`,
    })(path, source),
  }));
} else installSourceEdit(edit, loaded);
