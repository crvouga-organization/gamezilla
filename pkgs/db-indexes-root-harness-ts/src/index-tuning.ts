import { present } from '@pkgs/assert-root-shared-ts/present';
import { isOwnedName } from '@pkgs/db-indexes-root-shared-ts/naming';
import type { IndexInfo } from '@pkgs/db-indexes-root-shared-ts/types';
import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import fc from 'fast-check';
import type { SafetyFixture } from './index-safety-fixtures';
import {
  SAFETY_CONFIG,
  SAFETY_DAY_MS,
  safetyManifest,
} from './index-safety-fixtures';
import type { IndexSafety } from './index-safety-system';
import { checkInvariantsAsync } from './invariants';

const LOOKUPS = ['user_id', 'owner_id'] as const;
type Lookup = (typeof LOOKUPS)[number];
const TEAM_INDEX: IndexInfo = {
  name: 'ix_notes_title',
  table: 'notes',
  columns: ['title'],
  include: [],
  predicate: null,
  isUnique: false,
  isPrimary: false,
  isValid: true,
  isOwned: false,
};

export function tuningFixture(): SafetyFixture {
  return {
    seed: {
      tables: [
        { name: 'notes', estimatedRows: 50_000 },
        { name: 'users', estimatedRows: 50_000 },
      ],
    },
    manifest: safetyManifest([]),
    config: {
      ...SAFETY_CONFIG,
      dropEstimatedMs: 10,
      deprecationWindowDays: 1,
      maxBuildsPerRun: 3,
      maxIndexesPerTable: 6,
    },
    protected: [],
    fault: 'none',
    missingUsage: false,
  };
}

type Expected = {
  scans: number;
  retirement: { readonly start: number; readonly scans: number } | null;
};

export type Tuning = {
  readonly indexes: Map<Lookup, Expected>;
  declared: readonly Lookup[];
  changed: boolean;
  teamIndex: boolean;
};

export function predictTuning(model: Tuning, now: number): void {
  model.changed = false;
  for (const field of LOOKUPS) {
    const current = model.indexes.get(field);
    if (model.declared.includes(field)) {
      if (current?.retirement !== null) model.changed = true;
      model.indexes.set(field, {
        scans: current?.scans ?? 0,
        retirement: null,
      });
    } else if (current !== undefined) {
      const { retirement, scans } = current;
      if (retirement === null || scans > retirement.scans) {
        model.changed ||= retirement === null;
        current.retirement = { start: now, scans };
      } else if (now - retirement.start >= SAFETY_DAY_MS) {
        model.indexes.delete(field);
        model.changed = true;
      }
    }
  }
}

const declare = defineAction({
  name: 'declare',
  weight: 2,
  enabled: (s: IndexSafety) => s.tuning !== null,
  sample: () => gen(fc.tuple(fc.subarray([...LOOKUPS]))),
  act: (s: IndexSafety, lookups: readonly Lookup[]) => {
    present(s.tuning, 'changing workload').declared = lookups;
    s.fixture = { ...s.fixture, manifest: safetyManifest(lookups) };
  },
});

const use = defineAction({
  name: 'use',
  weight: 2,
  enabled: (s: IndexSafety) => (s.tuning?.indexes.size ?? 0) > 0,
  sample: (s: IndexSafety) =>
    gen(
      fc.tuple(
        fc.constantFrom(
          ...present(s.tuning, 'changing workload').indexes.keys()
        )
      )
    ),
  act: async (s: IndexSafety, lookup: Lookup) => {
    const model = present(s.tuning, 'changing workload').indexes.get(lookup);
    if (model === undefined) return;
    const indexes = await s.db.introspectIndexes();
    const index = present(
      indexes.find((ix) => ix.isOwned && ix.columns[0] === lookup),
      'a tuned index'
    );
    s.db.bumpScans(index.name, 1);
    model.scans += 1;
  },
});

const keepOwnIndex = defineAction({
  name: 'keepOwnIndex',
  enabled: (s: IndexSafety) => s.tuning?.teamIndex === false,
  act: (s: IndexSafety) => {
    present(s.tuning, 'changing workload').teamIndex = true;
    s.db.externalAddIndex(TEAM_INDEX);
    s.fixture = { ...s.fixture, protected: [TEAM_INDEX] };
  },
});

const daysPass = defineAction({
  name: 'daysPass',
  weight: 2,
  enabled: (s: IndexSafety) => s.tuning !== null,
  sample: () => gen(fc.tuple(fc.constantFrom(1, 2, 40))),
  act: (s: IndexSafety, days: number) =>
    s.session.advanceTime(days * SAFETY_DAY_MS),
});

export const TUNING_ACTIONS = [declare, use, keepOwnIndex, daysPass];

export function isLookup(value: unknown): value is Lookup {
  return LOOKUPS.some((field) => field === value);
}

export async function checkTuning(s: IndexSafety): Promise<void> {
  const model = s.tuning;
  if (model === null) return;
  const violations = await checkInvariantsAsync(
    s.db,
    present(s.fixture.config.maxIndexesPerTable, 'tuning limit'),
    {
      lastCompleted: s.report?.completed ?? [],
    }
  );
  for (const { id, detail } of violations) throw new BrokenContract(id, detail);
  if (s.report !== null && s.report.plan.actions.length > 0 !== model.changed)
    throw new BrokenContract(
      'unexpected tuning plan',
      JSON.stringify(s.report.plan.actions)
    );
  const indexes = await s.db.introspectIndexes();
  const owned = indexes.filter((ix) => ix.isOwned || isOwnedName(ix.name));
  if (
    owned.length !== model.indexes.size ||
    indexes.some((ix) => ix.name === TEAM_INDEX.name) !== model.teamIndex
  )
    throw new BrokenContract(
      'unexpected tuned indexes',
      JSON.stringify(indexes)
    );
  await checkWindows(s, model, owned);
}

async function checkWindows(
  s: IndexSafety,
  model: Tuning,
  owned: readonly IndexInfo[]
): Promise<void> {
  const metas = await s.db.readOwnedMeta();
  const usage = await s.db.readIndexUsage();
  for (const [field, { scans, retirement }] of model.indexes) {
    const ix = owned.find((item) => item.isValid && item.columns[0] === field);
    const meta = metas.find((item) => item.name === ix?.name);
    const actual = usage.find((item) => item.name === ix?.name);
    if (
      actual?.scans !== scans ||
      (meta?.deprecatedAt ?? null) !== (retirement?.start ?? null) ||
      (meta?.usageAtDeprecation ?? null) !== (retirement?.scans ?? null)
    )
      throw new BrokenContract(
        'unexpected use or retirement',
        JSON.stringify({ field, scans, retirement, actual, meta })
      );
  }
}
