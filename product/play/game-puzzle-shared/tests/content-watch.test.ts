import { expect, test } from 'bun:test';
import {
  ClearContentAttempt,
  CONTENT_TRAILS,
  ContentAttemptCleared,
  ContentAttemptPublished,
  ContentWatchAttr,
  PublishContentAttempt,
  type WatchedContentAttempt,
} from '@product/game-puzzle-shared/content-trail-selection';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { Increment } from '@product/spaces-shared/counter';
import type { GameCommandContext } from '@product/spaces-shared/game';
import { SelectGame, ShowGameScreen } from '@product/spaces-shared/games';
import { SpaceEnded } from '@product/spaces-shared/space-log-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { createSpaceRoomAuthorizer } from '@product/spaces-shared/space-room-authorize';
import type { Message } from '@platform/message-shared/message';
import type { RoomState } from '@platform/room-shared/types';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';

const SAMPLE_ATTEMPT: WatchedContentAttempt = {
  game: 'pack-game',
  attemptId: 'attempt-1',
  sourceId: 'rev-1',
  packRevisionId: 'pack-1',
  positionId: 'pos-1',
  definition: '#####\n#@$.#\n#####',
  state:
    '{"worker":{"x":1,"y":1},"crates":[{"x":2,"y":1}],"moves":0,"pushes":0}',
  title: 'First push',
  difficulty: 'Easy',
  description: 'Walk up to the crate and push it onto the goal.',
  complete: false,
  packComplete: false,
  playtest: false,
  hintsUsed: 0,
  pack: { title: 'Warehouse basics', position: 1, total: 4 },
};

const module = CONTENT_TRAILS.bind(createTurnGames([]));
const commands = module.commandRouters[1];
const events = module.eventRouters[1];

function unhandled(): never {
  throw new Error('unhandled message');
}

function run(
  state: RoomState,
  identity: string,
  command: Message
): { readonly state: RoomState; readonly events: readonly Message[] } {
  const ctx: GameCommandContext = {
    identity,
    ts: 0,
    commandId: 'cmd',
    random: () => 0,
    authority: true,
  };
  const result = commands?.router.dispatch(state, ctx, command, unhandled);
  if (result === undefined || !result.ok) throw new Error('refused');
  let next = state;
  for (const event of result.events)
    next = events?.router.dispatch(next, undefined, event, unhandled) ?? next;
  return { state: next, events: result.events };
}

test('host publishes, updates, deduplicates, and clears the watched attempt', () => {
  const published = run(
    {},
    'host',
    PublishContentAttempt({ attempt: SAMPLE_ATTEMPT })
  );
  expect(published.events).toHaveLength(1);
  expect(ContentWatchAttr.active.from(published.state)).toEqual(SAMPLE_ATTEMPT);

  const same = run(
    published.state,
    'host',
    PublishContentAttempt({ attempt: SAMPLE_ATTEMPT })
  );
  expect(same.events).toEqual([]);

  const moved: WatchedContentAttempt = {
    ...SAMPLE_ATTEMPT,
    positionId: 'pos-2',
    state:
      '{"worker":{"x":2,"y":1},"crates":[{"x":3,"y":1}],"moves":1,"pushes":1}',
    complete: true,
  };
  const updated = run(
    published.state,
    'host',
    PublishContentAttempt({ attempt: moved })
  );
  expect(ContentWatchAttr.active.from(updated.state)).toEqual(moved);

  const wrongGameClear = run(
    updated.state,
    'host',
    ClearContentAttempt({ game: 'other-pack-game' })
  );
  expect(wrongGameClear.events).toEqual([]);
  expect(ContentWatchAttr.active.from(wrongGameClear.state)).toEqual(moved);

  const cleared = run(
    updated.state,
    'host',
    ClearContentAttempt({ game: 'pack-game' })
  );
  expect(cleared.events).toHaveLength(1);
  expect(ContentWatchAttr.active.from(cleared.state)).toBeNull();
});

test('deduplicates and diffs watched attempts by value across board, outcome, and pack fields', () => {
  const initial = run(
    {},
    'host',
    PublishContentAttempt({ attempt: SAMPLE_ATTEMPT })
  );
  const clone: WatchedContentAttempt = {
    ...SAMPLE_ATTEMPT,
    pack: SAMPLE_ATTEMPT.pack ? { ...SAMPLE_ATTEMPT.pack } : null,
  };
  expect(
    run(initial.state, 'host', PublishContentAttempt({ attempt: clone })).events
  ).toEqual([]);

  const boardChange: WatchedContentAttempt = {
    ...clone,
    state:
      '{"worker":{"x":1,"y":1},"crates":[{"x":2,"y":1}],"moves":1,"pushes":0}',
  };
  const afterBoard = run(
    initial.state,
    'host',
    PublishContentAttempt({ attempt: boardChange })
  );
  expect(afterBoard.events).toHaveLength(1);

  const packPositionChange: WatchedContentAttempt = {
    ...boardChange,
    pack: { title: 'Warehouse basics', position: 2, total: 4 },
  };
  const afterPackPosition = run(
    afterBoard.state,
    'host',
    PublishContentAttempt({ attempt: packPositionChange })
  );
  expect(afterPackPosition.events).toHaveLength(1);

  const standalone: WatchedContentAttempt = {
    ...packPositionChange,
    pack: null,
  };
  const afterStandalone = run(
    afterPackPosition.state,
    'host',
    PublishContentAttempt({ attempt: standalone })
  );
  expect(afterStandalone.events).toHaveLength(1);
  expect(
    run(
      afterStandalone.state,
      'host',
      PublishContentAttempt({ attempt: { ...standalone } })
    ).events
  ).toEqual([]);
});

