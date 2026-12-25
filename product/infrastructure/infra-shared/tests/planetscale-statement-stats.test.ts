import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { evaluate } from '@product/infra-shared/hcl-eval';
import { parseConfig } from '@product/infra-shared/hcl-parse';
import { sourceFiles } from '@product/infra-shared/infra-source';

test('the production PlanetScale branch preloads pg_stat_statements', async () => {
  const source = await Bun.file(
    new URL('../tofu/modules/database/main.tf', import.meta.url)
  ).text();
  const branch = parseConfig(source).blocks.find(
    (block) =>
      block.type === 'resource' &&
      block.labels[0] === 'planetscale_postgres_branch' &&
      block.labels[1] === 'production'
  );
  const parameters = present(
    branch?.body.attributes.get('parameters'),
    'production PlanetScale parameters'
  );
  expect(
    evaluate(parameters, { names: {}, files: sourceFiles(new Map()) })
  ).toEqual({ pgconf: { shared_preload_libraries: 'pg_stat_statements' } });
});
