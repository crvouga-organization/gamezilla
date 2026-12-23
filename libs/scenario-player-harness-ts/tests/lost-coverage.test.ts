import { expect, test } from 'bun:test';
import { readEarlierCatalog } from '@libs/scenario-catalog-harness-ts/catalog-format';
import { scenarioCatalog } from '@pkgs/regression-testing-harness-ts/scenario-catalog';
import {
  catalogsBefore,
  committedCoverage,
  lostCoverage,
  lostCoverageReport,
} from '../src/lost-coverage';
import { LOADED_DICE } from './dice-target';

test('a package whose catalog was deleted has lost everything it covered', () => {
  const before = [readEarlierCatalog(scenarioCatalog([LOADED_DICE], []))];
  const lost = lostCoverage(before, { catalogs: [], retirements: [] });
  expect(lost).toContain('target test/dice');
  expect(lostCoverageReport(lost)).toContain('retired.json');
});

test('what the last commit covered is still covered', () => {
  expect(lostCoverage(catalogsBefore('HEAD'), committedCoverage())).toEqual([]);
  expect(lostCoverageReport([])).toBe('nothing that was covered is lost');
});
