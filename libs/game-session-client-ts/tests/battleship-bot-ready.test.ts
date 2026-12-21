import { expect, test } from 'bun:test';
import { useGameSessionChoices } from '@libs/game-session-client-ts/use-game-session-choices';
import {
  type GameSessionChoice,
  gameSessionChoiceSchema,
} from '@libs/game-session-shared-ts/game-session-choice';
import {
  type GameSession,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import { createMemo, createRoot, createSignal } from 'solid-js';

const GAME_ID = '2fd7f12e-9c66-437c-a3af-6d7259e5d9c0';
const FLEET =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

function mountBotSetupChoices(sent: GameSessionChoice[]) {
  let current: GameSession | null = null;
  return createRoot((dispose) => {
    const [arranged, setArranged] = createSignal('');
    const draft = createMemo(() => arranged());
    return {
      dispose,
      arrange: () => setArranged(FLEET),
      choices: useGameSessionChoices({
        myId: () => 'alice',
        current: () => current,
        latest: () => current,
        gameId: () => 'private-setup-game',
        privateSetup: {
          has: () => true,
          draft,
          complete: () => draft() === FLEET,
        },
        send: (choice) =>
          new Promise((resolve) => {
            sent.push(choice);
            if (choice.operation === 'create')
              current = {
                ...newGameSession({
                  id: GAME_ID,
                  creator: 'alice',
                  position: 'initial',
                }),
                status: 'active',
                setupReady: ['black'],
              };
            resolve(GAME_ID);
          }),
      }),
    };
  });
}

// regression: battleship-bot-ready-empty-fleet
test('chooseSetup waits for an arranged fleet before sending a setup choice', async () => {
  const reported = {
    operation: 'setup',
    setup: '',
    gameId: GAME_ID,
    revision: 0,
  } satisfies GameSessionChoice;
  expect(gameSessionChoiceSchema.safeParse(reported).success).toBe(false);
  const sent: GameSessionChoice[] = [];
  const { choices, dispose, arrange } = mountBotSetupChoices(sent);
  try {
    await choices.choose({ operation: 'create', mode: 'vs-bot' });
    await choices.chooseSetup();
    expect(sent.map((choice) => choice.operation)).toEqual(['create']);
    arrange();
    await Promise.resolve();
    await choices.chooseSetup();
    expect(sent.find((choice) => choice.operation === 'setup')).toEqual({
      ...reported,
      revision: 0,
      setup: FLEET,
    });
    expect(sent.at(-1)?.operation).toBe('setup');
  } finally {
    dispose();
  }
});
