import { afterEach, expect, test } from 'bun:test';
import { SpeakingAvatar } from '@pkgs/ui-root-client-ts/speaking-avatar';
import { SpeechBubble } from '@pkgs/ui-root-client-ts/speech-bubble';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';

afterEach(cleanup);

const WRONG_MOVE =
  'That move would leave your pawn on h5 hanging: it can be captured without a recapture.';

function layOut(words: HTMLElement, scrollHeight: number): void {
  Object.defineProperty(words, 'scrollHeight', {
    configurable: true,
    value: scrollHeight,
  });
  words.dispatchEvent(new Event('ui-testing:element-layout'));
  flush();
}

const WHOLE = { name: 'Show the whole message' };

// regression: puzzle-companion-explanation-cut-on-phone
test('words a fixed-height bubble cuts short can be opened and read in full', () => {
  const [message, setMessage] = createSignal(WRONG_MOVE);
  renderUi(
    () => <SpeakingAvatar message={message()} numberOfLines={1} fixedHeight />,
    { width: 390, height: 844 }
  );
  const words = screen.getByText(WRONG_MOVE);
  expect(words.style.overflow).toBe('hidden');
  expect(screen.queryByRole('button', WHOLE)).toBeNull();
  layOut(words, 72);

  const open = screen.getByRole('button', WHOLE);
  expect(open).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(open);
  flush();

  expect(screen.getByText(WRONG_MOVE)).toBe(words);
  expect(words.style.overflow).not.toBe('hidden');
  expect(words.getAttribute('style') ?? '').not.toContain('line-clamp');
  const shut = screen.getByRole('button', { name: 'Show less of the message' });
  expect(shut).toHaveAttribute('aria-expanded', 'true');
  expect(words.parentElement?.className).toContain('absolute');

  setMessage('The arrow shows the solution move.');
  flush();
  expect(words.style.overflow).toBe('hidden');
  expect(words.parentElement?.className).not.toContain('absolute');
});

test('words that fit a fixed-height bubble offer nothing to open', () => {
  renderUi(
    () => <SpeakingAvatar message="Your move." numberOfLines={1} fixedHeight />,
    { width: 390, height: 844 }
  );
  layOut(screen.getByText('Your move.'), 24);
  expect(screen.queryByRole('button')).toBeNull();
});

test('a bubble that grows with its words needs nothing to open', () => {
  renderUi(() => <SpeakingAvatar message={WRONG_MOVE} numberOfLines={1} />, {
    width: 390,
    height: 844,
  });
  const words = screen.getByText(WRONG_MOVE);
  layOut(words, 72);
  expect(words.style.overflow).not.toBe('hidden');
  expect(screen.queryByRole('button')).toBeNull();
});

test('during speech the recording leads and the latest board detail remains expandable', () => {
  const [caption, setCaption] = createSignal<string | null>(
    'What could they take?'
  );
  const [text, setText] = createSignal(WRONG_MOVE);
  renderUi(
    () => (
      <SpeechBubble
        text={text()}
        caption={caption()}
        numberOfLines={1}
        header="Your turn"
        fixedHeight
      />
    ),
    { width: 320, height: 560 }
  );
  const words = screen.getByRole('status');
  const spoken = screen.getByText('What could they take?');
  expect(spoken).toHaveAttribute('data-speech-caption');
  expect(screen.getByText(WRONG_MOVE)).toHaveAttribute('data-speech-detail');
  layOut(words, 96);
  fireEvent.click(screen.getByRole('button', WHOLE));
  flush();
  expect(words.style.overflow).not.toBe('hidden');
  setText('Check the open file.');
  flush();
  expect(screen.getByText('What could they take?')).toBe(spoken);
  expect(screen.getByText('Check the open file.')).toHaveAttribute(
    'data-speech-detail'
  );
  expect(screen.getByText('Your turn')).toBeVisible();
  setCaption(null);
  flush();
  expect(screen.queryByText('What could they take?')).toBeNull();
  expect(screen.getByText('Check the open file.')).toBe(words);
});

// regression: speech-bubble-toggle-shifts
test('the expand mark is placed by the reserved room, not by the words', () => {
  renderUi(
    () => <SpeakingAvatar message="Your move." numberOfLines={2} fixedHeight />,
    { width: 390, height: 844 }
  );
  const row = screen.getByText('Your move.').parentElement;
  expect(row?.className).toContain('h-full');
  expect(row?.className).toContain('items-start');
});
