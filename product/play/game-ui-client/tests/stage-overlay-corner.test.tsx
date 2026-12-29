import { afterEach, expect, spyOn, test } from 'bun:test';
import { settleBeforePaint } from '@platform/ui-client/observe-element-resize';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { GameBoardStage } from '../src/game-board-stage/index';

afterEach(cleanup);

// regression: stage-corner-lays-the-page-out-twice
test("what lies over a board takes the board's corner together with all other measurements", async () => {
  const readings: string[] = [];
  const styleOf = window.getComputedStyle.bind(window);
  const reading = spyOn(window, 'getComputedStyle').mockImplementation(
    (element, pseudo) => {
      if (element.id === 'board') readings.push('corner');
      return styleOf(element, pseudo);
    }
  );
  try {
    const stop = settleBeforePaint(
      window,
      () => {
        readings.push('room');
        return 0;
      },
      { passes: 1 }
    );
    render(() => (
      <GameBoardStage overlay={<p>Ships placed</p>}>
        <div id="board" style={{ 'border-radius': '12px' }} />
      </GameBoardStage>
    ));
    flush();
    expect(readings).toEqual([]);
    await Promise.resolve();
    flush();
    expect(readings).toEqual(['room', 'corner']);
    expect(
      screen
        .getByText('Ships placed')
        .closest<HTMLElement>('[data-component="GameStageOverlay"]')
        ?.style.getPropertyValue('--game-board-corner')
    ).toBe('12px');
    stop();
  } finally {
    reading.mockRestore();
  }
});
