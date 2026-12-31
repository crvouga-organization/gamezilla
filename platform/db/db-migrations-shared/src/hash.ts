import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { present } from '@platform/assert-shared/present';
import type { Manifest, ManifestEntry, MigrationFile } from './types';

export function sha256Hex(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

export function migrationHash(contents: string): string {
  return sha256Hex(contents);
}

function canonicalEntryLine(entry: ManifestEntry): string {
  return `${entry.version} ${entry.filename} ${entry.hash}`;
}

function manifestDigestOf(entries: readonly ManifestEntry[]): string {
  const body = entries.map(canonicalEntryLine).join('\n');
  return sha256Hex(body.length > 0 ? `${body}\n` : '');
}

export function buildManifest(files: readonly MigrationFile[]): Manifest {
  const entries: ManifestEntry[] = files.map((file) => ({
    version: file.version,
    filename: file.filename,
    hash: migrationHash(file.contents),
  }));
  entries.sort((a, b) =>
    a.version < b.version ? -1 : a.version > b.version ? 1 : 0
  );
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.version)) {
      throw new Error(
        `db-migrations: duplicate migration version ${entry.version}`
      );
    }
    seen.add(entry.version);
  }
  return { version: 1, entries, digest: manifestDigestOf(entries) };
}

export function serializeManifest(manifest: Manifest): string {
  const lines = [
    '# db-migrations manifest v1',
    ...manifest.entries.map(canonicalEntryLine),
    `digest ${manifest.digest}`,
  ];
  return `${lines.join('\n')}\n`;
}

const HEX64 = /^[0-9a-f]{64}$/;

function parseManifestEntry(line: string): ManifestEntry {
  const parts = line.split(' ');
  if (parts.length !== 3) {
    throw new Error(`db-migrations: malformed manifest line: ${line}`);
  }
  const version = present(parts[0], 'manifest version');
  const filename = present(parts[1], 'manifest filename');
  const hash = present(parts[2], 'manifest hash');
  if (!/^\d{14}$/.test(version)) {
    throw new Error(
      `db-migrations: manifest version is not a 14-digit timestamp: ${version}`
    );
  }
  if (!HEX64.test(hash)) {
    throw new Error(
      `db-migrations: manifest hash is not SHA-256 hex for ${filename}`
    );
  }
  if (!filename.startsWith(`${version}_`)) {
    throw new Error(
      `db-migrations: manifest filename does not start with its version: ${line}`
    );
  }
  return { version, filename, hash };
}

export function parseManifest(text: string): Manifest {
  const lines = text.split('\n').filter((line) => line !== '');
  if (present(lines[0], 'manifest header') !== '# db-migrations manifest v1') {
    throw new Error(
      'db-migrations: manifest header must be "# db-migrations manifest v1"'
    );
  }
  const digestMatch = /^digest ([0-9a-f]{64})$/.exec(
    present(lines.at(-1), 'digest line')
  );
  if (digestMatch === null) {
    throw new Error('db-migrations: manifest must end with a digest line');
  }
  const entries: ManifestEntry[] = [];
  for (const line of lines.slice(1, -1)) {
    const entry = parseManifestEntry(line);
    const previous = entries.at(-1);
    if (previous !== undefined && entry.version <= previous.version) {
      throw new Error(
        'db-migrations: manifest entries must be in strictly increasing version order'
      );
    }
    entries.push(entry);
  }
  const digest = present(digestMatch[1], 'manifest digest');
  if (digest !== manifestDigestOf(entries)) {
    throw new Error(
      'db-migrations: manifest digest mismatch — the manifest was edited without regenerating it'
    );
  }
  return { version: 1, entries, digest };
}

export type ManifestVerification =
  | { readonly ok: true }
  | { readonly ok: false; readonly problems: readonly string[] };

function checkFileAgainstManifest(
  file: MigrationFile,
  expected: Map<string, ManifestEntry>,
  problems: string[]
): void {
  const entry = expected.get(file.filename);
  if (entry === undefined) {
    problems.push(
      `migration file ${file.filename} is not listed in the manifest`
    );
    return;
  }
  if (entry.version !== file.version) {
    problems.push(
      `manifest version for ${file.filename} is ${entry.version}, file parses as ${file.version}`
    );
  }
  if (entry.hash !== migrationHash(file.contents)) {
    problems.push(
      `migration ${file.filename} does not match its manifest hash — applied files must not be edited`
    );
  }
}

export function verifyManifest(
  files: readonly MigrationFile[],
  manifest: Manifest
): ManifestVerification {
  const problems: string[] = [];
  const expected = new Map<string, ManifestEntry>();
  for (const entry of manifest.entries) expected.set(entry.filename, entry);
  const seen = new Set<string>();
  for (const file of files) {
    seen.add(file.filename);
    checkFileAgainstManifest(file, expected, problems);
  }
  for (const entry of manifest.entries) {
    if (!seen.has(entry.filename)) {
      problems.push(`manifest entry ${entry.filename} has no file on disk`);
    }
  }
  if (manifest.digest !== manifestDigestOf(manifest.entries)) {
    problems.push('manifest digest does not match its entries');
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true };
}
