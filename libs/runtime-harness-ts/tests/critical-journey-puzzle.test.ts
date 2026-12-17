import { expect, test } from 'bun:test';
import '@libs/harness-ts/define';
import '@libs/runtime-harness-ts/journeys.steps';
import type {
  JourneyGestures,
  JourneyHost,
  JourneyWorld,
} from '@libs/runtime-harness-ts/journey-types';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { parseFeature } from '@pkgs/gherkin-shared-ts/parse';
import { matchStep } from '@pkgs/gherkin-shared-ts/registry';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

const SCENARIO = 'A guest solves a puzzle and the next one is ready';

const TEST_ONLY_HANDLE = /expected-uci|chess-puzzle-test-|-probe$/;

function productionNode(id: string, asked: string[]): DriverNode {
  asked.push(id);
  const done = () => Promise.resolve();
  return {
    get: (child) => productionNode(child, asked),
    attribute: () => Promise.resolve(null),
    tap: done,
    tapAt: done,
    drag: done,
    layout: () => Promise.resolve({ x: 0, y: 0, width: 1, height: 1 }),
    selectFile: done,
    input: done,
    clear: done,
    key: done,
    scroll: done,
    wait: done,
    expect: { visible: done, hidden: done, text: done },
    isVisible: () => Promise.resolve(false),
    text: () => Promise.resolve(''),
  };
}

function productionDriver(asked: string[]): Driver {
  return {
    kind: 'script',
    launch: () => Promise.resolve(),
    close: () => Promise.resolve(),
    get: (id) => productionNode(id, asked),
    key: () => Promise.resolve(),
    snapshotHtml: () => Promise.resolve(null),
  };
}

// regression: critical-journey-needs-test-build-puzzle-answers
test('the critical puzzle journey finishes a puzzle with only what a production build shows', async () => {
  const uri = 'specs/journeys/critical-journeys.feature';
  const path = `${import.meta.dir}/../../../${uri}`;
  const scenario = parseFeature(await Bun.file(path).text(), uri).scenarios.find(
    (candidate) => candidate.name === SCENARIO
  );
  const asked: string[] = [];
  const opened: string[] = [];
  const ui = productionDriver(asked);
  const act = (_name: string, gestures: JourneyGestures) => gestures(ui);
  const host: Pick<
    JourneyHost,
    'open' | 'act' | 'openLink' | 'defer' | 'settle'
  > = {
    open: () => Promise.resolve(),
    act,
    openLink: (link) => {
      opened.push(link);
      return Promise.resolve();
    },
    defer: () => undefined,
    settle: () => undefined,
  };
  const world = { journey: host } as unknown as JourneyWorld;
  const steps = scenario?.steps ?? [];

  for (const step of steps.filter((s) => !s.text.includes('hosting a space'))) {
    const match = matchStep(step.text);
    if (match.kind !== 'match') throw new Error(`unbound step: ${step.text}`);
    await match.definition.body(world, ...match.args);
  }

  expect(opened).toEqual(['/chess/puzzle/01Xbe']);
  expect(asked).toContain(Handles.chessPuzzleSummaryNext);
  expect(asked.filter((id) => TEST_ONLY_HANDLE.test(id))).toEqual([]);
});
