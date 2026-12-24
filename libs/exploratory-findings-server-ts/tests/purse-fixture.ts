import { propertyTarget } from '@pkgs/deterministic-scenario-shared-ts/property-target';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import type { Severity } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { exploreWithinBounds } from '@pkgs/exploratory-testing-shared-ts/bounded-exploration';
import { findingArtifact } from '@pkgs/exploratory-testing-shared-ts/finding-artifact';
import fc from 'fast-check';
import type { PublishedFinding } from '../src/published-finding';
import { parsePublishedFinding } from '../src/published-finding';

export const SHA = 'a'.repeat(40);
export const FIXED_SHA = 'b'.repeat(40);
export const DISCOVERED_AT = '2026-12-01T10:00:00.000Z';

type PurseOptions = {
  readonly id?: string;
  readonly message?: string;
  readonly severity?: Severity;
  readonly limit?: number;
};

export function purseTarget(options: PurseOptions = {}): ScenarioTarget {
  const limit = options.limit ?? 100;
  return propertyTarget<number>({
    id: options.id ?? 'services/room',
    title: 'A purse holds what was put in it',
    domain: 'persistence',
    sources: ['platform/db/purse-shared'],
    mechanisms: ['property-based', 'differential'],
    input: fc.nat({ max: 10_000 }),
    isInput: (value): value is number => typeof value === 'number',
    invariants: [
      {
        id: 'purse.keeps-coins',
        contract: 'A purse never loses a coin.',
        domain: 'persistence',
        guarantee: 'safety',
        scope: 'one purse',
        timing: 'closed',
        severity: options.severity ?? 'high',
        evidence: 'the number of coins put in and taken out',
        basis: 'specs/purse/purse.feature',
        needs: [],
        trust: 'provisional',
        check: (coins) => {
          if (coins >= limit)
            throw new Error(options.message ?? 'the purse lost a coin');
        },
      },
    ],
  });
}

export type FindingOptions = PurseOptions & {
  readonly sha?: string;
  readonly at?: string;
  readonly synthetic?: boolean;
};

export async function findingArtifactOf(
  options: FindingOptions = {}
): Promise<unknown> {
  const { findings } = await exploreWithinBounds(purseTarget(options), {
    seed: 'purse',
    batches: 2,
    scenariosPerBatch: 40,
  });
  const [finding] = findings;
  if (finding === undefined) throw new Error('the purse defect was not found');
  const artifact = findingArtifact(finding, {
    sha: options.sha ?? SHA,
    at: options.at ?? DISCOVERED_AT,
    campaign: 'run-1',
    runtime: 'bun-test',
    synthetic: options.synthetic ?? false,
  });
  return JSON.parse(JSON.stringify(artifact));
}

export async function purseFinding(
  options: FindingOptions = {}
): Promise<PublishedFinding> {
  return parsePublishedFinding(await findingArtifactOf(options));
}
