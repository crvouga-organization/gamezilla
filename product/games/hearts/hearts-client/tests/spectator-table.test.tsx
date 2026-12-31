import { afterEach, expect, test } from 'bun:test';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { cleanup } from '@solidjs/testing-library';
import { renderBoard } from './render';

afterEach(cleanup);

function tableFor(viewer: { interactive: boolean; hand: string | null }) {
  renderBoard(() => (
    <HeartsBoard
      position={heartsRules.initial()}
      orientation="white"
      interactive={viewer.interactive}
      sound={false}
      syncKey={0}
      setup={null}
      hand={viewer.hand}
      committed={[]}
      commitment={null}
      testId="hearts"
      onAction={() => undefined}
    />
  ));
  const table = document.querySelector('[data-hearts-table]');
  if (table === null) throw new Error('Expected the Hearts table');
  return table;
}

test('only people without a hand get the table laid out for watching', () => {
  expect(
    tableFor({ interactive: false, hand: null }).hasAttribute('data-watching')
  ).toBe(true);
  cleanup();
  expect(
    tableFor({ interactive: true, hand: null }).hasAttribute('data-watching')
  ).toBe(false);
  cleanup();
  expect(
    tableFor({ interactive: false, hand: '2C3C4C' }).hasAttribute(
      'data-watching'
    )
  ).toBe(false);
});
