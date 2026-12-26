import { defineAction } from '@platform/test-runtime-shared/define-action';
import { fireEvent } from '@solidjs/testing-library';
import {
  contentPlaceOffered,
  openContentPlace,
  openLibraryEntry,
} from './content-screen-places';
import { contentWait, waitForContent } from './content-sync';
import type { ContentHarness } from './content-system';
import { mountContentExample } from './mount-content-example';
import { movePackRowUp } from './puzzle-pack-row-menu';

export const previewDuringPackReorder = defineAction({
  pool: false,
  name: 'previewDuringPackReorder',
  act: async (s: ContentHarness) => {
    const view = await mountContentExample(s, 'alice:phone');
    const wait = contentWait(s);
    try {
      const packId = s.documents.get('Rivers');
      const puzzleId = s.documents.get('Valley');
      if (packId === undefined || puzzleId === undefined)
        throw new Error('The ordered Rivers fixture must exist');
      await openLibraryEntry(wait, view, `content-draft-${packId}`);
      await openContentPlace(wait, view, 'board');
      await waitForContent(s, () =>
        Promise.resolve(
          view.queryByTestId(`content-pack-item-${puzzleId}`) !== null
        )
      );
      const puzzlePreview = `content-preview-puzzle-${puzzleId}`;
      const row = view.getByTestId(`content-pack-item-${puzzleId}`);
      movePackRowUp(view, row);
      s.notices.set(
        'pack-preview-pending',
        String(contentPlaceOffered(view, 'preview') === false)
      );
      fireEvent.click(view.getByTestId('content-preview'));
      await openContentPlace(wait, view, 'board');
      await waitForContent(s, () =>
        Promise.resolve(
          view
            .queryByTestId('content-pack-order')
            ?.textContent.startsWith('Puzzles in this pack1Valley') === true
        )
      );
      await openContentPlace(wait, view, 'preview');
      await waitForContent(s, () =>
        Promise.resolve(view.queryByTestId(puzzlePreview) !== null)
      );
    } finally {
      view.unmount();
    }
  },
});

export const reorderWhileAddingPuzzle = defineAction({
  name: 'reorderWhileAddingPuzzle',
  pool: false,
  act: async (s: ContentHarness) => {
    const packId = s.documents.get('Rivers');
    const valley = s.documents.get('Valley');
    const brook = s.publishedDrafts.get('Brook');
    if (packId === undefined || valley === undefined || brook === undefined)
      throw new Error('Missing pack fixtures');
    const view = await mountContentExample(s, 'alice:phone');
    const wait = contentWait(s);
    try {
      await openLibraryEntry(wait, view, `content-draft-${packId}`);
      await openContentPlace(wait, view, 'board');
      const add = view.getByTestId(`content-add-puzzle-${brook.draftId}`);
      const menu = view
        .getByTestId(`content-pack-item-${valley}`)
        .querySelector('[data-testid="content-pack-menu"]');
      if (!(menu instanceof HTMLButtonElement))
        throw new Error('Missing row menu');
      fireEvent.click(add);
      fireEvent.click(menu);
      s.notices.set(
        'menu-open-before-save',
        String(menu.getAttribute('aria-expanded'))
      );
      await wait(
        () =>
          view.queryByTestId(`content-pack-item-${brook.documentId}`) !== null
      );
      s.notices.set('menu-still-mounted', String(menu.isConnected));
      s.notices.set(
        'menu-open-after-save',
        String(menu.getAttribute('aria-expanded'))
      );
      const up = view.getByTestId('content-pack-up');
      await wait(() => !up.hasAttribute('disabled'));
      fireEvent.click(up);
      await wait(
        () =>
          view.getByTestId(`content-pack-position-${valley}`).textContent ===
          '1'
      );
    } finally {
      view.unmount();
    }
  },
});
