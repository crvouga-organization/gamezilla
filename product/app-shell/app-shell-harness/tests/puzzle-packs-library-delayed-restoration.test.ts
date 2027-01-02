import { expect, test } from 'bun:test';
import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';
import { JOURNEY_WAIT_MS } from '@product/app-shell-harness/journey-gestures';
import { openPuzzlePacksLibrary } from '@product/app-shell-harness/puzzle-packs-library-navigation';
import { Handles } from '@product/test-ids-shared/handles';

const unused = (): never => {
  throw new Error('Unexpected driver operation');
};

function shownOn(screen: string, id: string): boolean {
  return (
    (screen === 'choice' &&
      [Handles.spaceModes, Handles.spaceMode('puzzle-build')].includes(id)) ||
    (screen === 'library' &&
      ['content-library', 'content-library-mine'].includes(id))
  );
}

function restoringLibrary(destinationAppears: boolean) {
  let screen = 'choice';
  const taps: string[] = [];
  const destinationWaits: number[] = [];
  const original = new Error(
    'Bun.WebView: trusted click missed the selected control; hit DIV; the element is gone'
  );
  const shown = (id: string): boolean => shownOn(screen, id);
  const visible: DriverNode['expect']['visible'] = async (options) => {
    destinationWaits.push(options?.timeoutMs ?? 0);
    if (screen === 'loading' && destinationAppears) screen = 'library';
    if (screen === 'loading') throw new Error('Destination never appeared');
  };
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
        if (screen === 'loading') await visible(options);
        if (shown(id) || options?.visibleOr?.some(shown)) return;
        throw new Error('No navigation destination');
      },
      tap: async () => {
        taps.push(id);
        if (taps.length > 1) {
          screen = 'library';
          return;
        }
        screen = 'loading';
        throw original;
      },
      expect: { visible, hidden: unused, text: unused },
    }),
  };
  return { ui, taps, original, destinationWaits };
}

// regression: content-library-interrupted-selection-before-destination-paint
// regression: content-library-game-menu-removed-during-restoration
test('a removed library choice waits for its delayed destination without clicking again', async () => {
  const fixture = restoringLibrary(true);
  await openPuzzlePacksLibrary(fixture.ui, 'numberlink', 'build');
  expect(fixture.taps).toEqual([Handles.spaceMode('puzzle-build')]);
  expect(fixture.destinationWaits).toContain(JOURNEY_WAIT_MS);
  expect(await fixture.ui.get('content-library-mine').isVisible()).toBe(true);
});

test('an interrupted library selection preserves its original error when the destination never appears', async () => {
  const fixture = restoringLibrary(false);
  await expect(
    openPuzzlePacksLibrary(fixture.ui, 'numberlink', 'build')
  ).rejects.toBe(fixture.original);
  expect(fixture.taps).toEqual([Handles.spaceMode('puzzle-build')]);
  expect(fixture.destinationWaits).toEqual([JOURNEY_WAIT_MS]);
});
