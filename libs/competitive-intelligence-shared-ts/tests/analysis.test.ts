import { expect, test } from 'bun:test';
import { compareFeatures, rankOpportunities } from '../src/comparison';
import {
  landscape,
  mergeCandidates,
  parseStoreResults,
} from '../src/discovery';
import {
  capturesDue,
  movedProofs,
  researchGaps,
  staleObservations,
} from '../src/freshness';
import { issueMarker, planIssues } from '../src/issue-plan';
import { answer } from '../src/knowledge-query';
import {
  competitor,
  evidence,
  feature,
  knowledge,
  observation,
  opportunity,
} from './fixtures';

const base = knowledge();

function verdict(
  status: 'present' | 'partial' | 'absent' | 'not-audited',
  rating: number | null
): string | undefined {
  const [capability] = base.ours.capabilities;
  if (capability === undefined) throw new Error('fixture has a capability');
  return compareFeatures(
    knowledge({
      ours: {
        ...base.ours,
        capabilities: [
          {
            ...capability,
            status,
            quality:
              rating === null
                ? null
                : { rating, reason: 'A reason long enough to be valid.' },
          },
        ],
      },
    })
  ).find((row) => row.game === 'gomoku')?.verdict;
}

test('a comparison tells missing, incomplete, behind, level and ahead apart', () => {
  expect(verdict('absent', null)).toBe('missing');
  expect(verdict('partial', 3)).toBe('incomplete');
  expect(verdict('present', 3)).toBe('behind');
  expect(verdict('present', 4)).toBe('level');
  expect(verdict('present', 5)).toBe('ahead');
  expect(verdict('present', null)).toBe('unrated');
  expect(verdict('not-audited', null)).toBe('unknown');
});

test('priority rises with impact and confidence and falls with effort', () => {
  const ranked = rankOpportunities(
    knowledge({
      opportunities: {
        opportunities: [
          opportunity({ id: 'costly', effort: 5 }),
          opportunity({ id: 'cheap', effort: 1 }),
        ],
      },
    })
  );
  expect(ranked.map((row) => [row.opportunity.id, row.priority])).toEqual([
    ['cheap', 20],
    ['costly', 4],
  ]);
});

test('an opportunity becomes one issue and never a second one', () => {
  const planned = planIssues(
    knowledge({ opportunities: { opportunities: [opportunity()] } }),
    []
  );
  expect(planned.create.map((issue) => issue.id)).toEqual(['add-hints']);
  expect(planned.create[0]?.body).toContain(issueMarker('add-hints'));
  const again = planIssues(
    knowledge({ opportunities: { opportunities: [opportunity()] } }),
    [{ number: 7, state: 'closed', body: planned.create[0]?.body ?? '' }]
  );
  expect(again.create).toEqual([]);
  expect(again.held).toEqual([
    { id: 'add-hints', reason: 'issue #7 is closed' },
  ]);
});

test('weak, declined and surplus opportunities are held with a reason', () => {
  const plan = planIssues(
    knowledge({
      opportunities: {
        opportunities: [
          opportunity({ id: 'a' }),
          opportunity({ id: 'b' }),
          opportunity({ id: 'c' }),
          opportunity({ id: 'declined', status: 'declined' }),
          opportunity({ id: 'unsupported', evidence: ['rival.unknown'] }),
          opportunity({ id: 'weak', confidence: 2 }),
        ],
      },
    }),
    []
  );
  expect(plan.create.map((issue) => issue.id)).toEqual(['a', 'b']);
  expect(plan.held.map((entry) => entry.id).sort()).toEqual([
    'c',
    'declined',
    'unsupported',
    'weak',
  ]);
});

const found = parseStoreResults(
  {
    results: [
      {
        trackName: 'Fine Chess!',
        trackViewUrl: 'https://store.example/app/1?uo=4',
        userRatingCount: 5000,
        averageUserRating: 4.66,
        primaryGenreName: 'Games',
      },
      {
        trackName: 'Chess Timer',
        trackViewUrl: 'https://store.example/app/2',
        userRatingCount: 9000,
        primaryGenreName: 'Utilities',
      },
      {
        trackName: 'Tiny Chess',
        trackViewUrl: 'https://store.example/app/3',
        userRatingCount: 10,
        primaryGenreName: 'Games',
      },
    ],
  },
  'gomoku',
  '2026-01-01'
);

test('discovery keeps popular games and keeps decisions made before', () => {
  const first = mergeCandidates([], found, 1000);
  expect(first.map((entry) => entry.id)).toEqual(['fine-chess']);
  const decided = first.map((entry) => ({
    ...entry,
    decision: 'declined' as const,
    reason: 'Not a rival after review.',
  }));
  expect(mergeCandidates(decided, found, 1000)).toEqual(decided);
  expect(parseStoreResults({ error: 'busy' }, 'gomoku', '2026-01-01')).toEqual(
    []
  );
});

test('the landscape lists undecided rivals of each game', () => {
  const [gomoku] = landscape(knowledge({ candidates: { candidates: found } }));
  expect(gomoku?.studied).toBe(1);
  expect(gomoku?.undecided[0]?.id).toBe('fine-chess');
});

test('a new game or feature shows up as a research gap', () => {
  const taxonomy = {
    ...base.taxonomy,
    features: [feature(), feature({ id: 'rewind' })],
  };
  const gaps = researchGaps(knowledge({ taxonomy }), ['gomoku', 'go']);
  expect(gaps.map((gap) => `${gap.kind} ${gap.subject}`)).toEqual([
    'game-not-in-taxonomy go',
    'rival-features-open rival',
    'rival-needs-flow rival',
    'journey-unseen-in-ours first-game',
    'journey-needs-rivals first-game',
    'screen-unseen-in-ours live-game',
    'feature-unobserved rewind',
    'feature-unaudited rewind',
  ]);
  const deserted = knowledge({ competitors: [] });
  expect(researchGaps(deserted, ['gomoku'])[0]?.kind).toBe('game-needs-rivals');
});

test('records become due by volatility and only repeatable captures replay', () => {
  expect(staleObservations(base, '2026-01-11')).toEqual([]);
  expect(staleObservations(base, '2027-01-11').map((row) => row.id)).toEqual([
    'rival.hints.gomoku',
  ]);
  const manual = knowledge({
    competitors: [
      competitor({
        evidence: [
          evidence(),
          evidence({ id: 'rival.manual', manifestStep: null }),
        ],
        observations: [
          observation({ evidence: ['rival.play.board', 'rival.manual'] }),
        ],
      }),
    ],
  });
  expect([...capturesDue(manual, '2027-01-11')]).toEqual(['rival.play.board']);
});

test('an answer is limited to the feature and game that were asked for', () => {
  const lines = answer(base, { feature: 'hints', game: 'gomoku' }).join('\n');
  expect(lines).toContain('rival.hints.gomoku');
  expect(answer(base, { text: 'no such words at all' })).toEqual([]);
});

test('an audit whose source file moved asks for another look', () => {
  const [capability] = base.ours.capabilities;
  if (capability === undefined) throw new Error('fixture has a capability');
  const moved = knowledge({
    ours: {
      ...base.ours,
      capabilities: [
        {
          ...capability,
          proof: [
            { kind: 'source', path: 'product/play/gone.ts' },
            { kind: 'source', path: 'product/play/kept.ts' },
          ],
        },
      ],
    },
  });
  const found = movedProofs(moved, (path) => path === 'product/play/kept.ts');
  expect(found).toHaveLength(1);
  expect(found[0]?.detail).toContain('product/play/gone.ts');
});
