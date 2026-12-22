import { expect, test } from 'bun:test';
import { CATALOG_HOME } from '@libs/scenario-catalog-harness-ts/catalog-files';
import { groupCatalog } from '@libs/scenario-catalog-harness-ts/group-catalog';
import { filesBefore } from '../src/checkout';
import {
  committedCoverage,
  lostCoverage,
  lostCoverageReport,
} from '../src/lost-coverage';
import { LOADED_DICE } from './dice-target';

const BEFORE = {
  [`${CATALOG_HOME}/dice.json`]: JSON.stringify(
    groupCatalog('dice', [LOADED_DICE], [])
  ),
  [`${CATALOG_HOME}/participation.json`]: '{}',
  [`${CATALOG_HOME}/retired.json`]: '[]',
};

test('a group whose catalog was deleted has lost everything it covered', () => {
  const lost = lostCoverage(BEFORE, { catalogs: [], retirements: [] });
  expect(lost).toContain('target test/dice');
  expect(lostCoverageReport(lost)).toContain('retired.json');
});

test('what the last commit covered is still covered', () => {
  expect(
    lostCoverage(filesBefore('HEAD', CATALOG_HOME), committedCoverage())
  ).toEqual([]);
  expect(lostCoverageReport([])).toBe('nothing that was covered is lost');
});
