import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { useGameSessionChoices } from '@product/game-session-client/use-game-session-choices';
import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import { configureGameSession } from '@product/game-session-shared/game-session-configuration';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import fc from 'fast-check';
import { createMemo, createRoot } from 'solid-js';

type Answer = (
  choice: GameSessionChoice
) => 'refuse' | 'ignore' | 'untimed' | undefined;

function removeClock(game: GameSession) {
  return configureGameSession(
    game,
    { operation: 'untimed', gameId: game.id, revision: game.revision },
    'alice'
  );
}

function friendChoices(options: {
  readonly current?: GameSession | null;
  readonly sides?: readonly GameSide[];
  readonly answer?: Answer;
  readonly onCreated?: (replace: (game: GameSession) => void) => void;
}) {
  let current: GameSession | null = options.current ?? null;
  let created = 0;
  const sent: GameSessionChoice[] = [];
  const room = {
    replace: (game: GameSession | null) => {
      current = game;
    },
    current: () => current,
  };
  const { choices, dispose } = createRoot((close) => ({
    dispose: close,
    choices: useGameSessionChoices({
      myId: () => 'alice',
      gameId: () => 'counting-race',
      current: () => current,
      latest: () => current,
      privateSetup: {
        has: () => false,
        draft: createMemo(() => ''),
        complete: () => true,
      },
      send: async (choice) => {
        sent.push(choice);
        await Promise.resolve();
        const answer = options.answer?.(choice);
        if (answer === 'refuse') throw new Error('refused');
        if (answer === 'ignore') return null;
        if (choice.operation === 'create') {
          created += 1;
          current = newGameSession({
            id: `table-${created}`,
            creator: 'alice',
            position: 'initial',
            mode: 'vs-human',
            ...(options.sides === undefined ? {} : { sides: options.sides }),
          });
          const id = current.id;
          options.onCreated?.(room.replace);
          return id;
        }
        if (current !== null) {
          current = configureGameSession(current, choice, 'alice');
          if (answer === 'untimed') current = removeClock(current);
        }
        return null;
      },
    }),
  }));
  return { choices, dispose, sent, room };
}

const table = (over: Partial<GameSession> = {}): GameSession => ({
  ...newGameSession({
    id: 'table',
    creator: 'alice',
    position: 'initial',
    mode: 'vs-human',
  }),
  ...over,
});

const operations = (sent: readonly GameSessionChoice[]): string[] =>
  sent.map((choice) => choice.operation);

// regression: play-friend-challenge-needs-five-taps
test('one press on a person opens a table and invites them to its open seat', async () => {
  const rig = friendChoices({});
  try {
    await rig.choices.challenge('bob');
    expect(rig.sent).toEqual([
      {
        operation: 'create',
        mode: 'vs-human',
        game: 'counting-race',
        gameId: null,
        revision: 0,
      },
      {
        operation: 'invite',
        side: 'black',
        person: 'bob',
        gameId: 'table-1',
        revision: 0,
      },
    ]);
    expect(rig.room.current()?.black).toEqual({
      kind: 'invitation',
      person: 'bob',
    });
  } finally {
    rig.dispose();
  }
});

test('a double press invites one person to one table', async () => {
  const rig = friendChoices({});
  try {
    await Promise.all([
      rig.choices.challenge('bob'),
      rig.choices.challenge('carol'),
    ]);
    expect(operations(rig.sent)).toEqual(['create', 'invite']);
    expect(rig.room.current()?.black.person).toBe('bob');
    await rig.choices.challenge('carol');
    expect(operations(rig.sent)).toEqual(['create', 'invite']);
  } finally {
    rig.dispose();
  }
});

test('a game for several invites the person to its first open seat', async () => {
  const rig = friendChoices({ sides: ['white', 'black', 'red', 'blue'] });
  try {
    await rig.choices.challenge('bob');
    expect(rig.sent[1]).toMatchObject({ operation: 'invite', side: 'black' });
    expect(rig.room.current()?.red.kind).toBe('open');
  } finally {
    rig.dispose();
  }
});

test('a refused invitation is reported and leaves the table open', async () => {
  const rig = friendChoices({
    answer: (choice) => (choice.operation === 'invite' ? 'refuse' : undefined),
  });
  try {
    await expect(rig.choices.challenge('bob')).rejects.toThrow('refused');
    expect(rig.room.current()?.status).toBe('configuring');
    expect(rig.room.current()?.black.kind).toBe('open');
  } finally {
    rig.dispose();
  }
});

test('a refused table is reported, and the next press opens one', async () => {
  let refusals = 1;
  const rig = friendChoices({
    answer: (choice) => {
      if (choice.operation !== 'create' || refusals === 0) return undefined;
      refusals -= 1;
      return 'refuse';
    },
  });
  try {
    await expect(rig.choices.challenge('bob')).rejects.toThrow('refused');
    expect(rig.room.current()).toBeNull();
    await rig.choices.challenge('bob');
    expect(operations(rig.sent)).toEqual(['create', 'create', 'invite']);
  } finally {
    rig.dispose();
  }
});

