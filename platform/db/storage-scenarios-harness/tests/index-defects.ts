import type { IndexParts } from '@platform/db-indexes-harness/index-safety-system';
import {
  INDEX_SAFETY_TARGET,
  indexSafety,
} from '@platform/db-indexes-harness/index-safety-system';
import { fingerprintSql } from '@platform/db-indexes-shared/fingerprint';
import { isOwnedName } from '@platform/db-indexes-shared/naming';
import { reconcileIndexes } from '@platform/db-indexes-shared/reconcile';
import type { DbPort } from '@platform/db-indexes-shared/types';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { INDEX_TARGET, indexTarget } from '../src/index-target';

const FOREVER_MS = 1000 * 24 * 60 * 60 * 1000;

const throughPort = (
  change: (port: DbPort) => Partial<DbPort>
): IndexParts => ({
  portOf: (port) => ({ ...port, ...change(port) }),
});

const overlooksUniqueness = throughPort((port) => ({
  introspectIndexes: async () =>
    (await port.introspectIndexes()).map((index) => ({
      ...index,
      isUnique: false,
    })),
}));

const overlooksUse = throughPort((port) => ({
  readIndexUsage: async () =>
    (await port.readIndexUsage()).map(({ name }) => ({
      name,
      scans: 0,
      epoch: 'always the same',
    })),
}));

const reportsAFailedBuildAsDone = throughPort((port) => ({
  execute: async (action, deadline) => {
    await port.execute(action, deadline);
    return { status: 'ok' };
  },
}));

const failsWhileAnotherRunWorks = throughPort((port) => ({
  holdReconcileLease: async (owner, ttlMs) => {
    if (await port.holdReconcileLease(owner, ttlMs)) return true;
    throw new Error('another run holds the lease');
  },
}));

const keepsTheLeaseForever = throughPort((port) => ({
  holdReconcileLease: (owner) => port.holdReconcileLease(owner, FOREVER_MS),
}));

const retiresAtOnce = throughPort((port) => ({
  writeOwnedMeta: (meta) =>
    port.writeOwnedMeta(
      meta.deprecatedAt === null ? meta : { ...meta, deprecatedAt: 0 }
    ),
}));

const forgetsALookup: IndexParts = {
  reconcileWith: (args) =>
    reconcileIndexes({
      ...args,
      manifest: { version: 1, queries: args.manifest.queries.slice(0, 1) },
    }),
};

const buildsWithoutALimit: IndexParts = {
  reconcileWith: (args) =>
    reconcileIndexes({
      ...args,
      config: { ...args.config, maxBuildsPerRun: 10 },
    }),
};

const FOLDERS_BY_OWNER = 'SELECT id FROM notes WHERE folder = ? AND owner = ?';

const wantsSomethingElseEveryTime: IndexParts = {
  reconcileWith: (args) => {
    const { manifest, leaseOwner } = args;
    const turn = Number(leaseOwner.replace('run-', ''));
    if (Math.floor(turn / 2) % 2 === 0) return reconcileIndexes(args);
    const statement = {
      index: 0,
      sql: FOLDERS_BY_OWNER,
      fingerprint: fingerprintSql(FOLDERS_BY_OWNER),
      weight: 1,
    };
    return reconcileIndexes({
      ...args,
      manifest: {
        ...manifest,
        queries: [
          ...manifest.queries,
          {
            name: 'folders-by-owner',
            hydrates: ['notes'],
            statements: [statement],
          },
        ],
      },
    });
  },
};

const defect = (
  name: string,
  breaks: string,
  parts: IndexParts
): KnownDefect => ({
  name,
  breaks: `indexes.${breaks}`,
  faulty: indexTarget(`storage/indexes@${name}`, parts),
  correct: INDEX_TARGET,
});

export const INDEX_DEFECTS: readonly KnownDefect[] = [
  defect('overlooks-uniqueness', 'protected-indexes-stay', overlooksUniqueness),
  defect('overlooks-use', 'only-long-unused-indexes-are-removed', overlooksUse),
  defect(
    'retires-at-once',
    'only-long-unused-indexes-are-removed',
    retiresAtOnce
  ),
  defect(
    'reports-a-failed-build-as-done',
    'a-report-says-what-happened',
    reportsAFailedBuildAsDone
  ),
  defect(
    'forgets-a-lookup',
    'a-finished-run-serves-every-declared-lookup',
    forgetsALookup
  ),
  defect(
    'builds-without-a-limit',
    'a-run-keeps-its-build-limit',
    buildsWithoutALimit
  ),
  defect(
    'fails-while-another-run-works',
    'a-run-fails-only-because-of-a-fault',
    failsWhileAnotherRunWorks
  ),
  defect(
    'keeps-the-lease-forever',
    'an-interrupted-run-can-be-finished',
    keepsTheLeaseForever
  ),
  defect(
    'wants-something-else-every-time',
    'a-second-run-changes-nothing',
    wantsSomethingElseEveryTime
  ),
];

const takesUniqueIndexesForItsOwn = throughPort((port) => ({
  introspectIndexes: async () =>
    (await port.introspectIndexes()).map((index) => ({
      ...index,
      isUnique: false,
      isPrimary: false,
      isOwned: isOwnedName(index.name),
    })),
}));

const notesItsEstimates = throughPort((port) => ({
  evaluateCandidates: async (statements, candidates) => {
    for (const { name } of candidates)
      await port.writeOwnedMeta({
        name,
        deprecatedAt: null,
        usageAtDeprecation: null,
        payload: '{"estimated":true}',
      });
    return port.evaluateCandidates(statements, candidates);
  },
}));

const overlooksInvalidIndexes = throughPort((port) => ({
  introspectIndexes: async () =>
    (await port.introspectIndexes()).map((index) => ({
      ...index,
      isValid: true,
    })),
}));

const unsafe = (
  name: string,
  breaks: string,
  parts: IndexParts
): KnownDefect => ({
  name,
  breaks: `index-safety.${breaks}`,
  faulty: systemTarget(indexSafety(`storage/index-safety@${name}`, parts)),
  correct: INDEX_SAFETY_TARGET,
});

export const INDEX_SAFETY_DEFECTS: readonly KnownDefect[] = [
  unsafe(
    'takes-unique-indexes-for-its-own',
    'ownership',
    takesUniqueIndexesForItsOwn
  ),
  unsafe('notes-its-estimates', 'read-only-planning', notesItsEstimates),
  unsafe('builds-without-a-limit', 'bounded-completions', buildsWithoutALimit),
  unsafe('overlooks-use', 'tuning', overlooksUse),
  unsafe('overlooks-invalid-indexes', 'recovery', overlooksInvalidIndexes),
];
