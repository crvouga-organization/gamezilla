import {
  committedRetirements,
  RETIREMENTS_FILE,
} from '@product/scenario-catalog-harness/catalog-decisions';
import { committedCatalogs } from '@product/scenario-catalog-harness/catalog-files';
import type { EarlierCatalog } from '@product/scenario-catalog-harness/catalog-format';
import { readEarlierCatalog } from '@product/scenario-catalog-harness/catalog-format';
import type { Retirement } from '@product/scenario-catalog-harness/coverage-ratchet';
import { coverageLosses } from '@product/scenario-catalog-harness/coverage-ratchet';
import { filesBefore } from './checkout';

const CATALOG = /^(?:product|platform)\/[^/]+-harness\/catalog\.json$/;

export type CoverageNow = {
  readonly catalogs: readonly EarlierCatalog[];
  readonly retirements: readonly Retirement[];
};

export function catalogsBefore(revision: string): readonly EarlierCatalog[] {
  return Object.values(filesBefore(revision, CATALOG)).map((text) =>
    readEarlierCatalog(JSON.parse(text))
  );
}

export function committedCoverage(): CoverageNow {
  return {
    catalogs: committedCatalogs().map(readEarlierCatalog),
    retirements: committedRetirements(),
  };
}

export function lostCoverage(
  before: readonly EarlierCatalog[],
  { catalogs, retirements }: CoverageNow
): readonly string[] {
  return coverageLosses(before, catalogs, retirements);
}

export function lostCoverageReport(lost: readonly string[]): string {
  return lost.length === 0
    ? 'nothing that was covered is lost'
    : [
        ...lost.map((claim) => `lost: ${claim}`),
        `Restore it, or say in ${RETIREMENTS_FILE} what retires it, why, and what evidence shows that.`,
      ].join('\n');
}
