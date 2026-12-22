import * as z from 'zod';
import type { GroupCatalog } from './group-catalog';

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

export function coverageClaims({
  targets,
  invariants,
  regressions,
}: GroupCatalog): readonly string[] {
  return [
    ...Object.entries(targets).flatMap(([id, target]) => [
      `target ${id}`,
      ...target.actions.map((action) => `target ${id} performs ${action}`),
      ...target.faults.map((action) => `target ${id} injects ${action}`),
      ...target.networks.map((level) => `target ${id} runs on ${level} links`),
      ...target.fidelities.map((name) => `target ${id} runs ${name}`),
      ...target.invariants.map((name) => `target ${id} checks ${name}`),
    ]),
    ...Object.entries(invariants).flatMap(([id, { timing, severity }]) => [
      `invariant ${id}`,
      `invariant ${id} is judged at every ${timing}`,
      `invariant ${id} is ${severity}`,
    ]),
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
  before: readonly GroupCatalog[],
  after: readonly GroupCatalog[],
  retirements: readonly Retirement[]
): readonly string[] {
  const kept = new Set(after.flatMap(coverageClaims));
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