test('only the host is authorized to publish or clear a watched attempt', async () => {
  const publish = PublishContentAttempt({ attempt: SAMPLE_ATTEMPT });
  const clear = ClearContentAttempt({ game: 'pack-game' });
  expect(ContentWatchAttr.permissionForCommand(publish)?.key).toBe(
    PERMISSION.spacesLeadPuzzle
  );
  expect(ContentWatchAttr.permissionForCommand(clear)?.key).toBe(
    PERMISSION.spacesLeadPuzzle
  );
  expect(ContentWatchAttr.permissionForCommand(Increment({}))).toBeNull();

  const authorize = createSpaceRoomAuthorizer([
    {
      id: 'pack-game',
      sharedModules: [CONTENT_TRAILS],
      commandRouters: [],
      eventRouters: [],
      recoverEffects: () => [],
    },
  ]);
  const guestGrants = [PERMISSION.spacesParticipate];
  const hostGrants = [
    PERMISSION.spacesParticipate,
    PERMISSION.spacesLeadPuzzle,
  ];
  expect(
    (
      await authorize(
        'guest',
        'space:1',
        { id: 'c1', ts: 0, clientId: 'g1', payload: publish },
        guestGrants
      )
    ).ok
  ).toBe(false);
  expect(
    (
      await authorize(
        'guest',
        'space:1',
        { id: 'c2', ts: 0, clientId: 'g1', payload: clear },
        guestGrants
      )
    ).ok
  ).toBe(false);
  expect(
    (
      await authorize(
        'host',
        'space:1',
        { id: 'c3', ts: 0, clientId: 'h1', payload: publish },
        hostGrants
      )
    ).ok
  ).toBe(true);
});

test('switching games, leaving puzzle screens, or ending the space clears the watched attempt', () => {
  const space = createSpaceModule(
    assertRoomModuleName('space'),
    [
      {
        id: 'pack-game',
        sharedModules: [CONTENT_TRAILS],
        commandRouters: [],
        eventRouters: [],
        recoverEffects: () => [],
      },
      {
        id: 'board-game',
        commandRouters: [],
        eventRouters: [],
        recoverEffects: () => [],
      },
    ],
    { now: () => 0, random: () => 0, authority: false }
  );
  const apply = (state: RoomState, payload: Message): RoomState => {
    const result = space.decide(
      state,
      { id: 'cmd', ts: 0, clientId: 'h1', payload },
      'host'
    );
    if (!result.ok) throw new Error(String(result.error.type));
    return result.events.reduce(
      (current, event) => space.reduce(current, event),
      state
    );
  };

  let state = space.initial();
  state = apply(state, SelectGame({ game: 'pack-game' }));
  state = apply(state, ShowGameScreen({ screen: 'puzzle-packs-home' }));
  state = apply(state, PublishContentAttempt({ attempt: SAMPLE_ATTEMPT }));
  expect(ContentWatchAttr.active.from(state)?.attemptId).toBe('attempt-1');

  state = apply(state, ShowGameScreen({ screen: 'puzzle-build-home' }));
  expect(ContentWatchAttr.active.from(state)?.attemptId).toBe('attempt-1');

  const afterChoices = apply(state, ShowGameScreen({ screen: 'choices' }));
  expect(ContentWatchAttr.active.from(afterChoices)).toBeNull();

  const afterOtherGame = apply(state, SelectGame({ game: 'board-game' }));
  expect(ContentWatchAttr.active.from(afterOtherGame)).toBeNull();

  const ended = module.reactToSpaceEvent?.(
    state,
    {
      identity: 'sys',
      ts: 0,
      commandId: 'end',
      random: () => 0,
      authority: true,
    },
    SpaceEnded({})
  );
  expect(ended?.ok).toBe(true);
  expect(ended?.ok ? ended.events : []).toEqual([ContentAttemptCleared({})]);
});

test('validates watched attempt payloads strictly', () => {
  expect(
    ContentAttemptPublished.is(
      ContentAttemptPublished({ attempt: SAMPLE_ATTEMPT })
    )
  ).toBe(true);
  expect(() =>
    PublishContentAttempt({
      attempt: { ...SAMPLE_ATTEMPT, game: 'Bad Game' },
    })
  ).toThrow();
  expect(() =>
    PublishContentAttempt({
      attempt: { ...SAMPLE_ATTEMPT, attemptId: '' },
    })
  ).toThrow();
  expect(() =>
    PublishContentAttempt({
      attempt: {
        ...SAMPLE_ATTEMPT,
        pack: { title: 'Pack', position: 0, total: 4 },
      },
    })
  ).toThrow();
});
