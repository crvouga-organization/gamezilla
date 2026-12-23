import { expect, test } from 'bun:test';
import { openContentSection } from '@libs/game-puzzle-harness-ts/content-journey-device';
import { openContentLibrary } from '@libs/runtime-harness-ts/content-library-navigation';
import { requirePresent } from '@libs/runtime-harness-ts/present-value';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

const SCREENS: Record<string, readonly string[]> = {
  choices: [Handles.gameChoices, Handles.gameChoice('puzzle-library')],
  history: ['content-library', 'content-library-history', Handles.navBack],
  play: ['content-library', 'content-play-packs', Handles.navBack],
};

const unused = (): never => {
  throw new Error('Unexpected driver operation');
};

type RestoringState = {
  screen: string;
  restored: boolean;
  readonly destination: string;
  readonly outcome: Error | 'delayed';
  readonly taps: string[];
};

function isSectionShown(state: RestoringState, id: string): boolean {
  return requirePresent(
    SCREENS[state.screen],
    `the ${state.screen} screen`
  ).includes(id);
}

function waitSectionNode(
  state: RestoringState,
  id: string,
  visibleOr: readonly string[] | undefined
): void {
  const shown = (candidate: string): boolean =>
    isSectionShown(state, candidate);
  if (shown(id) || visibleOr?.some(shown)) return;
  if (state.outcome === 'delayed' && state.restored) {
    state.screen = state.destination;
    if (shown(id)) return;
  }
  throw new Error(`${id} is not on ${state.screen}`);
}

function tapSectionNode(state: RestoringState, id: string): void {
  state.taps.push(id);
  if (!state.restored) {
    state.restored = true;
    if (state.outcome === 'delayed') return;
    state.screen = state.destination;
    throw state.outcome;
  }
  if (!isSectionShown(state, id))
    throw new Error(`${id} is not on ${state.screen}`);
  state.screen = id === Handles.navBack ? 'choices' : 'play';
}

function restoringNode(state: RestoringState, id: string): DriverNode {
  return {
    get: unused,
    attribute: unused,
    tapAt: unused,
    drag: unused,
    layout: unused,
    selectFile: unused,
    input: unused,
    clear: unused,
    key: unused,
    scroll: unused,
    text: unused,
    isVisible: () =>
      new Promise((resolve) => {
        resolve(isSectionShown(state, id));
      }),
    wait: (_state, options) =>
      new Promise<void>((resolve) => {
        waitSectionNode(state, id, options?.visibleOr);
        resolve();
      }),
    tap: () =>
      new Promise<void>((resolve) => {
        tapSectionNode(state, id);
        resolve();
      }),
    expect: {
      visible: () =>
        !isSectionShown(state, id)
          ? Promise.reject(new Error(`${id} is not on ${state.screen}`))
          : Promise.resolve(),
      hidden: unused,
      text: unused,
    },
  };
}

function restoringSection(
  destination: string,
  outcome: Error | 'delayed' = new Error('the element is gone')
) {
  const state: RestoringState = {
    screen: 'choices',
    restored: false,
    destination,
    outcome,
    taps: [],
  };
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id) => restoringNode(state, id),
  };
  return { ui, taps: state.taps };
}

test('a choice replaced by another restored section still opens the section asked for (regression: content-library-restored-another-section)', async () => {
  const fixture = restoringSection('history');
  await openContentLibrary(fixture.ui, 'numberlink', 'play');
  expect(fixture.taps).toEqual([
    Handles.gameChoice('puzzle-library'),
    Handles.navBack,
    Handles.gameChoice('puzzle-library'),
  ]);
  expect(await fixture.ui.get('content-play-packs').isVisible()).toBe(true);
});

test('a choice disappearing into the requested section still opens the library', async () => {
  const fixture = restoringSection('play');
  await openContentSection({ ui: fixture.ui, timeoutMs: 100 }, 'play');
  expect(fixture.taps).toEqual([Handles.gameChoice('puzzle-library')]);
  expect(await fixture.ui.get('content-play-packs').isVisible()).toBe(true);
});

test('choosing Play once opens the packs even while the old choices remain visible', async () => {
  const fixture = restoringSection('play', 'delayed');
  await openContentSection({ ui: fixture.ui, timeoutMs: 100 }, 'play');
  expect(fixture.taps).toEqual([Handles.gameChoice('puzzle-library')]);
  expect(await fixture.ui.get('content-play-packs').isVisible()).toBe(true);
});

test('a device failure still fails navigation when the requested section also appears', async () => {
  const failure = new Error('the device failed during the tap');
  const fixture = restoringSection('play', failure);
  await expect(
    openContentSection({ ui: fixture.ui, timeoutMs: 100 }, 'play')
  ).rejects.toBe(failure);
});
