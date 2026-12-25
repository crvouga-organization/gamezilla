import { describe, expect, test } from 'bun:test';
import { posix } from 'node:path';
import type { GeometrySnapshot } from '@platform/a11y-shared/geometry-snapshot';
import {
  buildDefectCalibration,
  calibrateDefectFeedback,
  resolveCorpusCalibration,
} from '../src/calibration';
import { evaluateScreenStage1 } from '../src/evaluate';
import {
  activeModalRect,
  scopeElementsToActiveModal,
} from '../src/modal-scope';
import {
  expandVisualScenarios,
  matchChangedStoryIds as matchStoryChanges,
  resolvePresetConfig,
} from '../src/presets';
import type { DefectFeedbackItem, RawRgbaFrame } from '../src/types';
import { fixtureBrandName } from './fixture-brand';
import { uxPage } from './ux-page.example';

function makeTag(tag: string, delta: number): DefectFeedbackItem {
  return {
    tag,
    category: 'Color',
    tip: 'Review palette.',
    score: 25 + delta,
    delta,
    triggered: delta > 0,
  };
}

function makeGeometryNode(
  id: number,
  overrides: Partial<GeometrySnapshot['nodes'][number]>
): GeometrySnapshot['nodes'][number] {
  const rect = overrides.rect ?? { x: 40, y: 40, width: 120, height: 40 };
  return {
    id,
    parent: null,
    block: null,
    label: 'node',
    kind: 'control',
    rect,
    padding: rect,
    scrollWidth: rect.width,
    scrollHeight: rect.height,
    overflowX: 'visible',
    overflowY: 'visible',
    textClip: 'none',
    fixed: false,
    inline: false,
    pressable: true,
    pannable: false,
    viewControl: false,
    layers: [],
    disabled: false,
    modal: false,
    waiting: false,
    shown: true,
    ...overrides,
  };
}

function makeSnapshotWithModal(): GeometrySnapshot {
  return {
    viewport: { width: 1440, height: 900 },
    page: {
      overflowX: 'hidden',
      overflowY: 'auto',
      scrollWidth: 1440,
      scrollHeight: 900,
    },
    nodes: [
      makeGeometryNode(0, { label: 'button "Background Action"' }),
      makeGeometryNode(1, {
        label: 'div[Dialog]',
        kind: 'other',
        rect: { x: 500, y: 200, width: 440, height: 320 },
        fixed: true,
        modal: true,
      }),
      makeGeometryNode(2, {
        parent: 1,
        block: 1,
        label: 'button "Close"',
        rect: { x: 860, y: 220, width: 60, height: 36 },
      }),
    ],
  };
}

const indexed = (path: string) =>
  posix.relative('product/developer-tools/storybook-harness', path);

const fixtures = [
  'product/auth/auth-client',
  'product/play/chess-client',
  'product/play/game-client',
  'product/play/other-client',
  'product/games/pong/pong-client',
  'platform/ui/ui-client',
];
const matchChangedStoryIds = (
  changed: Parameters<typeof matchStoryChanges>[0],
  stories: Parameters<typeof matchStoryChanges>[1]
) =>
  matchStoryChanges(changed, stories, {
    story: (path) =>
      path.startsWith('../')
        ? posix.join('product/developer-tools/storybook-harness', path)
        : path,
    owner: (path) => fixtures.find((fixture) => path.startsWith(fixture + '/')),
  });

describe('z-score defect tag calibration', () => {
  test('neutralizes biased CLIP priors and triggers only true outliers', () => {
    const corpus = Array.from({ length: 20 }, (_, i) => ({
      feedbackWords: [
        makeTag('bad color choice', 2.4 + (i % 3) * 0.1),
        makeTag('poor spacing', -0.5 + (i % 3) * 0.1),
      ],
    }));
    corpus.push({
      feedbackWords: [
        makeTag('bad color choice', 2.5),
        makeTag('poor spacing', 1.8),
      ],
    });
    const calibration = buildDefectCalibration(corpus);
    const typical = calibrateDefectFeedback(
      corpus[0]?.feedbackWords ?? [],
      calibration
    );
    expect(typical.some((item) => item.triggered)).toBe(false);

    const outlier = calibrateDefectFeedback(
      corpus[20]?.feedbackWords ?? [],
      calibration
    );
    expect(outlier[0]?.tag).toBe('poor spacing');
    expect(outlier[0]?.triggered).toBe(true);
    expect((outlier[0]?.zScore ?? 0) > 2).toBe(true);
    expect(
      outlier.some((item) => item.tag === 'bad color choice' && item.triggered)
    ).toBe(false);
  });

  test('falls back to reference calibration for small PR subsets', () => {
    const ref = { 'bad color choice': { median: 2.5, scale: 0.4 } };
    const resolved = resolveCorpusCalibration(
      [{ feedbackWords: [makeTag('bad color choice', 2.6)] }],
      ref
    );
    expect(resolved).toEqual(ref);
  });
});

