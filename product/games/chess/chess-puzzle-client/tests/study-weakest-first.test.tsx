import { expect, test } from 'bun:test';
import { tactics } from '@product/chess-study-client/study-lines';
import { waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { controls, session } from './study-view';

async function results(
  rows: readonly (readonly [number, readonly boolean[]])[]
) {
  const kv = chessSavedKv({});
  const played = await session(kv);
  for (const [index, attempts] of rows) {
    const line = tactics()[index];
    if (!line) throw new Error('missing tactic');
    for (const solved of attempts)
      played.book.recordAttempt({
        position: line.position,
        actions: line.actions,
        result: solved ? 'solved' : 'retry',
      });
  }
  flush();
  await Promise.resolve();
  played.close();
  const { view, click, details } = controls(kv);
  await details('Train');
  await waitFor(() => view.getByText('Tactic results'));
  click('Tactic results');
  view.getByText('First-try solves · weakest first');
  const labels = view
    .getAllByRole('button')
    .map((button) => button.textContent ?? '')
    .filter((text) => /\d+\/\d+ · \d+%/.test(text));
  view.unmount();
  return labels;
}

const times = (n: number, solved: boolean) =>
  Array.from({ length: n }, () => solved);

// regression: study-weakest-first-order
test('the tactic solved least often at first try is listed first', async () => {
  const labels = await results([
    [0, [true, ...times(4, false)]],
    [1, times(2, true)],
  ]);
  expect(labels).toEqual(['Royal fork · 1/5 · 20%', 'Back rank · 2/2 · 100%']);
});
