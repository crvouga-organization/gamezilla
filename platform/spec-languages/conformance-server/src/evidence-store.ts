// @io-wall-ok filesystem

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import type {
  EvidenceRecord,
  Obligation,
} from '@platform/conformance-shared/evidence';
import {
  evidenceKey,
  isEvidenceRecord,
  sha256,
} from '@platform/conformance-shared/evidence';
import type { VariantRequirements } from '@platform/conformance-shared/variants';
import { isVariantRequirements } from '@platform/conformance-shared/variants';
import { removeTree } from '@platform/fs-server/remove-tree';
import { renameReplacing } from '@platform/fs-server/rename-replacing';

export function evidenceDir(reportDir: string): string {
  return join(reportDir, 'evidence');
}

function writeReport(
  dir: string,
  name: string,
  record: EvidenceRecord | VariantRequirements
): void {
  mkdirSync(dir, { recursive: true });
  const staging = mkdtempSync(join(dir, '.writing-'));
  const temporary = join(staging, 'record');
  try {
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`);
    renameReplacing(temporary, join(dir, name));
  } finally {
    removeTree(staging);
  }
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function evidenceName(record: EvidenceRecord): string {
  const ids = record.obligations.map(({ id }) => id).sort();
  const identity = JSON.stringify([record.specUri, record.packageName, ids]);
  return `${evidenceKey(record.specUri)}.${sha256(identity).slice(0, 16)}.json`;
}

export function recordEvidence(
  reportDir: string,
  record: EvidenceRecord
): void {
  writeReport(evidenceDir(reportDir), evidenceName(record), record);
}

function readRecord<T>(
  file: string,
  accepts: (parsed: unknown) => parsed is T
): T | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  return accepts(parsed) ? parsed : null;
}

function readReports<T>(
  dir: string,
  accepts: (parsed: unknown) => parsed is T,
  filename: (record: T) => string
): { records: T[]; malformed: string[] } {
  const records: T[] = [];
  const malformed: string[] = [];
  if (!existsSync(dir)) return { records, malformed };
  const names = new Set(
    readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .sort()
  );
  for (const name of names) {
    const file = join(dir, name);
    const record = readRecord(file, accepts);
    if (record === null) {
      malformed.push(file);
      continue;
    }
    const currentName = filename(record);
    const superseded = currentName !== name && names.has(currentName);
    if (!superseded) records.push(record);
  }
  return { records, malformed };
}

export function removeSpecEvidence(reportDir: string, specUri: string): void {
  const dir = evidenceDir(reportDir);
  if (!existsSync(dir)) return;
  const prefix = `${evidenceKey(specUri)}.`;
  for (const name of readdirSync(dir)) {
    if (!name.startsWith(prefix) || !name.endsWith('.json')) continue;
    const file = join(dir, name);
    const record = readRecord(file, isEvidenceRecord);
    if (record === null || record.specUri === specUri)
      rmSync(file, { force: true });
  }
}

export function readEvidence(reportDir: string): {
  readonly records: readonly EvidenceRecord[];
  readonly malformed: readonly string[];
} {
  const { records: reports, malformed } = readReports(
    evidenceDir(reportDir),
    isEvidenceRecord,
    evidenceName
  );
  const merged = new Map<string, EvidenceRecord>();
  for (const record of reports) {
    const key = JSON.stringify([
      record.specUri,
      record.specSha256,
      record.packageName,
    ]);
    const earlier = merged.get(key);
    merged.set(
      key,
      earlier === undefined
        ? { ...record, obligations: sortObligations(record.obligations) }
        : {
            ...earlier,
            obligations: mergeObligations(
              earlier.obligations,
              record.obligations
            ),
          }
    );
  }
  const records = [...merged.values()].sort(
    (a, b) =>
      compareText(a.specUri, b.specUri) ||
      compareText(a.packageName, b.packageName) ||
      compareText(a.specSha256, b.specSha256)
  );
  return { records, malformed };
}

function sortObligations(
  obligations: readonly Obligation[]
): readonly Obligation[] {
  return [...obligations].sort((a, b) => compareText(a.id, b.id));
}

function mergeObligations(
  earlier: readonly Obligation[],
  later: readonly Obligation[]
): readonly Obligation[] {
  const byId = new Map<string, Obligation>();
  for (const obligation of [...earlier, ...later]) {
    byId.set(obligation.id, obligation);
  }
  return sortObligations([...byId.values()]);
}

function variantsDir(reportDir: string): string {
  return join(reportDir, 'variants');
}

function variantName({ packageName }: VariantRequirements): string {
  return `${evidenceKey(packageName)}.${sha256(packageName).slice(0, 16)}.json`;
}

export function recordVariantRequirements(
  reportDir: string,
  requirements: VariantRequirements
): void {
  writeReport(variantsDir(reportDir), variantName(requirements), requirements);
}

export function readVariantRequirements(reportDir: string): {
  readonly requirements: readonly VariantRequirements[];
  readonly malformed: readonly string[];
} {
  const { records, malformed } = readReports(
    variantsDir(reportDir),
    isVariantRequirements,
    variantName
  );
  const requirements = records.sort((a, b) =>
    compareText(a.packageName, b.packageName)
  );
  return { requirements, malformed };
}
