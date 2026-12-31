import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { recordedCatalog } from '@platform/regression-testing-harness/catalog-file';
import { REPOSITORY } from '../src/catalog-files';
import { readCatalog } from '../src/catalog-format';
import { SCENARIO_GROUPS } from '../src/scenario-groups';

// regression: kept-case-reorders-the-catalog
test.each(SCENARIO_GROUPS.map(({ home }) => home))(
  'reading %s/catalog.json keeps its order, so keeping one case touches no other line',
  (home) => {
    const recorded = recordedCatalog(join(REPOSITORY, home));
    expect(JSON.stringify(readCatalog(recorded))).toBe(
      JSON.stringify(recorded)
    );
  }
);
