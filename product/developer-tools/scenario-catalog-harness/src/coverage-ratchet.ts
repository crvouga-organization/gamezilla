import { faultsFor } from '@platform/regression-testing-harness/scenario-catalog';
import * as z from 'zod';
import type { EarlierCatalog } from './catalog-format';

const RETIREMENTS = z.array(
  z.object({
    retired: z.string().min(1),
    reason: z.string().min(40),
    evidence: z.string().min(1),
  })
);

export type Retirement = z.infer<typeof RETIREMENTS>[number];

export function readRetirements(value: unknown): readonly Retirement[] {
  return RETIREMENTS.parse(value);
}

type CoveredTarget = EarlierCatalog['targets'][string];

function claimsAt(
  id: string,
  { actions, invariants, faults, networks, gaps }: CoveredTarget,
  fidelity: string
): readonly string[] {
  const missing = gaps[fidelity];
  const performed = actions.filter(
    (action) => missing?.actions[action] === undefined
  );
  const checked = invariants.filter(
    (name) => missing?.observations[name] === undefined
  );
  return [
    `target ${id} runs ${fidelity}`,
    ...performed.flatMap((action) => [
      `target ${id} performs ${action} ${fidelity}`,
      ...(faults.includes(action)
        ? [`target ${id} injects ${action} ${fidelity}`]
        : []),
    ]),
    ...checked.map((name) => `target ${id} checks ${name} ${fidelity}`),
    ...(missing?.network === undefined || missing.network === null
      ? networks.map(
          (level) => `target ${id} runs on ${level} links ${fidelity}`
        )
      : []),
  ];
}

function coverageClaims({
  targets,
  invariants,
  faults,
  regressions,
}: EarlierCatalog): readonly string[] {
  return [
    ...Object.entries(targets).flatMap(([id, target]) => [
      `target ${id}`,
      ...target.actions.map((action) => `target ${id} performs ${action}`),
      ...target.faults.map((action) => `target ${id} injects ${action}`),
      ...faultsFor(id, target.faults, faults).map(
        ({ action, fault, boundary, level }) =>
          `target ${id} injects ${action} as ${fault} at ${boundary} (${level})`
      ),
      ...target.networks.map((level) => `target ${id} runs on ${level} links`),
      ...target.fidelities.flatMap((name) => claimsAt(id, target, name)),
      ...target.invariants.map((name) => `target ${id} checks ${name}`),
    ]),
    ...Object.entries(invariants).flatMap(
      ([id, { timing, severity, trust }]) => [
        `invariant ${id}`,
        `invariant ${id} is judged at every ${timing}`,
        `invariant ${id} is ${severity}`,
        ...(trust === 'proven' ? [`invariant ${id} is proven`] : []),
      ]
    ),
    ...Object.entries(regressions).flatMap(
      ([id, { replays, minimumSteps }]) => [
        `regression ${id}`,
        `regression ${id} replays ${replays} for at least ${String(minimumSteps)} steps`,
      ]
    ),
  ];
}

function covers({ retired }: Retirement, claim: string): boolean {
  return claim === retired || claim.startsWith(`${retired} `);
}

export function coverageLosses(
  before: readonly EarlierCatalog[],
  after: readonly EarlierCatalog[],
  retirements: readonly Retirement[]
): readonly string[] {
  const kept = new Set(after.flatMap(coverageClaims));
  for (const { invariants } of after)
    for (const [id, { timing }] of Object.entries(invariants))
      if (timing === 'step')
        kept.add(`invariant ${id} is judged at every settled`);
  const lost = before
    .flatMap(coverageClaims)
    .filter(
      (claim) =>
        !kept.has(claim) &&
        !retirements.some((retirement) => covers(retirement, claim))
    );
  return lost.filter(
    (claim) =>
      !lost.some((other) => other !== claim && claim.startsWith(`${other} `))
  );
}
