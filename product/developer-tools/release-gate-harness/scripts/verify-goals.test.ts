import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { KnownBug } from '../goal/goal-manifest';
import { validateGoalGate, validateRegister } from '../goal/goal-manifest';
import { KNOWN_BUGS_DIR, readKnownBugs } from '../goal/known-bugs';
import { writeWorkspaceRoot } from './workspace-root-fixture';

describe('readKnownBugs', () => {
  test('each file is one bug and its name is the id', () => {
    const root = mkdtempSync(join(tmpdir(), 'known-bugs-'));
    writeWorkspaceRoot(root);
    const dir = join(root, KNOWN_BUGS_DIR);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'bug-2.json'),
      JSON.stringify({ summary: 'y', regressionTest: 'b.test.ts' })
    );
    writeFileSync(join(dir, 'bug-1.json'), JSON.stringify({ summary: 'x' }));
    writeFileSync(join(dir, 'notes.md'), 'not a bug');
    expect(readKnownBugs(root)).toEqual([
      { id: 'bug-1', summary: 'x', regressionTest: '' },
      { id: 'bug-2', summary: 'y', regressionTest: 'b.test.ts' },
    ]);
  });
});

test('a recorded counterexample is a known bug without an entry of its own', () => {
  const root = mkdtempSync(join(tmpdir(), 'known-bugs-'));
  const dice = 'product/game-catalog/arcade-scenarios-harness';
  const regressions = `${dice}/regressions`;
  writeWorkspaceRoot(root, [dice]);
  mkdirSync(join(root, KNOWN_BUGS_DIR), { recursive: true });
  mkdirSync(join(root, regressions), { recursive: true });
  const body = JSON.stringify(
    { id: 'seven-was-thrown', summary: 'a die showed a seven', replay: {} },
    null,
    2
  );
  writeFileSync(join(root, regressions, 'seven-was-thrown.json'), body);
  const knownBugs = readKnownBugs(root);
  expect(knownBugs).toEqual([
    {
      id: 'seven-was-thrown',
      summary: 'a die showed a seven',
      regressionTest: `${regressions}/seven-was-thrown.json`,
    },
  ]);
  expect(validateRegister({ knownBugs, read: () => body })).toEqual([]);
});

describe('validateGoalGate', () => {
  const files = (body: string | null) => ({
    owns: () => true,
    read: () => body,
  });
  const gate = (bug: KnownBug, body: string | null) =>
    validateGoalGate({
      knownBugs: [bug],
      proofFiles: files(body),
    }).join('\n');

  test('a missing regression test is reported', () => {
    expect(
      gate({ id: 'bug-1', summary: 'x', regressionTest: 'a.test.ts' }, null)
    ).toContain('known-bugs:bug-1: regression test not found: a.test.ts');
  });

  test('the test must carry `regression: <id>`', () => {
    const bug = { id: 'bug-1', summary: 'x', regressionTest: 'a.test.ts' };
    expect(gate(bug, "test('x', () => {});")).toContain(
      'does not contain marker "regression: bug-1"'
    );
    expect(gate(bug, '// regression: bug-1\ntest(...)')).not.toContain(
      'known-bugs'
    );
  });

  test('a feature must tag the pinned scenario `@regression:<id>`', () => {
    const bug = { id: 'bug-1', summary: 'x', regressionTest: 'a.feature' };
    expect(gate(bug, 'Feature: x\n  # regression: bug-1\n')).toContain(
      'does not contain marker "@regression:bug-1"'
    );
    expect(
      gate(bug, 'Feature: x\n  @regression:bug-1\n  Scenario: y\n')
    ).not.toContain('known-bugs');
  });

  test('a property test is not a regression guard', () => {
    expect(
      gate(
        { id: 'bug-1', summary: 'x', regressionTest: 'a.property.test.ts' },
        '// regression: bug-1'
      )
    ).toContain('is a property test');
  });

  test('a non-test file is not a regression guard', () => {
    expect(
      gate(
        { id: 'bug-1', summary: 'x', regressionTest: 'src/a.ts' },
        '// regression: bug-1'
      )
    ).toContain('regressionTest must be a *.test.ts(x) or *.feature file');
  });

  test('an empty bug list is guarded', () => {
    expect(validateGoalGate({ knownBugs: [], proofFiles: files('') })).toEqual(
      []
    );
  });
});

describe('validateRegister', () => {
  const bug = (id: string, regressionTest: string): KnownBug => ({
    id,
    summary: 'what broke',
    regressionTest,
  });

  // regression: known-bug-proof-in-renamed-package
  test('a proof left behind in a package that no longer exists is reported missing', () => {
    const moved =
      'product/play/chess-root-server/tests/puzzle-load-job.test.ts';
    expect(
      validateRegister({
        knownBugs: [
          bug(
            'deploy-empty-chess-puzzle-catalog',
            'product/play/chess-server/tests/puzzle-load-job.test.ts'
          ),
        ],
        read: (path) =>
          path === moved
            ? '// regression: deploy-empty-chess-puzzle-catalog'
            : null,
      })
    ).toEqual([
      'known-bugs:deploy-empty-chess-puzzle-catalog: regression test not found: product/play/chess-server/tests/puzzle-load-job.test.ts',
    ]);
  });

  test('every proof is verified once, inside a package or outside the tiers', () => {
    const proofs = new Map([
      ['platform/db/a/tests/a.test.ts', '// regression: marked'],
      ['platform/db/a/tests/b.test.ts', 'no marker'],
      ['product/games/chess/specs/play.feature', '@regression:tagged'],
      ['vendor/upstream/tests/c.test.ts', 'no marker'],
    ]);
    expect(
      validateRegister({
        knownBugs: [
          bug('marked', 'platform/db/a/tests/a.test.ts'),
          bug('unmarked', 'platform/db/a/tests/b.test.ts'),
          bug('tagged', 'product/games/chess/specs/play.feature'),
          bug('vendored', 'vendor/upstream/tests/c.test.ts'),
        ],
        read: (path) => proofs.get(path) ?? null,
      })
    ).toEqual([
      'known-bugs:vendored: vendor/upstream/tests/c.test.ts does not contain marker "regression: vendored"',
      'known-bugs:unmarked: platform/db/a/tests/b.test.ts does not contain marker "regression: unmarked"',
    ]);
  });
});

test('a recorded counterexample counts as proof only for the defect it names', () => {
  const regressionTest =
    'product/play/games/regressions/board-lost-on-replay.json';
  const problems = (id: string) =>
    validateRegister({
      knownBugs: [{ id, summary: 'what broke', regressionTest }],
      read: () => '{\n  "id": "board-lost-on-replay",\n  "replay": {}\n}\n',
    });
  expect(problems('board-lost-on-replay')).toEqual([]);
  expect(problems('another-defect')).toEqual([
    `known-bugs:another-defect: ${regressionTest} does not contain marker ""id": "another-defect""`,
  ]);
});
