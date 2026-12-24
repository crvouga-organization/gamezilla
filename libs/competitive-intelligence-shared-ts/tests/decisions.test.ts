import { expect, test } from 'bun:test';
import { decisionFor, decisionProblems, gapRows } from '../src/decisions';
import { knowledgeProblems } from '../src/knowledge-checks';
import type { Decision, Knowledge } from '../src/knowledge-model';
import { overviewPages } from '../src/overview-pages';
import { decision, knowledge } from './fixtures';

const REASON = 'Players ask for help here more than anywhere else.';

function found(decisions: readonly Decision[], over: Partial<Knowledge> = {}) {
  return decisionProblems(
    knowledge({ ...over, decisions: { decisions: [...decisions] } })
  );
}

test('a gap without a decision is a problem that validation reports', () => {
  expect(found([])).toEqual([
    'decisions: hints/gomoku is missing and nobody decided what to do about it',
  ]);
  const whole = knowledgeProblems(knowledge({ decisions: { decisions: [] } }), {
    exists: () => true,
    digest: () => 'a'.repeat(64),
    imageFiles: [],
    knowledgeBytes: 1,
  });
  expect(whole.join('\n')).toContain('nobody decided');
  expect(found([decision()])).toEqual([]);
});

test('a decision for another game does not cover the gap', () => {
  expect(found([decision({ game: null })])).toEqual([
    'decisions: hints/gomoku is missing and nobody decided what to do about it',
    'decisions: hints is not a gap, so remove its decision',
  ]);
});

test('a gap is decided once, and a closed gap keeps no decision', () => {
  expect(found([decision(), decision()])).toEqual([
    'decisions: duplicate hints/gomoku',
  ]);
  const [capability] = knowledge().ours.capabilities;
  if (capability === undefined) throw new Error('the fixture has a capability');
  const closed = {
    ours: {
      ...knowledge().ours,
      capabilities: [
        {
          ...capability,
          status: 'present' as const,
          quality: { rating: 5, reason: REASON },
          proof: [{ kind: 'source' as const, path: 'product/play/hints.ts' }],
        },
      ],
    },
  };
  expect(found([decision()], closed)).toEqual([
    'decisions: hints/gomoku is not a gap, so remove its decision',
  ]);
});

test('leaving a gap says when to look again, and a fix names its pull request', () => {
  expect(found([decision({ choice: 'leave', revisit: null })])).toEqual([
    'decisions: hints/gomoku is left without saying when to look again',
  ]);
  expect(found([decision({ choice: 'fixed', pullRequests: [] })])).toEqual([
    'decisions: hints/gomoku is fixed without naming a pull request',
  ]);
  expect(found([decision({ choice: 'leave', revisit: REASON })])).toEqual([]);
  expect(found([decision({ choice: 'fixed', pullRequests: [12] })])).toEqual(
    []
  );
});

test('every gap finds its own decision, and the page lists the reason', () => {
  const base = knowledge({
    decisions: { decisions: [decision({ reason: REASON, pullRequests: [7] })] },
  });
  expect(gapRows(base).map((row) => decisionFor(base, row)?.reason)).toEqual([
    REASON,
  ]);
  const page = overviewPages(base).find((entry) =>
    entry.path.endsWith('DECISIONS.md')
  );
  expect(page?.text).toContain(REASON);
  expect(page?.text).toContain('| #7 |');
});
