import { FIDELITIES } from '@platform/deterministic-scenario-shared/taxonomy';
import type { ScenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import {
  CATALOG_SCHEMA,
  CATALOG_VERSION,
} from '@platform/regression-testing-harness/scenario-catalog';
import * as z from 'zod';

const REASONS = z.record(z.string(), z.string());

const GAPS = z.object({
  actions: REASONS,
  observations: REASONS,
  noise: REASONS,
  network: z.string().nullable(),
  time: z.string().nullable(),
});

const TARGET = z.object({
  title: z.string(),
  domain: z.string(),
  system: z.string().nullable(),
  sources: z.array(z.string()),
  mechanisms: z.array(z.string()),
  fidelities: z.array(z.enum(FIDELITIES)),
  gaps: z.partialRecord(z.enum(FIDELITIES), GAPS),
  simulation: z.string(),
  networks: z.array(z.string()),
  actions: z.array(z.string()),
  faults: z.array(z.string()),
  invariants: z.array(z.string()),
});

const INVARIANT = z.object({
  contract: z.string(),
  domain: z.string(),
  guarantee: z.string(),
  scope: z.string(),
  timing: z.string(),
  severity: z.string(),
  evidence: z.string(),
  basis: z.string(),
  needs: z.array(z.string()),
  trust: z.string(),
});

const FAULT = z.object({
  appliesTo: z.array(z.string()).min(1).optional(),
  action: z.string(),
  fault: z.string(),
  boundary: z.string(),
  level: z.string(),
  contract: z.string(),
});

const REGRESSION = z.object({
  target: z.string(),
  invariant: z.string().nullable(),
  replays: z.string(),
  minimumSteps: z.int().nonnegative(),
});

const CATALOG = z.object({
  schema: z.literal(CATALOG_SCHEMA),
  version: z.literal(CATALOG_VERSION),
  targets: z.record(z.string(), TARGET),
  invariants: z.record(z.string(), INVARIANT),
  faults: z.array(FAULT),
  regressions: z.record(z.string(), REGRESSION),
});

const COVERED = z.object({
  faults: z.array(FAULT).default([]),
  targets: z.record(
    z.string(),
    z.object({
      actions: z.array(z.string()),
      faults: z.array(z.string()),
      networks: z.array(z.string()),
      fidelities: z.array(z.string()),
      invariants: z.array(z.string()),
      gaps: z
        .record(
          z.string(),
          z.object({
            actions: REASONS,
            observations: REASONS,
            network: z.string().nullable(),
          })
        )
        .default({}),
    })
  ),
  invariants: z.record(
    z.string(),
    z.object({
      timing: z.string(),
      severity: z.string(),
      trust: z.string().optional(),
    })
  ),
  regressions: z.record(
    z.string(),
    z.object({ replays: z.string(), minimumSteps: z.number() })
  ),
});

export type EarlierCatalog = z.infer<typeof COVERED>;

export function readCatalog(value: unknown): ScenarioCatalog {
  return CATALOG.parse(value);
}

export function readEarlierCatalog(value: unknown): EarlierCatalog {
  return COVERED.parse(value);
}
