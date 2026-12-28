import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { present } from '@platform/assert-shared/present';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { GameBoardStage } from '../src/game-board-stage';

afterEach(cleanup);

const PHONE_WIDTH = 414;

const roomOn = (element: HTMLElement): string =>
  element.style.getPropertyValue('--game-board-room');

async function settlePaintTurns(view: Window): Promise<void> {
  for (let frame = 0; frame < 8; frame++) {
    await new Promise((resolve) => view.requestAnimationFrame(resolve));
    await new Promise((resolve) => view.setTimeout(resolve, 0));
  }
}

function mountPhoneStage(initialHeight: number) {
  const { container } = render(() => (
    <I18nProvider i18n={setupI18n({ locale: 'en', messages: { en: {} } })}>
      <div data-game-fixed="true">
        <div style={{ '--game-stage-room': '1' }}>
          <GameBoardStage players={<span>Players</span>}>
            <span>Board</span>
          </GameBoardStage>
        </div>
      </div>
    </I18nProvider>
  ));
  const part = (selector: string): HTMLElement =>
    present(container.querySelector<HTMLElement>(selector), selector);
  const board = part('[data-game-board-content]');
  const region = present(board.parentElement, 'the region around the board');
  let height = initialHeight;
  const side = () => Number.parseFloat(roomOn(board)) || PHONE_WIDTH;
  Object.defineProperties(region, {
    clientWidth: { get: () => PHONE_WIDTH },
    clientHeight: { get: () => height },
  });
  Object.defineProperties(board, {
    offsetWidth: { get: side },
    offsetHeight: { get: side },
    scrollHeight: { get: side },
  });
  board.getBoundingClientRect = () => new DOMRect(0, 0, side(), side());
  return {
    stage: part('[data-game-board-stage]'),
    region,
    board,
    players: part('[data-game-players]'),
    async resizeTo(next: number): Promise<void> {
      height = next;
      window.dispatchEvent(new (eventConstructor(window))('resize'));
      flush();
      await settlePaintTurns(window);
    },
  };
}

// regression: safari-board-keeps-its-first-room
test('every new room reaches the board and its players directly, without a parent handing it down', async () => {
  const phone = mountPhoneStage(355);
  for (const height of [355, 300, 380]) {
    await phone.resizeTo(height);
    const drawn = Number.parseFloat(roomOn(phone.board));
    expect(drawn).toBeGreaterThan(height - 8);
    expect(drawn).toBeLessThanOrEqual(height);
    expect(roomOn(phone.players)).toBe(roomOn(phone.board));
    expect(roomOn(phone.region)).toBe('');
    expect(roomOn(phone.stage)).toBe('');
  }
  await phone.resizeTo(PHONE_WIDTH + 100);
  expect(phone.board.offsetWidth).toBe(PHONE_WIDTH);
  expect(roomOn(phone.players)).toBe(roomOn(phone.board));
});