test('a table another choice opened first is never invited to in its place', async () => {
  const other = table({ id: 'someone-elses' });
  const rig = friendChoices({ onCreated: (replace) => replace(other) });
  try {
    await rig.choices.challenge('bob');
    expect(operations(rig.sent)).toEqual(['create']);
    expect(rig.room.current()).toEqual(other);
  } finally {
    rig.dispose();
  }
});

test('a table being set up or a game under way is never replaced', async () => {
  for (const status of ['configuring', 'active'] as const) {
    const rig = friendChoices({ current: table({ status }) });
    try {
      await rig.choices.challenge('bob');
      expect(rig.sent).toEqual([]);
    } finally {
      rig.dispose();
    }
  }
});

test('a new table follows a finished game', async () => {
  const rig = friendChoices({ current: table({ status: 'completed' }) });
  try {
    await rig.choices.challenge('bob');
    expect(operations(rig.sent)).toEqual(['create', 'invite']);
  } finally {
    rig.dispose();
  }
});

test('leaving the screen stops a challenge that has not finished', async () => {
  const rig = friendChoices({});
  const challenging = rig.choices.challenge('bob');
  rig.dispose();
  await challenging;
  expect(operations(rig.sent)).toEqual(['create']);
});

type Refusal = 'none' | 'create' | 'invite';

test('a challenge only ever invites its person to the table its own create opened', async () => {
  await assertProperty(
    'challenges open at most one table and invite only to it',
    fc.asyncProperty(
      fc.array(fc.constantFrom('bob', 'carol', 'dave'), {
        minLength: 1,
        maxLength: 4,
      }),
      fc.constantFrom<Refusal>('none', 'create', 'invite'),
      fc.boolean(),
      fc.constantFrom<readonly GameSide[]>(
        ['white', 'black'],
        ['white', 'black', 'red'],
        ['white', 'black', 'red', 'blue']
      ),
      async (people, refusal, replaced, sides) => {
        const other = table({ id: 'someone-elses' });
        const rig = friendChoices({
          sides,
          answer: (choice) =>
            choice.operation === refusal ? 'refuse' : undefined,
          ...(replaced
            ? {
                onCreated: (replace: (game: GameSession) => void) =>
                  replace(other),
              }
            : {}),
        });
        try {
          await Promise.allSettled(
            people.map((person) => rig.choices.challenge(person))
          );
          const creates = rig.sent.filter(
            (choice) => choice.operation === 'create'
          );
          const invites = rig.sent.filter(
            (choice) => choice.operation === 'invite'
          );
          expect(creates).toHaveLength(1);
          expect(rig.sent.length).toBe(creates.length + invites.length);
          const invited = refusal !== 'create' && !replaced;
          expect(invites).toHaveLength(invited ? 1 : 0);
          for (const invite of invites)
            expect(invite).toEqual({
              operation: 'invite',
              side: 'black',
              person: present(people[0], 'challenged person'),
              gameId: 'table-1',
              revision: 0,
            });
        } finally {
          rig.dispose();
        }
      }
    )
  );
});

test('local play applies the selected clock and fills the other seat before starting', async () => {
  const { choices, sent, dispose } = friendChoices({});
  try {
    await choices.challenge(undefined, {
      minutes: 3,
      increment: 2,
      local: true,
    });
    expect(operations(sent)).toEqual([
      'create',
      'clock',
      'local',
      'ready',
      'start',
    ]);
    expect(sent[1]).toMatchObject({ minutes: 3, increment: 2 });
    expect(sent[2]).toMatchObject({ side: 'black' });
  } finally {
    dispose();
  }
});
test('a rejected clock cannot continue into an invitation', async () => {
  const { choices, sent, dispose } = friendChoices({
    answer: (choice) => (choice.operation === 'clock' ? 'refuse' : undefined),
  });
  try {
    await expect(
      choices.challenge('bob', { minutes: 5, increment: 0, local: false })
    ).rejects.toThrow('refused');
    expect(operations(sent)).toEqual(['create', 'clock']);
  } finally {
    dispose();
  }
});

test('a direct invitation uses the updated clock revision', async () => {
  const rig = friendChoices({});
  try {
    await rig.choices.challenge('bob', {
      local: false,
      minutes: 7,
      increment: 11,
    });
    expect(operations(rig.sent)).toEqual(['create', 'clock', 'invite']);
    expect(rig.sent[2]).toMatchObject({ gameId: 'table-1', revision: 1 });
    expect(rig.room.current()).toMatchObject({
      minutes: 7,
      increment: 11,
      black: { kind: 'invitation', person: 'bob' },
    });
  } finally {
    rig.dispose();
  }
});

test('a clock missing from the confirmed table cannot lead to an invite or start', async () => {
  for (const local of [true, false]) {
    const rig = friendChoices({
      answer: (choice) => (choice.operation === 'clock' ? 'ignore' : undefined),
    });
    try {
      await rig.choices.challenge(local ? undefined : 'bob', {
        local,
        minutes: 7,
        increment: 11,
      });
      expect(operations(rig.sent)).toEqual(['create', 'clock']);
      expect(rig.room.current()?.black.kind).toBe('open');
    } finally {
      rig.dispose();
    }
  }
});

