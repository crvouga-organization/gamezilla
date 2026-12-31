import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Select, SelectOrdinal } from '@platform/lingui-solid-client/macro';
import { Text } from '@platform/ui-client/text';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('text updates an ordinal in place, including the English teen exceptions', () => {
  const [rank, setRank] = createSignal(1);
  const view = renderWithI18n(() => (
    <Text>
      <SelectOrdinal value={rank()} one="#st" two="#nd" few="#rd" other="#th" />
    </Text>
  ));
  const text = view.container.firstElementChild;
  expect(text?.textContent).toBe('1st');
  for (const [place, words] of [
    [2, '2nd'],
    [3, '3rd'],
    [11, '11th'],
    [12, '12th'],
    [13, '13th'],
    [21, '21st'],
  ] as const) {
    setRank(place);
    flush();
    expect(text?.textContent).toBe(words);
  }
});

test('text switches from a named selection to its fallback when the value changes', () => {
  const [role, setRole] = createSignal('player');
  const view = renderWithI18n(() => (
    <Text>
      <Select value={role()} _player="Playing" other="Watching" />
    </Text>
  ));
  expect(view.container.textContent).toBe('Playing');
  setRole('spectator');
  flush();
  expect(view.container.textContent).toBe('Watching');
});
