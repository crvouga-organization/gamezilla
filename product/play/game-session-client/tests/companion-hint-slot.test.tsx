import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import { cleanup, screen } from '@solidjs/testing-library';
import { frameProps, mountFrame } from './frame-fixture';

afterEach(cleanup);

function follows(before: string, after: string): boolean {
  return Boolean(
    screen
      .getByTestId(before)
      .compareDocumentPosition(screen.getByTestId(after)) &
      Node.DOCUMENT_POSITION_FOLLOWING
  );
}

test('a companion on its way already has a disabled Hint in front of Resign', () => {
  mountFrame(
    () =>
      frameProps({
        play: { ...FRAME_NO_PLAY, canResign: true },
        companion: { line: null, canHint: false, onHint: () => undefined },
      }),
    390,
    'vs-bot'
  );
  expect(screen.getByTestId('play-bots-hint').hasAttribute('disabled')).toBe(
    true
  );
  expect(follows('play-bots-hint', 'play-bots-resign-now')).toBe(true);
});
