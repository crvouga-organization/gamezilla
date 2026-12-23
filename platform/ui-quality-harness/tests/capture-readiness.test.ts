import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { storyReadinessInPage } from '@platform/experience-coverage-harness/browser-pool';
import { parseShardOutput } from '@platform/experience-coverage-harness/manifest';
import { requireAccessibleStories } from '@platform/experience-coverage-harness/report';
import { evaluateRuntimeHygiene } from '@platform/ui-quality-shared/runtime-hygiene';
import { fixtureScore, fixtureShard } from './report-fixture';

const STORY = 'screens-home--default';
const SUCCESS = {
  'data-story-completed-id': STORY,
  'data-story-ready': 'true',
  'data-story-status': 'success',
};

function probe(
  attrs: Record<string, string> | null,
  childElementCount = 1,
  textContent = '',
  mirrors: readonly (string | null)[] = []
): unknown {
  const root = attrs && {
    childElementCount,
    textContent,
    getAttribute: (name: string) => attrs[name] ?? null,
  };
  return runInNewContext(`(${storyReadinessInPage.toString()})(requested)`, {
    requested: STORY,
    HTMLElement: class {},
    document: {
      querySelector: () => null,
      querySelectorAll: (selector: string) =>
        selector === '[data-component="ScreenMirror"] iframe'
          ? mirrors.map((visibility) => ({
              contentDocument:
                visibility === null
                  ? null
                  : { documentElement: { style: { visibility } } },
            }))
          : [],
      getElementById: (id: string) => (id === 'storybook-root' ? root : null),
    },
  });
}

test('all mirrored screens must finish loading their documents and fonts', () => {
  for (const pending of [null, '', 'hidden']) {
    expect(probe(SUCCESS, 1, '', ['visible', pending])).toBe(false);
  }
  expect(probe(SUCCESS, 1, '', ['visible', 'visible'])).toEqual({
    error: null,
  });
});

test('the browser waits for readiness and requires the exact story to finish', () => {
  expect(probe(null)).toBe(false);
  expect(probe({})).toBe(false);
  expect(probe(SUCCESS)).toEqual({ error: null });
  for (const completed of ['', 'screens-game--default']) {
    expect(probe({ ...SUCCESS, 'data-story-completed-id': completed })).toEqual(
      {
        error: expect.stringContaining(STORY),
      }
    );
  }
  expect(
    probe({ 'data-story-ready': 'true', 'data-story-status': 'success' })
  ).toEqual({
    error: expect.stringContaining(STORY),
  });
  expect(probe({ ...SUCCESS, 'data-story-status': 'loading' })).toEqual({
    error: expect.stringContaining(STORY),
  });
});

test('a blank canvas or failed render cannot produce a clean capture', () => {
  expect(probe(SUCCESS, 0, '   ')).toEqual({
    error: expect.stringContaining('Empty'),
  });
  expect(probe(SUCCESS, 0, 'Text only')).toEqual({ error: null });
  expect(
    probe({
      ...SUCCESS,
      'data-story-status': 'error',
      'data-story-error': 'Play failed',
    })
  ).toEqual({ error: 'Play failed' });
});

test('uncaught page exceptions block a high-scoring audited story', () => {
  const violations = evaluateRuntimeHygiene({
    pageErrors: ['Unhandled render rejection'],
    consoleErrors: [],
    consoleWarnings: [],
    failedRequests: [],
    brokenImages: [],
    brokenSvgs: [],
    unloadedFonts: [],
    visibleTextChunks: [],
  });
  const shard = fixtureShard(
    '1/1',
    1000,
    fixtureScore({ score: 0.97, violations })
  );
  const result = parseShardOutput(JSON.stringify(shard));
  expect(() => requireAccessibleStories([result])).toThrow(
    'runtime-page-error'
  );
});

test('browser console warnings and errors block a high-scoring audited story', () => {
  for (const [signals, rule] of [
    [
      {
        consoleErrors: ['Uncaught render mismatch'],
        consoleWarnings: [],
      },
      'runtime-console-error',
    ],
    [
      {
        consoleErrors: [],
        consoleWarnings: [
          '[STRICT_READ_UNTRACKED] Reactive value read directly',
        ],
      },
      'runtime-console-warning',
    ],
  ] as const) {
    const violations = evaluateRuntimeHygiene({
      pageErrors: [],
      ...signals,
      failedRequests: [],
      brokenImages: [],
      brokenSvgs: [],
      unloadedFonts: [],
      visibleTextChunks: [],
    });
    const shard = fixtureShard(
      '1/1',
      1000,
      fixtureScore({ score: 0.97, violations })
    );
    const result = parseShardOutput(JSON.stringify(shard));
    expect(() => requireAccessibleStories([result])).toThrow(rule);
  }
});
