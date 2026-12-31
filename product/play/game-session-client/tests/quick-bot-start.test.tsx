import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  type BotDifficulty,
  createTurnGames,
} from '@platform/turn-game-shared/game-rules';
import { useQuickBotStart } from '@product/game-session-client/use-quick-bot-start';
import {
  EMPTY_GAME_SESSIONS,
  type GameSession,
} from '@product/game-session-shared/game-session-state';
import { QuickStartContext } from '@product/quick-play-client/quick-start-context';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { createSignal, flush } from 'solid-js';

function findGameByName(seated: readonly string[], fromLesson = false) {
  const { clock, timers } = createHarnessClock();
  const [members, setMembers] = createSignal(seated);
  const [current] = createSignal<GameSession | null>(null);
  const [visible] = createSignal(EMPTY_GAME_SESSIONS);
  const [entry] = createSignal<{
    readonly clock: boolean;
    readonly local: boolean;
    readonly levels: readonly BotDifficulty[];
  }>({ clock: false, local: false, levels: ['easy'] });
  const [choosing] = createSignal(false);
  const [wanted, setWanted] = createSignal(true);
  const starts: (string | undefined)[] = [];

  function Screen() {
    useQuickBotStart(
      {
        myId: () => 'alice',
        members,
        canCreate: () => true,
        connected: () => false,
        quickStart: () => true,
        current,
        otherGame: () => false,
        visible,
        entry,
        startBots: async (level) => {
          starts.push(level);
        },
        chooseSetup: async () => undefined,
        privateSetup: { choosing, random: () => undefined },
      },
      'vs-bot',
      {
        ready: () => true,
        last: () =>
          fromLesson
            ? [{ operation: 'difficulty', side: 'black', difficulty: 'hard' }]
            : undefined,
        remember: () => undefined,
      }
    );
    return null;
  }

  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TurnGamesProvider rules={createTurnGames([])} presentations={[]}>
        <QuickStartContext
          value={{
            wants: wanted,
            easy: () => fromLesson,
            settle: () => setWanted(false),
          }}
        >
          <Screen />
        </QuickStartContext>
      </TurnGamesProvider>
    </ClockProvider>
  ));
  return { view, starts, setMembers, wanted };
}

// regression: quick-start-before-having-a-seat
test('a game found by name starts once its player has a seat in the space', async () => {
  const { view, starts, setMembers, wanted } = findGameByName([]);
  try {
    flush();
    expect(starts).toEqual([]);
    expect(wanted()).toBe(true);
    setMembers(['alice']);
    flush();
    expect(starts).toEqual(['easy']);
  } finally {
    view.unmount();
  }
});

test('a lesson starts easy even with a previous hard game saved', () => {
  const { view, starts } = findGameByName(['alice'], true);
  try {
    flush();
    expect(starts).toEqual(['easy']);
  } finally {
    view.unmount();
  }
});
