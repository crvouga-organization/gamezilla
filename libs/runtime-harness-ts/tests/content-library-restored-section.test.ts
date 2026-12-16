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
  choices: [Handles.gameChoices, Handles.gameChoiceSettings('puzzle-library')],
  history: ['content-library', 'content-library-history', Handles.navBack],
  play: ['content-library', 'content-play-packs', Handles.navBack],
};

const unused = (): never => {
  throw new Error('Unexpected driver operation');
};

function restoringSection(
  destination: string,
  outcome: Error | 'delayed' = new Error('the element is gone')
) {
  let screen = 'choices';
  let restored = false;
  const taps: string[] = [];
  const shown = (id: string): boolean =>
    requirePresent(SCREENS[screen], `the ${screen} screen`).includes(id);
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id): DriverNode => ({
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
      isVisible: async () => shown(id),
      wait: async (_state, options) => {
        if (shown(id) || options?.visibleOr?.some(shown)) return;
        if (outcome === 'delayed' && restored) {
          screen = destination;
          if (shown(id)) return;
        }
        throw new Error(`${id} is not on ${screen}`);
      },
      tap: async () => {
        taps.push(id);
        if (!restored) {
          restored = true;
          if (outcome === 'delayed') return;
          screen = destination;
          throw outcome;
        }
        if (!shown(id)) throw new Error(`${id} is not on ${screen}`);
        screen = id === Handles.navBack ? 'choices' : 'play';
      },
      expect: {
        visible: async () => {
          if (!shown(id)) throw new Error(`${id} is not on ${screen}`);
        },
        hidden: unused,
        text: unused,
      },
    }),
  };
  return { ui, taps };
}

test('a choice replaced by another restored section still opens the section asked for (regression: content-library-restored-another-section)', async () => {
  const fixture = restoringSection('history');
  await openContentLibrary(fixture.ui, 'numberlink', 'play');
  expect(fixture.taps).toEqual([
    Handles.gameChoiceSettings('puzzle-library'),
    Handles.navBack,
    Handles.gameChoiceSettings('puzzle-library'),
  ]);
  expect(await fixture.ui.get('content-play-packs').isVisible()).toBe(true);
});

test('a choice disappearing into the requested section still opens the library', async () => {
  const fixture = restoringSection('play');
  await openContentSection({ ui: fixture.ui, timeoutMs: 100 }, 'play');
  expect(fixture.taps).toEqual([Handles.gameChoiceSettings('puzzle-library')]);
  expect(await fixture.ui.get('content-play-packs').isVisible()).toBe(true);
});

test('choosing Play once opens the packs even while the old choices remain visible', async () => {
  const fixture = restoringSection('play', 'delayed');
  await openContentSection({ ui: fixture.ui, timeoutMs: 100 }, 'play');
  expect(fixture.taps).toEqual([Handles.gameChoiceSettings('puzzle-library')]);
  expect(await fixture.ui.get('content-play-packs').isVisible()).toBe(true);
});

test('a device failure still fails navigation when the requested section also appears', async () => {
  const failure = new Error('the device failed during the tap');
  const fixture = restoringSection('play', failure);
  await expect(
    openContentSection({ ui: fixture.ui, timeoutMs: 100 }, 'play')
  ).rejects.toBe(failure);
});
