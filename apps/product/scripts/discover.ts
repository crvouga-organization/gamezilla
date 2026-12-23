// @io-wall-ok filesystem
import { join, sep } from 'node:path';

const TEST_GLOB = new Bun.Glob('**/*.test.{ts,tsx}');

const PBT_MARKERS = [
  "from 'fast-check'",
  'from "fast-check"',
  "from '@platform/property-shared'",
  'from "@platform/property-shared"',
  'assertProperty(',
] as const;

export async function discoverPbtTests(repoRoot: string): Promise<string[]> {
  const files: string[] = [];
  for (const base of ['platform', 'product'] as const) {
    for await (const scanned of TEST_GLOB.scan({
      cwd: join(repoRoot, base),
      onlyFiles: true,
    })) {
      const rel = scanned.split(sep).join('/');
      if (
        rel.includes('/tests/harness/') ||
        /\.contract\.test\.tsx?$/.test(rel)
      ) {
        continue;
      }
      const abs = join(repoRoot, base, rel);
      const text = await Bun.file(abs).text();
      if (PBT_MARKERS.some((m) => text.includes(m))) {
        files.push(`${base}/${rel}`);
      }
    }
  }
  return files.sort();
}

export async function discoverSeededTests(repoRoot: string): Promise<string[]> {
  const tests = new Bun.Glob('{platform,product}/*/tests/**/*.test.{ts,tsx}');
  const files: string[] = [];
  for await (const file of tests.scan({ cwd: repoRoot, onlyFiles: true })) {
    const source = await Bun.file(join(repoRoot, file)).text();
    if (source.includes('HARNESS_SEED')) files.push(file.split(sep).join('/'));
  }
  return files.sort();
}
