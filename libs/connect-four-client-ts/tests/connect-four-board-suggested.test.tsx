import { expect, test } from 'bun:test';
import { decodeConnectFour } from '@libs/connect-four-shared-ts/connect-four';
import { FourInLine } from '@pkgs/game-board-ui-client-ts/four-in-line';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { createSignal } from 'solid-js';
import { ConnectFourBoard } from '../src/connect-four-board';
import { renderOnDevice, settled } from './render';

test('non-interactive FourInLine and DiscDropBoard highlight the suggested column', async () => {
  const [suggested, setSuggested] = createSignal<string | null>('3');
  const game = decodeConnectFour('c4:1:');
  const view = renderOnDevice({}, () => (
    <TaskContext viewport={{ width: 390, height: 844 }}>
      <FourInLine
        game={game}
        revision="c4:1:"
        latest={undefined}
        control={{ kind: 'observe' }}
        preferences={{ lastDisc: true, followDrops: false }}
        suggested={suggested()}
        testId="disc-readonly"
      />
    </TaskContext>
  ));
  await settled();
  const root = view.getByTestId('disc-readonly');
  expect(root.getAttribute('data-preview-cell')).toBe('3');
  expect(
    view.getByTestId('disc-readonly-column-4').getAttribute('data-previewed')
  ).toBe('true');
  expect(
    view.getByTestId('disc-readonly-column-3').getAttribute('data-previewed')
  ).toBe('false');
  const landing = view.getByTestId('disc-readonly-cell-3');
  expect(landing.getAttribute('data-preview')).toBe('true');
  expect(landing.getAttribute('data-preview-disc')).toBe('1');
  view
    .getByTestId('disc-readonly-column-2')
    .dispatchEvent(new Event('pointermove', { bubbles: true }));
  await settled();
  expect(root.getAttribute('data-preview-cell')).toBe('3');
  setSuggested(null);
  await settled();
  expect(root.getAttribute('data-preview-cell')).toBe('-1');
  expect(
    view.getByTestId('disc-readonly-column-4').getAttribute('data-previewed')
  ).toBe('false');
  view.unmount();
});

test('non-interactive ConnectFourBoard highlights suggested post-game move', async () => {
  const view = renderOnDevice({}, () => (
    <TaskContext viewport={{ width: 390, height: 844 }}>
      <ConnectFourBoard
        position="c4:1:00102"
        interactive={false}
        suggested="3"
        testId="review-c4"
        onDrop={() => undefined}
      />
    </TaskContext>
  ));
  await settled();
  expect(
    view.getByTestId('review-c4-column-4').getAttribute('data-previewed')
  ).toBe('true');
  expect(
    view.getByTestId('review-c4-cell-3').getAttribute('data-preview-disc')
  ).toBe('2');
  view.unmount();
});
