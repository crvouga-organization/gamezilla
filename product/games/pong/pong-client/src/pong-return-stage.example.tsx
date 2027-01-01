import { present } from '@platform/assert-shared/present';
import { TWO_PLAYER_SIDES } from '@platform/turn-game-shared/game-rules';
import { advanceStoryTime } from '@platform/ui-semantic-client/testing/examples';
import {
  boardArgs,
  createConfirmedSimulationFixture,
  type GameTablePresentation,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { onSettled } from 'solid-js';
import { expect, fireEvent, userEvent, within } from 'storybook/test';
import { cpuRound } from './pong-return.example';

export function PongRetryTable(props: {
  readonly game: GameTablePresentation;
}) {
  const frames = cpuRound();
  const feed = createConfirmedSimulationFixture('white');
  const { position } = present(frames.at(-1), 'completed CPU round');
  onSettled(() => {
    for (const frame of frames) feed.send(frame);
  });
  return (
    <feed.Provider>
      {renderGameTable(
        { gameId: 'pong', presentation: props.game },
        TWO_PLAYER_SIDES,
        boardArgs(position, { finalPosition: position }),
        {
          parameters: {
            table: {
              turns: false,
              mode: 'vs-bot',
              ending: { winner: 'black', reason: 'score target' },
            },
          },
        }
      )}
    </feed.Provider>
  );
}

export async function playPrivateReturn({
  canvasElement,
}: {
  canvasElement: HTMLElement;
}) {
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(await page.findByTestId('game-show-result'));
  await userEvent.click(await page.findByTestId('game-result-close'));
  const retry = await page.findByRole('button', {
    name: 'Retry your last missed return',
  });
  await userEvent.click(retry);
  const court = await page.findByTestId('pong-retry');
  await expect(court).toHaveFocus();
  const back = page.getByRole('button', { name: 'Back to results' });
  const top = back.getBoundingClientRect().top;
  await fireEvent.keyDown(court, { key: 'ArrowUp' });
  await expect(back.getBoundingClientRect().top).toBe(top);
  advanceStoryTime(canvasElement, 2500);
  await expect(await page.findByText(/Returned!/)).toBeVisible();
  await fireEvent.keyUp(court, { key: 'ArrowUp' });
  await expect(back.getBoundingClientRect().top).toBe(top);
  const boundary = court.getBoundingClientRect();
  await expect(back.getBoundingClientRect().right).toBeLessThanOrEqual(
    Math.ceil(boundary.right)
  );
  await userEvent.click(back);
  await expect(retry).toHaveFocus();
  await expect(page.getByTestId('game-session-board-status')).toHaveTextContent(
    'Final score 0–1'
  );
}
