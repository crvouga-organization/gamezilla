import { expect, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  AVERY,
  JORDAN,
  MORGAN,
  ROBIN,
} from '@product/spaces-client/spaces-story.example';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  fixtureGame,
  TournamentStory,
  tournament,
} from '../src/tournament-story.example';

test('selecting a completed fixture under My games opens one replay without untracked reads', () => {
  const time = createHarnessClock();
  const cup = tournament({ first: 0 });
  const [fourSeats, setFourSeats] = createSignal(false);
  const [selections, setSelections] = createSignal(0);
  const args = {
    entries: [cup],
    games: [
      fixtureGame(cup, 'cup-1', [AVERY.id, JORDAN.id]),
      fixtureGame(cup, 'cup-2', [MORGAN.id, ROBIN.id], { winner: 'draw' }),
    ],
    current: null,
    host: true,
    get fourSeats() {
      return fourSeats();
    },
    me: AVERY.id,
    synced: true,
    pending: false,
    error: '',
    onSend: () => {},
    onSelect: () => setSelections(selections() + 1),
  };
  const warn = spyOn(console, 'warn');
  try {
    const view = renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext collection={{ width: 390, height: 720 }}>
          <TournamentStory args={args} />
        </TaskContext>
      </ClockProvider>
    ));
    try {
      flush();
      fireEvent.click(view.getByTestId('tournament-my-games'));
      flush();
      fireEvent.click(view.getByTestId('tournament-fixture'));
      flush();
      expect(selections()).toBe(1);
      setFourSeats(true);
      flush();
      expect(selections()).toBe(1);
      setFourSeats(false);
      flush();
      fireEvent.click(view.getByTestId('tournament-fixture'));
      flush();
      expect(selections()).toBe(2);
      expect(
        warn.mock.calls
          .flat()
          .map(String)
          .filter((m) => m.includes('STRICT_READ_UNTRACKED'))
      ).toEqual([]);
    } finally {
      view.unmount();
    }
  } finally {
    warn.mockRestore();
  }
});
