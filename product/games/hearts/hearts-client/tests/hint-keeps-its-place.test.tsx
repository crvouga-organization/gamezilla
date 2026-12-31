import { afterEach, expect, test } from 'bun:test';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderBoard } from './render';

afterEach(cleanup);

const PLAYING = 'hearts:4:play:10,20,30,40:0:2C:0,0,26,0';

// regression: hearts-table-jumps-when-a-player-leaves
test('the hint under the hand gives up its words, not its place, when a match ends', () => {
  const [ended, setEnded] = createSignal(false);
  const view = renderBoard(() => (
    <HeartsBoard
      position={PLAYING}
      orientation="red"
      interactive={false}
      sound={false}
      syncKey={1}
      setup={null}
      hand="3C4C5C6C7C8C9CTCJCQCKCAC2D"
      committed={[]}
      commitment={null}
      finalPosition={ended() ? PLAYING : undefined}
      testId="hearts"
      onAction={() => undefined}
    />
  ));
  const waiting = view.container.querySelector('#hearts-waiting');
  const words = waiting?.textContent ?? '';
  expect(words).toContain('Not your turn.');
  setEnded(true);
  flush();
  const kept = view.container.querySelector<HTMLElement>('[data-kept-hint]');
  expect(kept?.dataset).toMatchObject({ keptHint: words, said: 'true' });
  expect(kept?.textContent).toBe('');
  expect(kept?.className).toBe(waiting?.className ?? '');
});
