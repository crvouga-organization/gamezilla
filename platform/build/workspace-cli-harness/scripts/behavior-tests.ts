const HARNESS_DIR = 'tests/harness/';
const TEST_TS = '.test.ts';
const TEST_TSX = '.test.tsx';
const FIXTURE_APP_DIR = /^example-/;
const EXAMPLE_APP = 'example-app';

function testSuffixLength(file: string): number {
  if (file.endsWith(TEST_TSX)) return TEST_TSX.length;
  if (file.endsWith(TEST_TS)) return TEST_TS.length;
  return 0;
}

function hasHarnessDirectory(file: string, lastSlash: number): boolean {
  const markerLength = HARNESS_DIR.length;
  const lastMarkerStart = lastSlash - markerLength + 1;
  for (let at = 0; at <= lastMarkerStart; at++) {
    if (at !== 0 && file[at - 1] !== '/') continue;
    if (!file.startsWith(HARNESS_DIR, at)) continue;
    // `(.+\/)?` cannot consume a remainder that is only `/` plus the file name.
    if (lastSlash !== at + markerLength) return true;
  }
  return false;
}

function isHarnessTest(file: string): boolean {
  const suffixLength = testSuffixLength(file);
  if (suffixLength === 0) return false;
  const lastSlash = file.lastIndexOf('/');
  if (lastSlash < 0) return false;
  if (file.length - lastSlash - 1 <= suffixLength) return false;
  return hasHarnessDirectory(file, lastSlash);
}

function directories(files: readonly string[]): readonly string[] {
  const out = new Set<string>();
  for (const file of files) {
    const parts = file.split('/');
    for (let depth = 1; depth < parts.length; depth++) {
      out.add(parts.slice(0, depth).join('/'));
    }
  }
  return [...out].sort();
}

function baseName(dir: string): string {
  return dir.slice(dir.lastIndexOf('/') + 1);
}

export function behaviorTestViolations(input: {
  readonly files: readonly string[];
}): readonly string[] {
  const files = input.files.filter((file) => !file.startsWith('node_modules/'));
  const out: string[] = [];
  const harnessTests = files.filter((file) => isHarnessTest(file));
  if (harnessTests.length > 0) {
    out.push(
      `test files under tests/harness/ — a behavior test is a scenario or Quint model in its context's specs folder, bound through the harness; tests/harness/ holds only support/:\n    ${harnessTests.join('\n    ')}`
    );
  }
  const fixtureApps = directories(files).filter((dir) =>
    FIXTURE_APP_DIR.test(baseName(dir))
  );
  const forks = fixtureApps.filter((dir) => baseName(dir) !== EXAMPLE_APP);
  if (forks.length > 0) {
    out.push(
      `fixture apps other than example-app — grow the one kitchen-sink example-app instead of adding another:\n    ${forks.join('\n    ')}`
    );
  }
  const exampleApps = fixtureApps.filter(
    (dir) => baseName(dir) === EXAMPLE_APP
  );
  if (exampleApps.length > 1) {
    out.push(
      `more than one example-app — a package has exactly one fixture app:\n    ${exampleApps.join('\n    ')}`
    );
  }
  return out;
}

const TEST_FILE = /\.test\.tsx?$/;
const MODEL_REPLAY = /(^|\/)tests\/quint\//;
const RANDOM_WALK = /\.explore\(|\brandomActions\(/;

export function randomWalkViolations(
  files: readonly { readonly path: string; readonly text: string }[]
): readonly string[] {
  return files
    .filter(
      (file) =>
        TEST_FILE.test(file.path) &&
        !MODEL_REPLAY.test(file.path) &&
        RANDOM_WALK.test(file.text)
    )
    .map(
      (file) =>
        `${file.path}: use the registered scenario target for exploration and keep model replays in tests/quint/`
    );
}
