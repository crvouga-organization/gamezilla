import { afterEach, expect, test } from 'bun:test';
import { cleanup, screen } from '@solidjs/testing-library';
import {
  mountPlay,
  none,
  VIEW,
} from './puzzle-practice/puzzle-feed/puzzle-feed-play-view-fixture';

afterEach(cleanup);

// regression: puzzle-command-bar-reflows-on-first-move
test('move browsing is in the bar before the first move is played', () => {
  mountPlay({
    line: {
      ...VIEW.line,
      plies: [],
      selectedSolveIdx: 0,
      nav: { canGoBack: false, canGoForward: false, onNavigate: none },
    },
  });
  for (const intent of ['start', 'back', 'forward', 'end']) {
    expect(screen.getByTestId(`puzzle-feed-move-nav-${intent}`)).toBeDisabled();
  }
});
