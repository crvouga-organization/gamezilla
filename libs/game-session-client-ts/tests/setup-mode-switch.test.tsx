import { afterEach, expect, test } from 'bun:test';
import { GameSetupModeContext } from '@libs/spaces-client-ts/game-setup-mode';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import {
  FrameScenario,
  hostSetup,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

function mountWithModes(done: string[], setup = hostSetup()) {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <GameSetupModeContext
          value={{
            segments: [
              { key: 'duel', label: 'Duel' },
              { key: 'trio', label: 'Trio' },
            ],
            selected: 'duel',
            onSelect: (game) => done.push(game),
          }}
        >
          <FrameScenario
            mode="vs-human"
            session={() =>
              setupProps({
                setup,
                onChoose: async (input) => {
                  done.push(input.operation);
                },
              })
            }
          />
        </GameSetupModeContext>
      </TaskContext>
    </ClockProvider>
  ));
}

test('another mode chosen on an unstarted table puts the table away first', async () => {
  const done: string[] = [];
  mountWithModes(done);
  fireEvent.click(screen.getByRole('radio', { name: 'Trio' }));
  await Promise.resolve();
  await Promise.resolve();
  expect(done).toEqual(['cancel', 'trio']);
});

test('the mode stays put while someone else is at the table', () => {
  mountWithModes(
    [],
    hostSetup({
      seats: [
        setupSeat('white', { kind: 'person', person: 'avery-id' }, 'avery', {
          own: true,
        }),
        setupSeat('black', { kind: 'person', person: 'jordan-id' }, 'jordan'),
      ],
    })
  );
  expect(screen.queryByRole('radio', { name: 'Trio' })).toBeNull();
});
