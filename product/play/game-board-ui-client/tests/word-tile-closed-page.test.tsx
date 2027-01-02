import { afterEach, expect, spyOn, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { WordTileWorkspace } from '@product/game-board-ui-client/word-tile-workbench';
import { cleanup } from '@solidjs/testing-library';

const windowOfPage = spyOn(document, 'defaultView', 'get');

afterEach(() => {
  cleanup();
  windowOfPage.mockRestore();
});

// regression: word-tiles-crash-measuring-a-closed-page
test('a board that settles after its page closed measures nothing', () => {
  const measured = spyOn(globalThis, 'getComputedStyle');
  windowOfPage.mockReturnValue(null);
  try {
    const view = render(() => (
      <WordTileWorkspace
        task="match"
        board={<div>Board</div>}
        rack={<div>Letters</div>}
      />
    ));
    expect(view.getByText('Board')).toBeTruthy();
    expect(measured).not.toHaveBeenCalled();
  } finally {
    measured.mockRestore();
  }
});