test('a clock removed during local setup stops the automatic start', async () => {
  const rig = friendChoices({
    answer: (choice) => (choice.operation === 'ready' ? 'untimed' : undefined),
  });
  try {
    await rig.choices.challenge(undefined, {
      local: true,
      minutes: 7,
      increment: 11,
    });
    expect(operations(rig.sent)).toEqual(['create', 'clock', 'local', 'ready']);
    expect(rig.room.current()?.minutes).toBe(0);
  } finally {
    rig.dispose();
  }
});

test('an unseated host starts only the ready table they opened without sending readiness', async () => {
  const rig = friendChoices({});
  try {
    await rig.choices.challenge(undefined, {
      local: false,
      minutes: 0,
      increment: 0,
    });
    const ready = table({
      id: 'table-1',
      revision: 7,
      white: { kind: 'person', person: 'carol' },
      black: { kind: 'person', person: 'bob' },
      ready: ['white', 'black'],
    });
    rig.room.replace(ready);
    const start = present(rig.choices.startTable(), 'start table');
    await start();
    expect(rig.sent.slice(1)).toEqual([
      { operation: 'start', gameId: ready.id, revision: ready.revision },
    ]);
    rig.room.replace({ ...ready, ready: ['white'] });
    await start();
    rig.room.replace({ ...ready, id: 'replacement' });
    await start();
    expect(rig.choices.startTable()).toBeUndefined();
    expect(operations(rig.sent)).toEqual(['create', 'start']);
    rig.room.replace(null);
    await rig.choices.openTable();
    await start();
    expect(operations(rig.sent)).toEqual(['create', 'start', 'create']);
  } finally {
    rig.dispose();
  }
});

test('the host can confirm readiness and start their open table in one press', async () => {
  const rig = friendChoices({});
  try {
    await rig.choices.openTable();
    rig.room.replace(
      table({
        id: 'table-1',
        black: { kind: 'person', person: 'bob' },
        ready: ['black'],
      })
    );
    const start = present(rig.choices.startTable(), 'start table');
    await start();
    expect(operations(rig.sent)).toEqual(['create', 'ready', 'start']);
    rig.room.replace(table({ id: 'replacement' }));
    await start();
    expect(operations(rig.sent)).toEqual(['create', 'ready', 'start']);
    expect(rig.choices.startTable()).toBeUndefined();
  } finally {
    rig.dispose();
  }
});

test('a lost local seat confirmation stops setup before starting a four-player table', async () => {
  const rig = friendChoices({
    sides: ['white', 'black', 'red', 'blue'],
    answer: (choice) =>
      choice.operation === 'local' && choice.side === 'red'
        ? 'ignore'
        : undefined,
  });
  try {
    await rig.choices.challenge(undefined, {
      local: true,
      minutes: 0,
      increment: 0,
    });
    expect(operations(rig.sent)).toEqual(['create', 'local', 'local']);
    expect(rig.room.current()).toMatchObject({
      status: 'configuring',
      black: { kind: 'local' },
      red: { kind: 'open' },
      blue: { kind: 'open' },
      ready: [],
    });
  } finally {
    rig.dispose();
  }
});

test.each([false, true])(
  'a four-seat challenge preserves both bots and fills the remaining seat (local=%s)',
  async (local) => {
    const rig = friendChoices({ sides: ['white', 'black', 'red', 'blue'] });
    try {
      await rig.choices.challenge(
        local ? undefined : 'bob',
        { local, minutes: 0, increment: 0 },
        [
          { operation: 'difficulty', side: 'black', difficulty: 'hard' },
          { operation: 'difficulty', side: 'blue', difficulty: 'easy' },
        ]
      );
      expect(rig.room.current()).toMatchObject({
        black: { kind: 'bot' },
        blue: { kind: 'bot' },
        difficulty: { black: 'hard', blue: 'easy' },
        red: local ? { kind: 'local' } : { kind: 'invitation', person: 'bob' },
      });
      expect(operations(rig.sent).slice(3)).toEqual(
        local ? ['local', 'ready', 'start'] : ['invite']
      );
    } finally {
      rig.dispose();
    }
  }
);

test('a draft invitation keeps the chosen seat and creates one table on double press', async () => {
  const { choices, dispose, sent, room } = friendChoices({
    sides: ['white', 'black', 'red', 'blue'],
  });
  try {
    const invite = () =>
      choices.challenge('bob', {
        minutes: 3,
        increment: 2,
        local: false,
        inviteSide: 'red',
      });
    await Promise.all([invite(), invite()]);
    expect(sent.map((choice) => choice.operation)).toEqual([
      'create',
      'clock',
      'invite',
    ]);
    expect(room.current()?.red).toMatchObject({
      kind: 'invitation',
      person: 'bob',
    });
    expect(room.current()?.black.kind).toBe('open');
  } finally {
    dispose();
  }
});
