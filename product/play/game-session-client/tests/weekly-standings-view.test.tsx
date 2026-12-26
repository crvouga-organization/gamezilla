import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { WEEK } from '@product/game-session-client/weekly-standings';
import {
  WeeklyStandings,
  type WeeklyView,
  weeklyParent,
} from '@product/game-session-client/weekly-standings-view';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);
const start = Date.parse('2026-12-14T00:00:00Z');
function game(id: string, position: string, endedAt = start): GameSession {
  return {
    ...newGameSession({ id, creator: 'Ada', position }),
    black: { kind: 'person', person: 'Bo' },
    status: 'completed',
    startedAt: endedAt - 1000,
    endedAt,
    outcome: 'white wins by resignation',
  };
}
function mount(width: number) {
  const time = createHarnessClock({ startMs: start + WEEK - 1 });
  const [view, change] = createSignal<WeeklyView | null>({});
  const opened: string[] = [];
  const sessions = {
    current: game('a', 'Chess'),
    history: [game('old', 'Chess', start - 1), game('b', 'Pong')],
  };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="workspace" viewport={{ width, height: 640 }}>
        <Show when={view()}>
          {(state) => (
            <WeeklyStandings
              sessions={sessions}
              view={state()}
              gameId="Chess"
              gameName="Chess"
              myId="Ada"
              identify={(fen) => fen}
              name={(person) => person}
              title={(fen) => fen}
              choose={change}
              open={(game) => opened.push(game.id)}
            />
          )}
        </Show>
      </TaskContext>
    </ClockProvider>
  ));
  return {
    time,
    opened,
    view,
    back: () => {
      change(weeklyParent(view() ?? {}));
      flush();
    },
  };
}
function click(text: string) {
  fireEvent.click(screen.getByText(text));
  flush();
}
for (const width of [320, 1280])
  test(
    'review scoring games across weeks and filter by game at ' + width,
    () => {
      const { opened, view, back } = mount(width);
      expect(screen.getAllByTestId('weekly-player')[0]?.textContent).toContain(
        '6 points'
      );
      fireEvent.click(screen.getByText('6 points'));
      flush();
      expect(screen.getAllByTestId('weekly-result')).toHaveLength(2);
      click('Pong');
      expect(opened).toEqual(['b']);
      back();
      click('Chess');
      click('3 points');
      expect(screen.getAllByTestId('weekly-result')).toHaveLength(1);
      click('Chess');
      back();
      click('Previous active week');
      click('3 points');
      click('Chess');
      expect(opened).toEqual(['b', 'a', 'old']);
      back();
      click('Newer week');
      click('All games');
      expect(screen.getByText('6 points')).toBeTruthy();
      expect(screen.queryByText('Back to history')).toBeNull();
      back();
      expect(view()).toBeNull();
    }
  );
test('current standings roll over to a new week and retain the previous results', () => {
  const { time } = mount(320);
  time.clock.advance(1);
  flush();
  expect(screen.queryAllByTestId('weekly-player')).toHaveLength(0);
  click('Previous active week');
  expect(screen.getAllByTestId('weekly-player')).toHaveLength(2);
});

test('the current week stays live after filtering and returning from a previous week', () => {
  const { time, back } = mount(320);
  click('Chess');
  click('Previous active week');
  click('Newer week');
  click('3 points');
  expect(screen.getByTestId('weekly-summary').textContent).toContain('1 win');
  back();
  time.clock.advance(1);
  flush();
  expect(screen.queryAllByTestId('weekly-player')).toHaveLength(0);
  click('Previous active week');
  expect(screen.getByText('3 points')).toBeTruthy();
});

test('scoring rules are available on demand and dismiss with Escape', () => {
  mount(320);
  expect(screen.queryByTestId('weekly-rules')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Scoring and rules' }));
  flush();
  expect(screen.getByTestId('weekly-rules').textContent).toContain('Win 3');
  fireEvent.keyDown(document, { key: 'Escape' });
  flush();
  expect(screen.queryByTestId('weekly-rules')).toBeNull();
});
