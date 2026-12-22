import { expect, test } from 'bun:test';
import { evaluateScreenStage1 } from '../src/evaluate';
import type { ScreenCapture } from '../src/types';
import { UX_RULE_BASIS, type UxStructure } from '../src/ux-structure';
import { uxControl, uxPage } from './ux-page.example';

function capture(title: string, structure: UxStructure): ScreenCapture {
  return {
    key: 'demo--default',
    storyId: 'demo--default',
    title,
    storyName: 'Default',
    width: 10,
    height: 10,
    pixels: { width: 10, height: 10, data: new Uint8Array(400).fill(27) },
    domElements: [],
    geometrySnapshot: null,
    probePoints: [],
    probeResults: [],
    a11yFailures: [],
    structure,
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
      visibleTextChunks: [],
    },
    typographySamples: [],
    keyValueRows: [],
  };
}

const COMPETING = uxPage({
  controls: [
    uxControl({ primary: true }),
    uxControl({ primary: true, name: 'Send' }),
  ],
});

test('a gated structure rule fails a screen and names its guideline', () => {
  const { violations } = evaluateScreenStage1(
    capture('Screens/Demo', COMPETING)
  );
  expect(violations.map((violation) => violation.rule)).toEqual([
    'competing-primary-actions',
  ]);
  expect(violations[0]?.category).toBe('structure');
  expect(violations[0]?.detail).toContain(
    UX_RULE_BASIS['competing-primary-actions']
  );
});

test('structure rules judge screens, not component samples', () => {
  expect(
    evaluateScreenStage1(capture('Components/Demo', COMPETING)).violations
  ).toEqual([]);
});

test('an advisory rule ranks a screen without failing it', () => {
  const page = uxPage({ nestedCards: ['Card "Rules"'] });
  expect(
    evaluateScreenStage1(capture('Screens/Demo', page)).violations
  ).toEqual([]);
});
