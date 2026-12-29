import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SetupStatusLine } from '@product/game-matchmaking-client/multiplayer-private-setup';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { MATCH } from './multiplayer-presentation-fixture';

afterEach(cleanup);

test('new words of the setup status take their own place in the line that is read aloud', () => {
  const [ready, setReady] = createSignal<readonly string[]>([]);
  const view = renderWithI18n(() => (
    <SetupStatusLine
      game={MATCH}
      setup={{
        side: () => 'white',
        ready: (which) => ready().includes(which),
        complete: () => true,
      }}
    />
  ));
  const line = view.getByRole('status');
  const seen = new Set<Element | null>();
  for (const [sides, words] of [
    [[], 'Your private setup is complete.'],
    [['white'], 'Ready. Waiting for your opponent.'],
    [['white', 'black'], 'Both players are ready.'],
  ] as const) {
    setReady(sides);
    flush();
    expect(view.getByRole('status')).toBe(line);
    expect(line.textContent).toBe(words);
    expect(line.firstElementChild).not.toBeNull();
    expect(seen.has(line.firstElementChild)).toBe(false);
    seen.add(line.firstElementChild);
  }
});
