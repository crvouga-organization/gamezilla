import type { runStructureSpec } from '@platform/alloy-server/bun-test';
import {
  alloyStubFileName,
  alloyStubSource,
} from '@platform/alloy-shared/stubs';
import type { runDecisionSpec } from '@platform/dmn-server/bun-test';
import { dmnStubFileName, dmnStubSource } from '@platform/dmn-shared/stubs';
import type { runObjectiveSpec } from '@platform/openslo-server/bun-test';
import { sloStubFileName, sloStubSource } from '@platform/openslo-shared/stubs';
import type { runQuintModel } from '@platform/quint-server/bun-test';

export type SpecRegistration = Parameters<typeof runDecisionSpec>[0] &
  Parameters<typeof runStructureSpec>[0] &
  Parameters<typeof runObjectiveSpec>[0] &
  Parameters<typeof runQuintModel>[0];

type VerifyStubInput = SpecRegistration & {
  readonly entry: string;
  readonly bridge: string;
};

export type VerifyKind = {
  readonly suffix: string;
  readonly dir: string;
  readonly bridge: string;
  readonly what: string;
  readonly fileName: (specKey: string) => string;
  readonly source: (input: VerifyStubInput) => string;
};

function entryHint(dir: string, spec: string): string {
  return `an entry importing one tests/${dir}/<stem>.binding.ts per ${spec} (each with spec: '<stem>')`;
}

export const VERIFY_KINDS: readonly VerifyKind[] = [
  {
    suffix: '.dmn',
    dir: 'dmn',
    bridge: '@platform/dmn-server/bun-test',
    what: `DMN decision tables needs ${entryHint('dmn', 'table')}`,
    fileName: dmnStubFileName,
    source: dmnStubSource,
  },
  {
    suffix: '.als',
    dir: 'alloy',
    bridge: '@platform/alloy-server/bun-test',
    what: `Alloy structures needs ${entryHint('alloy', 'structure')}`,
    fileName: alloyStubFileName,
    source: alloyStubSource,
  },
  {
    suffix: '.openslo.yaml',
    dir: 'openslo',
    bridge: '@platform/openslo-server/bun-test',
    what: `OpenSLO objectives needs ${entryHint('openslo', 'objective file')}`,
    fileName: sloStubFileName,
    source: sloStubSource,
  },
];

function verifyKindOf(path: string): VerifyKind | undefined {
  return VERIFY_KINDS.find((kind) => path.endsWith(kind.suffix));
}

export function isSpecPath(path: string): boolean {
  return (
    path.endsWith('.feature') ||
    path.endsWith('.qnt') ||
    verifyKindOf(path) !== undefined
  );
}

export const SPEC_GLOBS: readonly string[] = [
  '*.{feature,qnt}',
  ...VERIFY_KINDS.map((kind) => `*${kind.suffix}`),
];
