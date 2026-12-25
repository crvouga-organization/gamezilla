#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  asArrayOf,
  asRecord,
  asString,
  type Checked,
  requiredField,
} from '@platform/workspace-cli-harness/json-checks';
import { BRAND_ARTIFACTS } from '@product/product-brand-shared/brand-artifacts';
import { identityInput } from '@product/product-brand-shared/identity-input';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import {
  brandTokens,
  brandViolations,
  type GeneratedArtifact,
  IDENTITY_DIR,
  renderViolation,
  type ScannedFile,
  verifiedArtifacts,
} from './brand-policy';

const ROOT = join(import.meta.dirname, '../../../..');

const generatedArtifactOf: Checked<GeneratedArtifact> = (value, what) => {
  const artifact = asRecord(value, what);
  return {
    path: requiredField(artifact, 'path', asString, what),
    generator: requiredField(artifact, 'generator', asString, what),
    freshnessTest: requiredField(artifact, 'freshnessTest', asString, what),
  };
};
const MAX_TEXT_BYTES = 8 * 1024 * 1024;

function listFiles(): string[] {
  const listed = spawnSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  if (listed.status !== 0)
    throw new Error(`git ls-files failed: ${listed.stderr.trim()}`);
  return listed.stdout.split('\0').filter((path) => path.length > 0);
}

function read(path: string, exempt: ReadonlySet<string>): ScannedFile | null {
  if (path.startsWith(IDENTITY_DIR) || exempt.has(path)) {
    return { path, text: null };
  }
  const full = join(ROOT, path);
  const stat = statSync(full, { throwIfNoEntry: false });
  if (stat === undefined) return null;
  if (!stat.isFile() || stat.size > MAX_TEXT_BYTES) {
    return { path, text: null };
  }
  const bytes = readFileSync(full);
  const sniff = bytes.subarray(0, 8192);
  return { path, text: sniff.includes(0) ? null : bytes.toString('utf8') };
}

export type BrandCheckSummary = {
  readonly fileCount: number;
  readonly exemptCount: number;
  readonly errors: readonly string[];
};

function registeredArtifacts(): readonly GeneratedArtifact[] {
  const registry = asRecord(
    JSON.parse(
      readFileSync(
        join(
          ROOT,
          'product/brand/product-identity-shared-neutral/generated-artifacts.json'
        ),
        'utf8'
      )
    ),
    'generated-artifacts.json'
  );
  return asArrayOf(generatedArtifactOf)(
    registry['artifacts'],
    'generated-artifacts.json artifacts'
  );
}

export function collectBrandPolicyErrors(
  targetPaths: readonly string[],
  configuredIdentity = process.env['VERIFY_BRAND_IDENTITY_JSON'],
  shownLimit = Number.POSITIVE_INFINITY
): BrandCheckSummary {
  const brandArtifacts: GeneratedArtifact[] = BRAND_ARTIFACTS.map(
    (artifact) => ({
      path: artifact.path,
      generator:
        'bun run product/developer-tools/release-gate-harness/scripts/generate-brand-artifacts.ts',
      freshnessTest:
        'product/developer-tools/release-gate-harness/scripts/brand-artifacts.test.ts',
    })
  );
  const { exempt, problems } = verifiedArtifacts(
    [...registeredArtifacts(), ...brandArtifacts],
    (path) =>
      existsSync(join(ROOT, path))
        ? readFileSync(join(ROOT, path), 'utf8')
        : null
  );
  const files = targetPaths
    .map((path) => read(path, exempt))
    .filter((entry): entry is ScannedFile => entry !== null);
  const tokens = configuredIdentity
    ? brandTokens(PRODUCT, identityInput(configuredIdentity))
    : brandTokens(PRODUCT);
  const violations = brandViolations(files, tokens, exempt);
  if (problems.length === 0 && violations.length === 0) {
    return { fileCount: files.length, exemptCount: exempt.size, errors: [] };
  }
  return {
    fileCount: files.length,
    exemptCount: exempt.size,
    errors: [
      `brand policy (product/developer-tools/release-gate-harness/scripts/brand-policy.ts): ${String(violations.length)} spelling(s) outside @product/product-identity-shared-neutral`,
      ...problems.map((problem) => `  registry: ${problem}`),
      ...violations.slice(0, shownLimit).map((v) => `  ${renderViolation(v)}`),
      violations.length > shownLimit
        ? `  … and ${String(violations.length - shownLimit)} more (name path prefixes to see them all)`
        : '',
      'Read the value from @product/product-identity-shared (brand, NAMESPACE, external ids), use a {namespace} / {domain} / {brand} placeholder where code cannot import, or register a generated artifact with a freshness test.',
    ].filter((line) => line !== ''),
  };
}

if (import.meta.main) {
  const only = process.argv.slice(2);
  const targetPaths = listFiles().filter(
    (path) =>
      only.length === 0 || only.some((prefix) => path.startsWith(prefix))
  );
  const shown = only.length > 0 ? Number.POSITIVE_INFINITY : 400;
  const summary = collectBrandPolicyErrors(
    targetPaths,
    process.env['VERIFY_BRAND_IDENTITY_JSON'],
    shown
  );
  if (summary.errors.length > 0) {
    console.error(summary.errors.join('\n'));
    process.exit(1);
  }
  process.stdout.write(
    `brand policy: ${String(summary.fileCount)} files, none spells the brand outside @product/product-identity-shared-neutral (${String(summary.exemptCount)} verified generated artifacts)\n`
  );
}
