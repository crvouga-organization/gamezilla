import { expect, test } from 'bun:test';
import { WordTilesBoard } from '@product/word-tiles-client/word-tiles-board';
import { wordTilesAutomation } from '@product/word-tiles-shared/word-tiles-automation';
import {
  encodePosition,
  newPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import {
  createSolidDomDriver,
  type SolidDomDriver,
} from '@platform/ui-testing-solid-dom-client/solid-dom-driver';
import { IdProvider } from '@platform/uuid-client/solid';

function boardDriver(
  played: string[],
  hand = '11,0,82,98,25,77,69'
): SolidDomDriver {
  const time = createHarnessClock();

  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  return createSolidDomDriver({
    clock: time.clock,
    pump: async () => {
      time.clock.advance(1);
      await Promise.resolve();
    },
    harness: {
      createRoot: () => () => (
        <I18nProvider i18n={i18n}>
          <ClockProvider clock={time.clock} timers={time.timers}>
            <TaskContext>
              <IdProvider createId={() => 'id'} random={() => 0.5}>
                <WordTilesBoard
                  position={encodePosition(
                    newPosition(2, 'enable1.90ef7a729517')
                  )}
                  orientation="white"
                  interactive
                  sound={false}
                  syncKey={0}
                  hand={hand}
                  committed={[]}
                  commitment={null}
                  setup={null}
                  testId="board"
                  onAction={(action) => played.push(action)}
                />
              </IdProvider>
            </TaskContext>
          </ClockProvider>
        </I18nProvider>
      ),
    },
  });
}

// regression: word-tiles-automation-collapsed-tools
test.each(['pass', 'swap:11.0'])(
  'automation performs %s from collapsed tools',
  async (proposal) => {
    const played: string[] = [];
    const driver = boardDriver(
      played,
      proposal === 'pass' ? '53,83,77,18,76,64,92' : undefined
    );
    try {
      await driver.launch();
      expect(await driver.get('board-more').attribute('aria-expanded')).toBe(
        'false'
      );
      await wordTilesAutomation.perform(driver, 'board', proposal);
      expect(played).toEqual([proposal]);
      if (proposal === 'pass') {
        expect(await driver.get('board-more').attribute('aria-expanded')).toBe(
          'false'
        );
        await wordTilesAutomation.perform(driver, 'board', 'pass');
        expect(played).toEqual(['pass', 'pass']);
      } else {
        await driver.get('board-exchange-confirm').expect.visible();
      }
    } finally {
      await driver.close();
    }
  }
);

// regression: word-tiles-automation-collapsed-tools
test.each(['pass', 'swap:11.0'])(
  'automation preserves already expanded tools for %s',
  async (proposal) => {
    const played: string[] = [];
    const driver = boardDriver(
      played,
      proposal === 'pass' ? '53,83,77,18,76,64,92' : undefined
    );
    try {
      await driver.launch();
      await driver.get('board-more').tap();
      expect(await driver.get('board-more').attribute('aria-expanded')).toBe(
        'true'
      );
      await wordTilesAutomation.perform(driver, 'board', proposal);
      expect(played).toEqual([proposal]);
    } finally {
      await driver.close();
    }
  }
);

test.each(['play:g8=11.h8=0.i8=82', 'play:g8=11.h8=98A.i8=82'])(
  'automation preserves placement and blank assignment: %s',
  async (proposal) => {
    const played: string[] = [];
    const driver = boardDriver(played);
    try {
      await driver.launch();
      await wordTilesAutomation.perform(driver, 'board', proposal);
      expect(played).toEqual([proposal]);
    } finally {
      await driver.close();
    }
  }
);
