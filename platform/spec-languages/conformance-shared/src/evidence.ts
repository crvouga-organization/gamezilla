import { isRecord } from './records';
import { specKey } from './spec-paths';

const SPEC_KINDS = [
  'behavior',
  'dynamics',
  'decisions',
  'structure',
  'objectives',
] as const;
export type SpecKind = (typeof SPEC_KINDS)[number];

const LAYERS = [
  'specification',
  'implementation',
  'system',
  'release',
  'completeness',
] as const;
export type Layer = (typeof LAYERS)[number];

type ObligationStatus = 'pass' | 'fail';

export type Obligation = {
  readonly id: string;
  readonly layer: Layer;
  readonly status: ObligationStatus;
  readonly detail?: string;
  readonly cases?: readonly string[];
  readonly outputs?: readonly string[];
};

export type EvidenceRecord = {
  readonly specUri: string;
  readonly kind: SpecKind;
  readonly specSha256: string;
  readonly packageName: string;
  readonly obligations: readonly Obligation[];
};

export function sha256(text: string): string {
  return new Bun.CryptoHasher('sha256').update(text).digest('hex');
}

export function evidenceKey(specUri: string): string {
  return specKey(specUri)
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function isEvidenceRecord(value: unknown): value is EvidenceRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value['specUri'] === 'string' &&
    typeof value['kind'] === 'string' &&
    SPEC_KINDS.includes(value['kind']) &&
    typeof value['specSha256'] === 'string' &&
    typeof value['packageName'] === 'string' &&
    Array.isArray(value['obligations']) &&
    value['obligations'].every(isObligation)
  );
}

function isObligation(value: unknown): value is Obligation {
  if (!isRecord(value)) return false;
  return (
    typeof value['id'] === 'string' &&
    typeof value['layer'] === 'string' &&
    LAYERS.includes(value['layer']) &&
    (value['detail'] === undefined || typeof value['detail'] === 'string') &&
    ['cases', 'outputs'].every((field) => {
      const entries = value[field];
      return (
        entries === undefined ||
        (Array.isArray(entries) &&
          entries.every((entry) => typeof entry === 'string'))
      );
    }) &&
    (value['status'] === 'pass' || value['status'] === 'fail')
  );
}

export type ReleaseEvidence = {
  readonly obligation: string;
  readonly edition: string;
  readonly status: string;
  readonly automated: boolean;
};
export type ReleaseVerdict = {
  readonly edition: string;
  readonly status: 'pass' | 'fail';
  readonly problems: readonly ('failed' | 'unproven' | 'earlier-edition')[];
};
export function checkRelease(input: {
  readonly edition: string;
  readonly required: readonly string[];
  readonly evidence: readonly ReleaseEvidence[];
}): ReleaseVerdict {
  const problems = new Set<ReleaseVerdict['problems'][number]>();
  if (input.required.length === 0 || input.edition.trim() === '')
    problems.add('unproven');
  for (const obligation of input.required) {
    const records = input.evidence.filter(
      (record) => record.obligation === obligation
    );
    const current = records.filter(
      (record) => record.edition === input.edition
    );
    if (current.some((record) => record.automated && record.status === 'fail'))
      problems.add('failed');
    if (
      !current.some((record) => record.automated && record.status === 'pass')
    ) {
      problems.add(
        records.length > 0 && current.length === 0
          ? 'earlier-edition'
          : 'unproven'
      );
    }
    if (current.some((record) => !record.automated || record.status !== 'pass'))
      problems.add('unproven');
  }
  return {
    edition: input.edition,
    status: problems.size === 0 ? 'pass' : 'fail',
    problems: [...problems],
  };
}
