import {
  CATALOG_HOME,
  committedCatalog,
  committedRetirements,
  PARTICIPATION_FILE,
  RETIREMENTS_FILE,
} from '@libs/scenario-catalog-harness-ts/catalog-files';
import type { Retirement } from '@libs/scenario-catalog-harness-ts/coverage-ratchet';
import { coverageLosses } from '@libs/scenario-catalog-harness-ts/coverage-ratchet';
import type { GroupCatalog } from '@libs/scenario-catalog-harness-ts/group-catalog';
import { readGroupCatalog } from '@libs/scenario-catalog-harness-ts/group-catalog';
import { SCENARIO_GROUPS } from '@libs/scenario-catalog-harness-ts/scenario-groups';

export type CoverageNow = {
  readonly catalogs: readonly GroupCatalog[];
  readonly retirements: readonly Retirement[];
};

const NO_CATALOGS: ReadonlySet<string> = new Set([
  `${CATALOG_HOME}/${PARTICIPATION_FILE}`,
  `${CATALOG_HOME}/${RETIREMENTS_FILE}`,
]);

export function committedCoverage(): CoverageNow {
  return {
    catalogs: SCENARIO_GROUPS.flatMap((group) => committedCatalog(group) ?? []),
    retirements: committedRetirements(),
  };
}

export function lostCoverage(
  before: Readonly<Record<string, string>>,
  { catalogs, retirements }: CoverageNow
): readonly string[] {
  return coverageLosses(
    Object.entries(before)
      .filter(([path]) => !NO_CATALOGS.has(path))
      .map(([, text]) => readGroupCatalog(JSON.parse(text))),
    catalogs,
    retirements
  );
}

export function lostCoverageReport(lost: readonly string[]): string {
  return lost.length === 0
    ? 'nothing that was covered is lost'
    : [
        ...lost.map((claim) => `lost: ${claim}`),
        `Restore it, or say in ${CATALOG_HOME}/${RETIREMENTS_FILE} what retires it, why, and what evidence shows that.`,
      ].join('\n');
}
