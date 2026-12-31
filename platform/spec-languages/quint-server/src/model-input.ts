import { join, resolve } from 'node:path';
import { newIdGenerator, parsePhase1fromText } from '@informalsystems/quint';
import type { ModelParameters } from '@platform/quint-shared/registry';
import { cacheValueParameters } from './cache-value-parameters';
import { copyModelInput } from './copy-model-input';
import { instantiateModel } from './model-parameters';
import { quintModuleName } from './model-source';

export function instantiatedModelInput(
  specPath: string,
  outDir: string,
  parameters: ModelParameters
): string {
  const main = resolve(specPath);
  return copyModelInput(
    main,
    join(outDir, 'instantiated-source'),
    (source, path) =>
      path === main
        ? instantiateModel(source, quintModuleName(main), parameters)
        : source
  );
}

export function cachedVerifyInput(specPath: string, outDir: string): string {
  return copyModelInput(
    specPath,
    join(outDir, 'cached-source'),
    (source, path) => {
      const parsed = parsePhase1fromText(newIdGenerator(), source, path);
      return parsed.errors.length === 0 ? cacheValueParameters(source) : source;
    }
  );
}
