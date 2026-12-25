// @io-wall-ok filesystem process
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, listFiles } from './repository';

const PINS = ':(glob)**/scripts/governance-reviewed-files.ts';
const MIRROR = '.github/workflows/factory-scope.yml';
const PIN = /'([^'\n]+)'\s*[:,]\s*'([0-9a-f]{64})'/g;

interface Pin {
  readonly path: string;
  readonly digest: string;
}

function pinsIn(text: string): readonly Pin[] {
  return [...text.matchAll(PIN)].map(([, path = '', digest = '']) => ({
    path,
    digest,
  }));
}

function digestOf(content: string | Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(content).digest('hex');
}

function committed(root: string, path: string): string {
  return git(root, 'show', `HEAD:${path}`);
}

function committedPins(root: string): readonly Pin[] {
  const [file] = git(root, 'ls-tree', '-r', '-z', '--name-only', 'HEAD')
    .split('\0')
    .filter((path) => path.endsWith('/scripts/governance-reviewed-files.ts'));
  return file === undefined ? [] : pinsIn(committed(root, file));
}

interface Repin {
  readonly from: Pin;
  readonly to: Pin;
}

function unreviewed(root: string, pins: readonly Pin[]): readonly string[] {
  return pins
    .filter(({ path, digest }) => digestOf(committed(root, path)) !== digest)
    .map(
      ({ path }) =>
        `${path} did not match its reviewed digest before the move; review it first\n`
    );
}

function rewritePins(
  root: string,
  file: string,
  repins: readonly Repin[]
): string | undefined {
  const text = readFileSync(join(root, file), 'utf8');
  const paths = pinsIn(text).map(({ path }) => path);
  if (paths.join('\n') !== repins.map(({ to }) => to.path).join('\n'))
    return `${file} does not list the reviewed files in the reviewed order\n`;
  const digests = new Map(repins.map(({ to }) => [to.path, to.digest]));
  const pinned = text.replace(PIN, (match, path: string, digest: string) =>
    match.replace(digest, digests.get(path) ?? digest)
  );
  if (pinned !== text) writeFileSync(join(root, file), pinned);
  return undefined;
}

/**
 * The move renames paths inside reviewed files, so their digests change. A
 * file is pinned again only when its committed content was the reviewed one.
 */
export function repinReviewedFiles(root: string): readonly string[] {
  const [file] = listFiles(root, '--', PINS);
  if (file === undefined || !existsSync(join(root, MIRROR))) return [];
  const before = committedPins(root);
  const after = pinsIn(readFileSync(join(root, file), 'utf8'));
  if (before.length !== after.length)
    return [`${file} lists other files than the commit it was moved from\n`];
  const stale = unreviewed(root, before);
  if (stale.length > 0) return stale;
  const repins = after.map(({ path }, index) => ({
    from: before[index] ?? { path, digest: '' },
    to: { path, digest: digestOf(readFileSync(join(root, path))) },
  }));
  const failures = [file, MIRROR]
    .map((target) => rewritePins(root, target, repins))
    .filter((failure) => failure !== undefined);
  for (const { from, to } of repins)
    if (failures.length === 0 && from.digest !== to.digest)
      process.stdout.write(
        `[reorg] reviewed digest ${from.path} ${from.digest} -> ${to.path} ${to.digest}\n`
      );
  return failures;
}