describe('defect calibration fallbacks', () => {
  test('falls back to stdDevOf when MAD is zero and handles unknown tags and corpus sizing', () => {
    const flatMadCorpus = [1.0, 1.0, 1.0, 2.5].map((delta) => ({
      feedbackWords: [makeTag('flat-mad', delta)],
    }));
    const calibration = buildDefectCalibration([
      ...flatMadCorpus,
      { feedbackWords: [makeTag('single-sample', 0.4)] },
    ]);
    expect(calibration['flat-mad']?.scale).toBeGreaterThan(0.15);
    expect(calibration['single-sample']?.scale).toBe(0.15);

    const calibrated = calibrateDefectFeedback(
      [makeTag('unknown-tag', 0.9), makeTag('flat-mad', 1.0)],
      calibration
    );
    const unknown = calibrated.find((item) => item.tag === 'unknown-tag');
    expect(unknown?.zScore).toBe(0);
    expect(unknown?.triggered).toBe(false);

    const smallSelf = resolveCorpusCalibration(flatMadCorpus);
    expect(smallSelf['flat-mad']).toEqual(calibration['flat-mad']);

    const largeSelf = resolveCorpusCalibration(
      Array.from({ length: 10 }, (_, idx) => ({
        feedbackWords: [makeTag('flat-mad', idx === 9 ? 3.0 : 1.0)],
      })),
      { 'flat-mad': { median: 99, scale: 9 } }
    );
    expect(largeSelf['flat-mad']?.median).toBe(1);
  });
});

describe('modal scoping', () => {
  test('scopes DOM elements strictly to the active modal rect', () => {
    const snapshot = makeSnapshotWithModal();
    expect(activeModalRect(snapshot)).toEqual({
      x: 500,
      y: 200,
      width: 440,
      height: 320,
    });
    const scoped = scopeElementsToActiveModal(
      [
        {
          label: 'Background Action',
          component: 'Button',
          role: 'button',
          x: 40,
          y: 40,
          width: 120,
          height: 40,
        },
        {
          label: 'Close',
          component: 'Button',
          role: 'button',
          x: 860,
          y: 220,
          width: 60,
          height: 36,
        },
      ],
      snapshot
    );
    expect(scoped.map((el) => el.label)).toEqual(['Close']);
  });
});

describe('Stage 1 orchestrator & presets', () => {
  test('evaluateScreenStage1 combines a11y, geometry, runtime, contrast, and fixture warnings', () => {
    const pixels: RawRgbaFrame = {
      width: 100,
      height: 100,
      data: new Uint8Array(100 * 100 * 4).fill(27),
    };
    const result = evaluateScreenStage1({
      key: 'screens-demo--empty',
      storyId: 'screens-demo--empty',
      title: 'Screens/Demo',
      storyName: 'Empty',
      width: 100,
      height: 100,
      pixels,
      domElements: [],
      geometrySnapshot: null,
      probePoints: [],
      probeResults: [],
      a11yFailures: [
        {
          rule: '97a4e1',
          title: 'Button has non-empty accessible name',
          wcag: ['4.1.2'],
          target: 'button',
        },
      ],
      structure: uxPage({}),
      textSamples: [],
      surfaceSamples: [],
      runtimeSignals: {
        pageErrors: [],
        consoleErrors: [],
        consoleWarnings: [],
        failedRequests: [],
        brokenImages: [],
        brokenSvgs: [],
        unloadedFonts: [],
        visibleTextChunks: [{ target: 'h1', text: fixtureBrandName }],
      },
      typographySamples: [],
      keyValueRows: [],
    });
    expect(result.violations.map((v) => v.category)).toEqual([
      'a11y',
      'runtime',
    ]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.rule).toBe('empty-canvas-fixture');
  });
});

const ACCOUNT_STORY = {
  id: 'account',
  importPath: indexed('product/auth/auth-client/src/account.stories.tsx'),
};

describe('changed story selection', () => {
  test('story edits avoid scoring unrelated siblings', () => {
    const matched = matchChangedStoryIds(
      ['product/auth/auth-client/src/account.stories.tsx'],
      [
        ACCOUNT_STORY,
        {
          id: 'devices',
          importPath: indexed(
            'product/auth/auth-client/src/devices.stories.tsx'
          ),
        },
      ]
    );
    expect([...matched]).toEqual(['account']);
  });

  test('matches real Storybook paths relative to the harness', () => {
    const matched = matchChangedStoryIds(
      [
        'product/auth/auth-client/src/account.tsx',
        'platform/ui/ui-client/src/button/index.tsx',
      ],
      [
        ACCOUNT_STORY,
        {
          id: 'button',
          importPath: indexed(
            'platform/ui/ui-client/src/button/button.stories.tsx'
          ),
        },
        {
          id: 'other',
          importPath: indexed(
            'product/play/other-client/src/account.stories.tsx'
          ),
        },
      ]
    );
    expect([...matched]).toEqual(['account', 'button']);
  });

  test('maps modified component paths to example stories', () => {
    const component = 'platform/ui/ui-client/src/modal-parts';
    const matched = matchChangedStoryIds(
      [`${component}/index.tsx`],
      [
        {
          id: 'screens-modal--default',
          importPath: `./${component}/modal.example.tsx`,
        },
        {
          id: 'screens-chess--board',
          importPath: './product/play/chess-client/src/board.example.tsx',
        },
      ]
    );
    expect([...matched]).toEqual(['screens-modal--default']);
  });
});

describe('capture presets', () => {
  test('desktop-only controls always have a capture', () => {
    const scenarios = expandVisualScenarios({
      id: 'components-tools--dock',
      tags: ['viewport-desktop'],
    });
    expect(scenarios.map((scenario) => scenario.width)).toEqual([1440]);
  });

  test('only PR runs filter the full catalog by changed files', () => {
    expect(resolvePresetConfig('pr').scope).toBe('all');
    expect(resolvePresetConfig('full').scope).toBe('all');
    expect(resolvePresetConfig('pr').useChangedFiles).toBe(true);
    expect(resolvePresetConfig('full').useChangedFiles).toBe(false);
  });
});
