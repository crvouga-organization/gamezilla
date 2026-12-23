import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { storyReadinessInPage } from '@pkgs/experience-coverage-harness-ts/browser-pool';
import { parseShardOutput } from '@pkgs/experience-coverage-harness-ts/manifest';
import { requireAccessibleStories } from '@pkgs/experience-coverage-harness-ts/report';
import { evaluateRuntimeHygiene } from '@pkgs/ui-quality-shared-ts/runtime-hygiene';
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
    HTMLElement: function MockHtmlElement() {
      return undefined;
    },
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

function expectErrorContaining(value: unknown, fragment: string): void {
  expect(value).toBeObject();
  const error =
    value !== null && typeof value === 'object' && 'error' in value
      ? value.error
      : undefined;
  expect(typeof error).toBe('string');
  expect(error).toContain(fragment);
}

test('the browser waits for readiness and requires the exact story to finish', () => {
  expect(probe(null)).toBe(false);
  expect(probe({})).toBe(false);
  expect(probe(SUCCESS)).toEqual({ error: null });
  for (const completed of ['', 'screens-game--default']) {
    expectErrorContaining(
      probe({ ...SUCCESS, 'data-story-completed-id': completed }),
      STORY
    );
  }
  expectErrorContaining(
    probe({ 'data-story-ready': 'true', 'data-story-status': 'success' }),
    STORY
  );
  expectErrorContaining(
    probe({ ...SUCCESS, 'data-story-status': 'loading' }),
    STORY
  );
});

test('a blank canvas or failed render cannot produce a clean capture', () => {
  expectErrorContaining(probe(SUCCESS, 0, '   '), 'Empty');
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
