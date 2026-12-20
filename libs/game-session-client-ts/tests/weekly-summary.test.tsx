import { afterEach, expect, test } from 'bun:test';
import {
  standings,
  weeklyResults,
} from '@libs/game-session-client-ts/weekly-standings';
import { WeeklySummary } from '@libs/game-session-client-ts/weekly-summary';
import {
  type GameSession,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const monday = Date.parse('2026-12-14T00:00:00Z');
function game(
  id: string,
  outcome: GameSession['outcome'],
  changes: Partial<GameSession> = {}
): GameSession {
  return {
    ...newGameSession({ id, creator: 'Ada', position: 'race' }),
    black: { kind: 'person', person: id },
    status: 'completed',
    outcome,
    startedAt: monday - 1000,
    endedAt: monday,
    ...changes,
  };
}

function players(onlyRace: boolean) {
  const joint = game('Bo', 'white and red win by score', {
    sides: ['white', 'black', 'red', 'blue'],
    red: { kind: 'person', person: 'Cat' },
    blue: { kind: 'person', person: 'Dan' },
  });
  const sessions = {
    current: game('Eve', 'white wins by resignation', { fen: 'arena' }),
    history: [
      joint,
      game('Eve', 'white wins on time'),
      game('Finn', 'draw'),
      game('Grace', 'black wins by score'),
      game('Hal', 'black wins by score', { endedAt: monday - 1 }),
      { ...joint, id: 'repeat', endedAt: monday + 1, outcome: 'draw' as const },
    ],
  };
  const weeks = weeklyResults(sessions, (fen) =>
    onlyRace && fen !== 'race' ? undefined : fen
  );
  const rows = standings(weeks.get(monday));
  return (person: string) =>
    present(
      rows.find((row) => row.person === person),
      'scoring player'
    );
}

for (const width of [320, 1280])
  test(
    'weekly summary follows the selected player and game filter at ' + width,
    () => {
      const race = players(true);
      const [player, select] = createSignal(players(false)('Ada'));
      renderWithI18n(() => (
        <TaskContext scope="content" viewport={{ width, height: 640 }}>
          <WeeklySummary player={player()} />
        </TaskContext>
      ));
      const text = () => screen.getByTestId('weekly-summary').textContent;
      expect(text()).toBe('2 wins · 1 shared win · 1 draw · 1 loss');
      select(race('Ada'));
      flush();
      expect(text()).toBe('1 win · 1 shared win · 1 draw · 1 loss');
      select(race('Cat'));
      flush();
      expect(text()).toBe('0 wins · 1 shared win · 0 draws · 0 losses');
      select(race('Bo'));
      flush();
      expect(text()).toBe('0 wins · 0 shared wins · 0 draws · 1 loss');
    }
  );
