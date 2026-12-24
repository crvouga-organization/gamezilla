import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXPLORATORY_LABELS } from '@platform/exploratory-findings-server/finding-labels';

const DECLARED = join(
  import.meta.dirname,
  '../../../../product/infrastructure/infra-shared/tofu/modules/repository/label-taxonomies/exploratory-testing.json'
);

test('the repository declares exactly the labels that findings are filed with', () => {
  const declared: unknown = JSON.parse(readFileSync(DECLARED, 'utf8'));
  expect(declared).toEqual(
    EXPLORATORY_LABELS.map(({ name, color, description }) => ({
      name,
      color,
      description,
    }))
  );
});
