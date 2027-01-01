// @io-wall-ok filesystem process
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import { jsonArrayField, jsonField, requiredString } from './json-fields';
import { writeHostKey } from './package-hosts';
import { repositoryWorkspace } from './workspace-model';

type Tool = 'swiftpm' | 'xcode';
type FileLines = {
  readonly path: string;
  readonly coveredLines: number;
  readonly executableLines: number;
};

const REPORT = '.cache/swift-coverage.json';

function entries(value: unknown, field: string): readonly unknown[] {
  const items = jsonArrayField(value, field);
  if (!items) throw new Error('Missing Swift coverage array: ' + field);
  return items;
}

function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid Swift coverage count');
  return value;
}

function fileLines(
  path: string,
  covered: unknown,
  executable: unknown
): FileLines {
  const coveredLines = count(covered);
  const executableLines = count(executable);
  if (coveredLines > executableLines)
    throw new Error('Swift coverage exceeds executable lines in ' + path);
  return { path, coveredLines, executableLines };
}

function summarize(files: readonly FileLines[]) {
  const paths = new Set<string>();
  let coveredLines = 0;
  let executableLines = 0;
  for (const file of files) {
    if (paths.has(file.path))
      throw new Error('Duplicate Swift coverage for ' + file.path);
    paths.add(file.path);
    coveredLines += file.coveredLines;
    executableLines += file.executableLines;
  }
  if (!coveredLines) throw new Error('No Swift production lines executed');
  return { coveredLines, executableLines, files };
}

function ownedSource(path: string, sources = 'src'): boolean {
  return (
    path.startsWith(sources + '/') &&
    path.endsWith('.swift') &&
    !path.endsWith('.generated.swift')
  );
}

export function swiftCoverage(
  dir: string,
  tool: Tool,
  text: string,
  sources = 'src'
) {
  const report: unknown = JSON.parse(text);
  const groups =
    tool === 'swiftpm'
      ? entries(report, 'data')
      : entries(report, 'targets').filter((target) =>
          requiredString(target, 'name').endsWith('.app')
        );
  const files: FileLines[] = [];
  for (const group of groups) {
    for (const file of entries(group, 'files')) {
      const source = requiredString(
        file,
        tool === 'swiftpm' ? 'filename' : 'path'
      );
      const path = slashPath(relative(dir, resolve(dir, source)));
      if (!ownedSource(path, sources)) continue;
      if (tool === 'swiftpm') {
        const lines = jsonField(jsonField(file, 'summary'), 'lines');
        files.push(
          fileLines(
            path,
            jsonField(lines, 'covered'),
            jsonField(lines, 'count')
          )
        );
      } else {
        files.push(
          fileLines(
            path,
            jsonField(file, 'coveredLines'),
            jsonField(file, 'executableLines')
          )
        );
      }
    }
  }
  return summarize(files);
}

export function recordSwiftCoverage(
  tool: Tool,
  text: string,
  tests: number
): void {
  const dir = process.cwd();
  const coverage = swiftCoverage(dir, tool, text);
  mkdirSync('.cache', { recursive: true });
  writeFileSync(REPORT, JSON.stringify({ tests, ...coverage }) + '\n');
  process.stdout.write(
    `[swift] ${tests} tests, ${coverage.coveredLines}/${coverage.executableLines} production lines\n`
  );
}

function packageReport(dir: string, name: string) {
  const data: unknown = JSON.parse(readFileSync(join(dir, REPORT), 'utf8'));
  const tests = count(jsonField(data, 'tests'));
  if (!tests) throw new Error('No Swift tests ran in ' + name);
  const files = entries(data, 'files').map((file) => {
    const path = requiredString(file, 'path');
    if (
      !ownedSource(path) ||
      slashPath(relative(dir, resolve(dir, path))) !== path
    )
      throw new Error('Invalid Swift coverage path: ' + path);
    return fileLines(
      path,
      jsonField(file, 'coveredLines'),
      jsonField(file, 'executableLines')
    );
  });
  return { name, tests, ...summarize(files) };
}

function main(): void {
  if (process.argv[2] === '--xcode') {
    const [, , , input, sources] = process.argv;
    if (!input || !sources)
      throw new Error('Expected --xcode <xccov.json> <source directory>');
    const report = swiftCoverage(
      process.cwd(),
      'xcode',
      readFileSync(input, 'utf8'),
      sources
    );
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return;
  }
  const root = join(import.meta.dirname, '../../../..');
  const packages = repositoryWorkspace(root).packages.filter(
    (pkg) => pkg.raw['language'] === 'swift'
  );
  if (!packages.length) throw new Error('No Swift packages found');
  if (process.argv[2] === '--prepare') {
    writeHostKey(root);
    rmSync(join(root, REPORT), { force: true });
    for (const pkg of packages)
      rmSync(join(root, pkg.dir, REPORT), { force: true });
  } else {
    const reports = packages.map((pkg) =>
      packageReport(join(root, pkg.dir), pkg.name)
    );
    mkdirSync(join(root, '.cache'), { recursive: true });
    writeFileSync(join(root, REPORT), JSON.stringify(reports, null, 2) + '\n');
    for (const row of reports) {
      const percent = ((100 * row.coveredLines) / row.executableLines).toFixed(
        1
      );
      process.stdout.write(
        `- ${row.name} passed ${row.tests} tests and covered ${row.coveredLines}/${row.executableLines} production lines (${percent}%)\n`
      );
    }
  }
}

if (import.meta.main) main();
