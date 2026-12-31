import { expect, test } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import type { RoomState } from '@platform/room-shared/types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  CONTENT_TRAILS,
  ContentTrailShown,
  contentTrailOf,
  ShowContentTrail,
} from '@product/game-puzzle-shared/content-trail-selection';
import type { GameCommandContext } from '@product/spaces-shared/game';

const module = CONTENT_TRAILS.bind(createTurnGames([]));
const commands = module.commandRouters[0];
const events = module.eventRouters[0];

const PACK = JSON.stringify({
  section: 'play',
  trail: [
    {
      kind: 'edition',
      revisionId: 'bundled:pack-game:dispatch',
      packRevisionId: null,
    },
  ],
});

function unhandled(): never {
  throw new Error('unhandled message');
}

function show(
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

// regression: space-puzzle-trail-differs-across-devices
test("one person's devices in a space show the same open pack", () => {
  const opened = show(
    {},
    'alice',
    ShowContentTrail({ game: 'pack-game', trail: PACK })
  );
  expect(contentTrailOf(opened.state, 'alice', 'pack-game')).toBe(PACK);
  expect(contentTrailOf(opened.state, 'bob', 'pack-game')).toBeUndefined();
  expect(contentTrailOf(opened.state, 'alice', 'other-game')).toBeUndefined();

  const closed = show(
    opened.state,
    'alice',
    ShowContentTrail({ game: 'pack-game', trail: null })
  );
  expect(contentTrailOf(closed.state, 'alice', 'pack-game')).toBeNull();
});

// regression: puzzle-trail-jumped-back
test('showing the trail already open is recorded and changes nothing', () => {
  const opened = show(
    {},
    'alice',
    ShowContentTrail({ game: 'pack-game', trail: PACK })
  );
  const again = show(
    opened.state,
    'alice',
    ShowContentTrail({ game: 'pack-game', trail: PACK })
  );
  expect(again.events).toEqual(opened.events);
  expect(again.state).toEqual(opened.state);
});

test('trail messages refuse malformed games and oversized trails', () => {
  expect(
    ShowContentTrail.is(ShowContentTrail({ game: 'pack-game', trail: null }))
  ).toBe(true);
  expect(() => ShowContentTrail({ game: 'Not A Game', trail: null })).toThrow();
  expect(() =>
    ShowContentTrail({ game: 'pack-game', trail: 'x'.repeat(4097) })
  ).toThrow();
  expect(() =>
    ContentTrailShown({ identity: '', game: 'pack-game', trail: null })
  ).toThrow();
});
