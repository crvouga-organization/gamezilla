import { expect, test } from 'bun:test';
import { brokenLinks } from '../src/document-links';
import {
  manifestProblems,
  orphanedCaptures,
} from '../src/exploration-manifest';
import { knowledgeProblems } from '../src/knowledge-checks';
import type { Knowledge } from '../src/knowledge-model';
import { overviewPages } from '../src/overview-pages';
import { recordPages } from '../src/record-pages';
import {
  crawlDelayMs,
  robotsAllows,
  VISITOR_AGENTS,
} from '../src/robots-policy';
import { sensitiveKinds } from '../src/sensitive-text';
import {
  competitor,
  evidence,
  knowledge,
  manifest,
  observation,
  opportunity,
} from './fixtures';

function problems(over: Partial<Knowledge>, bytes = 1): string {
  return knowledgeProblems(knowledge(over), {
    exists: (path) => !path.includes('missing'),
    digest: () => 'a'.repeat(64),
    imageFiles: [],
    knowledgeBytes: bytes,
  }).join('\n');
}

const rival = (over: Parameters<typeof competitor>[0]): Partial<Knowledge> => ({
  competitors: [competitor(over)],
});

test('a sound knowledge base has no problems', () => {
  expect(problems({})).toBe('');
});

test('unsupported and overstated claims are rejected', () => {
  const cases: readonly (readonly [
    Parameters<typeof observation>[0],
    string,
  ])[] = [
    [{ evidence: [] }, 'without evidence'],
    [{ evidence: ['rival.nowhere'] }, 'rival.nowhere'],
    [{ kind: 'claim' }, 'a claim is documented or reported'],
    [{ verification: 'reported' }, 'a fact needs direct evidence'],
    [{ availability: 'not-observed' }, 'not observed'],
    [{ feature: 'unknown', id: 'rival.unknown.gomoku' }, 'unknown'],
    [{ id: 'rival.other' }, 'expected id rival.hints.gomoku'],
  ];
  for (const [over, expected] of cases)
    expect(problems(rival({ observations: [observation(over)] }))).toContain(
      expected
    );
});

test('documents alone neither verify a fact nor rate its quality', () => {
  const found = problems(
    rival({ evidence: [evidence({ method: 'public-document', image: null })] })
  );
  expect(found).toContain('verified by documents alone');
  expect(found).toContain('rates quality without a direct observation');
});

test('duplicate records, lost images and changed images are rejected', () => {
  expect(
    problems(rival({ observations: [observation(), observation()] }))
  ).toContain('duplicate');
  const image = (path: string, sha256: string): string =>
    problems(
      rival({
        evidence: [
          evidence({
            image: { path, sha256, dhash: null },
          }),
        ],
      })
    );
  expect(
    image('docs/competitive-intelligence/images/missing.webp', 'a'.repeat(64))
  ).toContain('is missing');
  expect(
    image('docs/competitive-intelligence/images/board.webp', 'b'.repeat(64))
  ).toContain('differs from its recorded digest');
});

test('opportunities must cite records that exist', () => {
  expect(
    problems({
      opportunities: {
        opportunities: [opportunity({ evidence: ['rival.invented'] })],
      },
    })
  ).toContain('rival.invented');
});

test('a rival needs an audience, or a recorded reason to be kept', () => {
  const audience = { ...competitor().audience, storeRatings: 3 };
  expect(problems(rival({ audience }))).toContain('too small an audience');
  expect(problems(rival({ audience: { ...audience, siteRank: 900 } }))).toBe(
    ''
  );
  const exception = 'The most used product of a game nobody serves well.';
  expect(problems(rival({ audience: { ...audience, exception } }))).toBe('');
});

test('repository growth is limited', () => {
  expect(problems({}, 5000)).toContain('knowledge totals 5000 bytes');
});

test('personal and secret text is recognised', () => {
  expect(sensitiveKinds('write to someone@example.org')).toEqual([
    'email address',
  ]);
  expect(sensitiveKinds('https://a.example/?token=abcdef')).toEqual([
    'credential in a URL',
  ]);
  expect(sensitiveKinds('https://a.example/user/somebody')).toEqual([
    'link to a personal page',
  ]);
  expect(
    sensitiveKinds('Rated 4.8 by 1,000,000 players in 2026-01-10')
  ).toEqual([]);
});

test('robots rules follow the most specific match and named agents', () => {
  const at = (path: string): string => `https://rival.example${path}`;
  const rules = [
    'User-agent: *',
    'Disallow: /play',
    'Allow: /play/public$',
    'Crawl-delay: 3',
    '',
    'User-agent: ClaudeBot',
    'User-agent: other',
    'Disallow: /private',
  ].join('\n');
  expect(robotsAllows(rules, at('/private/1'))).toBe(false);
  expect(robotsAllows(rules, at('/play'))).toBe(true);
  const general = rules.split('\n').slice(0, 4).join('\n');
  expect(robotsAllows(general, at('/play/now'))).toBe(false);
  expect(robotsAllows(general, at('/play/public'))).toBe(true);
  expect(crawlDelayMs(general)).toBe(3000);
  expect(robotsAllows('', at('/anything'))).toBe(true);
});

test('rules that name crawlers bind rival research, not a look at our own site', () => {
  const rules = 'User-agent: *\nAllow: /\n\nUser-agent: ClaudeBot\nDisallow: /';
  const url = 'https://ours.example/play';
  expect(robotsAllows(rules, url)).toBe(false);
  expect(robotsAllows(rules, url, VISITOR_AGENTS)).toBe(true);
});

test('manifests with duplicate captures or unknown actors are rejected', () => {
  const [journey] = manifest('rival', ['one']).journeys;
  if (journey === undefined) throw new Error('fixture has a journey');
  const broken = {
    ...manifest('rival', []),
    journeys: [
      { ...journey, steps: [...journey.steps, ...journey.steps] },
      {
        ...journey,
        steps: [{ do: 'wait' as const, ms: 10, actor: 'stranger' }],
      },
    ],
  };
  expect(manifestProblems(broken)).toEqual([
    'rival/one: duplicate capture id',
    'rival/one: duplicate journey',
    'rival/one: captures nothing',
    'rival/one: unknown actor stranger',
  ]);
});

test('evidence that no manifest step can repeat is reported', () => {
  const owner = competitor();
  expect(orphanedCaptures(owner, manifest('rival', ['play']))).toEqual([]);
  expect(orphanedCaptures(owner, undefined)).toHaveLength(1);
});

test('documentation is the same for the same knowledge and has no dead links', () => {
  const render = () => [
    ...overviewPages(knowledge()),
    ...recordPages(knowledge()),
  ];
  const pages = render();
  const isImage = (path: string) => path.endsWith('.webp');
  expect(render()).toEqual(pages);
  expect(brokenLinks(pages, isImage)).toEqual([]);
  const [first] = pages;
  if (first === undefined) throw new Error('an index page');
  const dead = { ...first, text: `${first.text}[gone](GONE.md) [no](#none)` };
  expect(brokenLinks([dead, ...pages.slice(1)], isImage)).toHaveLength(2);
});
