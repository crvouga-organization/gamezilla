import { expect, test } from 'bun:test';
import { researchGaps } from '../src/freshness';
import { featureCoverage } from '../src/knowledge-query';
import { overviewPages } from '../src/overview-pages';
import { competitor, feature, knowledge, observation } from './fixtures';

const DETAIL = 'A detail that is long enough to be valid.';
const taxonomy = {
  ...knowledge().taxonomy,
  features: [
    feature(),
    feature({ id: 'undo' }),
    feature({ id: 'sound' }),
    feature({ id: 'elsewhere', games: ['other'] }),
  ],
};
const partly = competitor({
  observations: [observation()],
  gaps: [
    {
      id: 'rival.gap.app',
      subject: DETAIL,
      reason: 'native-app-only',
      detail: DETAIL,
      features: ['undo', 'hints'],
      recordedAt: '2026-01-10',
    },
  ],
});

test('a feature is observed, explained by a gap, or still open', () => {
  const coverage = featureCoverage(taxonomy, partly);
  expect(coverage).toMatchObject({ applicable: 3, observed: 1, explained: 1 });
  expect(coverage.open.map((entry) => entry.id)).toEqual(['sound']);
});

test('status names each rival with open features', () => {
  const found = researchGaps(
    knowledge({ taxonomy, competitors: [partly] }),
    []
  ).filter((gap) => gap.kind === 'rival-features-open');
  expect(found.map((gap) => gap.subject)).toEqual(['rival']);
  expect(found[0]?.detail).toStartWith('1 features');
});

test('a game without rivals still gets a clean page', () => {
  const pages = overviewPages(knowledge({ competitors: [] }));
  const game = pages.find((page) => page.path.includes('games/'));
  expect(game?.text).toContain('rivals: none large enough yet');
  expect(pages.filter((page) => /[ \t]$/m.test(page.text))).toEqual([]);
});
