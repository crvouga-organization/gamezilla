// @io-wall-ok locale
import type { IdentityConfiguration } from '@product/product-identity-shared/identity-schema';

export const IDENTITY_DIR = 'product/brand/product-identity-shared-neutral/';

export type GeneratedArtifact = {
  readonly path: string;
  readonly generator: string;
  readonly freshnessTest: string;
};

export type ScannedFile = {
  readonly path: string;
  readonly text: string | null;
};

export type BrandViolation = {
  readonly path: string;
  readonly line: number;
  readonly token: string;
};

export function brandTokens(
  ...identities: readonly IdentityConfiguration[]
): string[] {
  const values = identities.flatMap((identity) => [
    identity.brand.name,
    identity.brand.shortName,
    identity.brand.domain,
    identity.technical.namespace,
    identity.external.deepLinkScheme,
    identity.external.appleBundleId,
    identity.external.planetscaleOrganization,
    identity.external.sentryOrganization,
    ...identity.external.githubEnvironments,
    ...identity.aliases,
    ...[
      identity.external.sourceRepository,
      ...identity.external.previousSourceRepositories,
    ].map((repository) => repository.split('/')[1] ?? repository),
  ]);
  return [...new Set(values.map((value) => value.toLowerCase()))]
    .filter((value) => value.length >= 3)
    .sort((a, b) => b.length - a.length || a.localeCompare(b));
}

function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenPattern(tokens: readonly string[]): RegExp | null {
  if (tokens.length === 0) return null;
  return new RegExp(tokens.map(escapeRegExp).join('|'), 'i');
}

function firstToken(
  text: string,
  tokens: readonly string[]
): string | undefined {
  const lower = text.toLowerCase();
  return tokens.find((token) => lower.includes(token));
}

type BrandMatcher = {
  readonly tokens: readonly string[];
  readonly anyToken: RegExp;
  readonly exempt: ReadonlySet<string>;
};

function scanContentLines(
  file: ScannedFile,
  matcher: BrandMatcher,
  out: BrandViolation[]
): void {
  if (file.text === null || !matcher.anyToken.test(file.text)) return;
  const lines = file.text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (!matcher.anyToken.test(line)) continue;
    const token = firstToken(line, matcher.tokens);
    if (token !== undefined)
      out.push({ path: file.path, line: index + 1, token });
  }
}

function scanFileViolations(
  file: ScannedFile,
  matcher: BrandMatcher,
  out: BrandViolation[]
): void {
  if (file.path.startsWith(IDENTITY_DIR)) return;
  if (matcher.anyToken.test(file.path)) {
    const inPath = firstToken(file.path, matcher.tokens);
    if (inPath !== undefined)
      out.push({ path: file.path, line: 0, token: inPath });
  }
  if (matcher.exempt.has(file.path)) return;
  scanContentLines(file, matcher, out);
}

export function brandViolations(
  files: readonly ScannedFile[],
  tokens: readonly string[],
  exempt: ReadonlySet<string>
): BrandViolation[] {
  const anyToken = tokenPattern(tokens);
  if (anyToken === null) return [];
  const matcher: BrandMatcher = { tokens, anyToken, exempt };
  const out: BrandViolation[] = [];
  for (const file of files) {
    scanFileViolations(file, matcher, out);
  }
  return out;
}

export function verifiedArtifacts(
  artifacts: readonly GeneratedArtifact[],
  read: (path: string) => string | null
): { readonly exempt: Set<string>; readonly problems: string[] } {
  const exempt = new Set<string>();
  const problems: string[] = [];
  for (const artifact of artifacts) {
    const test = read(artifact.freshnessTest);
    const script = /\S+\.(?:ts|mts|js)\b/.exec(artifact.generator)?.[0];
    if (test === null)
      problems.push(
        `${artifact.path}: freshness test ${artifact.freshnessTest} does not exist`
      );
    else if (
      !test.includes(artifact.path.split('/').pop() ?? artifact.path) &&
      !test.includes('BRAND_ARTIFACTS')
    )
      problems.push(
        `${artifact.path}: ${artifact.freshnessTest} never reads it`
      );
    else if (script === undefined || read(script) === null)
      problems.push(
        `${artifact.path}: generator "${artifact.generator}" names no script that exists`
      );
    else exempt.add(artifact.path);
  }
  return { exempt, problems };
}

export function renderViolation(violation: BrandViolation): string {
  const where =
    violation.line === 0
      ? `${violation.path} (its path)`
      : `${violation.path}:${String(violation.line)}`;
  return `${where}: spells "${violation.token}"`;
}
