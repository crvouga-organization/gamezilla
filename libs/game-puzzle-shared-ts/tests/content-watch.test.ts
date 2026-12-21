import { describe, expect, test } from 'bun:test';
import { CONTENT_TRAILS } from '@libs/game-puzzle-shared-ts/content-trail-selection';
import {
  ClearContentAttempt,
  ContentAttemptCleared,
  ContentAttemptPublished,
  ContentWatchAttr,
  contentWatchCommandPermission,
  PublishContentAttempt,
  type WatchedContentAttempt,
} from '@libs/game-puzzle-shared-ts/content-watch';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { Increment } from '@libs/spaces-shared-ts/counter';
import type { GameCommandContext } from '@libs/spaces-shared-ts/game';
import { SelectGame, ShowGameScreen } from '@libs/spaces-shared-ts/games';
import { SpaceEnded } from '@libs/spaces-shared-ts/space-log-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import { createSpaceRoomAuthorizer } from '@libs/spaces-shared-ts/space-room-authorize';
import type { Message } from '@pkgs/message-shared-ts/message';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';

const SAMPLE_ATTEMPT: WatchedContentAttempt = {
  game: 'sokoban',
  attemptId: 'attempt-1',
  sourceId: 'rev-1',
  packRevisionId: 'pack-1',
  positionId: 'pos-1',
  definition: '#####\n#@$.#\n#####',
  state: '{"worker":{"x":1,"y":1},"crates":[{"x":2,"y":1}],"moves":0,"pushes":0}',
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

describe('content puzzle spectating room state', () => {
  test('host publishes, updates, deduplicates, and clears the watched attempt', () => {
    const published = run(
      {},
      'host',
      PublishContentAttempt({ attempt: SAMPLE_ATTEMPT })
    );
    expect(published.events).toHaveLength(1);
    expect(ContentWatchAttr.active.from(published.state)).toEqual(
      SAMPLE_ATTEMPT
    );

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
      ClearContentAttempt({ game: 'numberlink' })
    );
    expect(wrongGameClear.events).toEqual([]);
    expect(ContentWatchAttr.active.from(wrongGameClear.state)).toEqual(moved);

    const cleared = run(
      updated.state,
      'host',
      ClearContentAttempt({ game: 'sokoban' })
    );
    expect(cleared.events).toHaveLength(1);
    expect(ContentWatchAttr.active.from(cleared.state)).toBeNull();
  });

  test('only the host is authorized to publish or clear a watched attempt', async () => {
    const publish = PublishContentAttempt({ attempt: SAMPLE_ATTEMPT });
    const clear = ClearContentAttempt({ game: 'sokoban' });
    expect(contentWatchCommandPermission(publish)?.key).toBe(
      PERMISSION.spacesLeadPuzzle
    );
    expect(contentWatchCommandPermission(clear)?.key).toBe(
      PERMISSION.spacesLeadPuzzle
    );
    expect(contentWatchCommandPermission(Increment({}))).toBeNull();

    const authorize = createSpaceRoomAuthorizer([
      {
        id: 'sokoban',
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
          id: 'sokoban',
          sharedModules: [CONTENT_TRAILS],
          commandRouters: [],
          eventRouters: [],
          recoverEffects: () => [],
        },
        {
          id: 'chess',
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
      if (!result.ok) throw new Error(result.error.reason);
      return result.events.reduce(
        (current, event) => space.reduce(current, event),
        state
      );
    };

    let state = space.initial();
    state = apply(state, SelectGame({ game: 'sokoban' }));
    state = apply(state, ShowGameScreen({ screen: 'puzzle-packs-home' }));
    state = apply(state, PublishContentAttempt({ attempt: SAMPLE_ATTEMPT }));
    expect(ContentWatchAttr.active.from(state)?.attemptId).toBe('attempt-1');

    // Staying on a content play/build screen preserves the active attempt.
    state = apply(state, ShowGameScreen({ screen: 'puzzle-build-home' }));
    expect(ContentWatchAttr.active.from(state)?.attemptId).toBe('attempt-1');

    // Leaving to choices clears the watched attempt.
    const afterChoices = apply(state, ShowGameScreen({ screen: 'choices' }));
    expect(ContentWatchAttr.active.from(afterChoices)).toBeNull();

    // Switching games clears the watched attempt.
    const afterOtherGame = apply(state, SelectGame({ game: 'chess' }));
    expect(ContentWatchAttr.active.from(afterOtherGame)).toBeNull();

    // SpaceEnded directly via reaction clears the watched attempt.
    const ended = module.reactToSpaceEvent?.(
      state,
      { identity: 'sys', ts: 0, commandId: 'end', random: () => 0, authority: true },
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
});
