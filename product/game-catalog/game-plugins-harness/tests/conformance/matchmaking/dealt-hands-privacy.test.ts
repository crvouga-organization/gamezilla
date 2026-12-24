import { expect, test } from 'bun:test';
import {
  joinMultiplayerSpace,
  multiplayerBoardShown,
} from '@product/game-matchmaking-harness/multiplayer-board';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  MATCH_ROOM_MODULE,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { readGameSessionIdentity } from '@product/game-session-harness/game-session-identity';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';
import { deviceRowsOf } from '@product/game-session-harness/private-setup-observation';
import { pollUntil } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import { openConformanceHarness } from '../../conformance-world';
import { present } from '../../present-value';
import { forEveryGame } from '../game-suite';
import { agreed, command, matched } from '../match-authority-world';

const watcher = 'carol';

async function watchedMatchHistory(world: ProductHarness, id: string) {
  const env = await world.harness.client(watcher);
  const actor = present(world.actors.get(watcher), 'watching device');
  const token = await actor.sessionToken();
  const transport = present(
    env.room,
    'room transport'
  )({
    topic: matchRoomTopic(id),
    module: MATCH_ROOM_MODULE,
    identity: await readGameSessionIdentity(world, watcher),
    installId: present(await actor.deviceId(), 'watcher installation'),
    clientId: env.createId(),
    apiUrl: '',
    clock: env.clock,
    timers: env.timers,
    random: env.random,
    getSessionToken: () => token,
  });
  const frames: string[] = [];
  let welcomed = false;
  const unsubscribe = transport.subscribe((raw) => {
    frames.push(JSON.stringify(raw));
    if (parseServerToClientWire(raw)?.kind === ROOM_WIRE_KIND.welcome)
      welcomed = true;
  });
  try {
    await transport.connect();
    transport.sendJson({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.sync,
      fromSeq: 0,
    });
    await pollUntil(
      world,
      async () => {
        await world.harness.drainServerFetch();
        return welcomed ? true : null;
      },
      {
        maxMs: 3000,
        stepMs: 10,
        actor: watcher,
        description: 'watcher receives the matched game history',
      }
    );
    return frames.join('\n');
  } finally {
    unsubscribe();
    transport.destroy();
  }
}

async function checkWatcher(
  s: OpenHarness,
  match: MultiplayerGame,
  secrets: readonly string[]
) {
  const board = await s.until(
    (world) => multiplayerBoardShown(world, watcher),
    {
      pred: (view) =>
        view.gameId === match.id && view.revision === match.revision,
    }
  );
  expect(board.fen).toBe(match.fen);
  expect(board.canMove).toBe(false);
  expect(board.boardTakesMoves).toBe(false);
  const rows = await s.until((world) => deviceRowsOf(world, watcher), {
    pred: (text) => text.includes(match.fen),
  });
  const frames = await s.read(watchedMatchHistory, match.id);
  for (const text of [rows, frames]) {
    expect(text.includes(match.id)).toBe(true);
    expect(text.includes(match.fen)).toBe(true);
    for (const secret of secrets) expect(text.includes(secret)).toBe(false);
    expect(text).not.toMatch(/"bag\\*"\s*:\s*\[/);
  }
}

function undrawnTiles(hidden: string) {
  const value: unknown = JSON.parse(hidden);
  if (
    typeof value !== 'object' ||
    value === null ||
    !('bag' in value) ||
    !Array.isArray(value.bag)
  )
    throw new Error('the known deal has no tile bag');
  return value.bag.slice(-12).join(',');
}

forEveryGame(
  import.meta.path,
  (game) => {
    if (!isTurnHarnessGame(game))
      throw new Error(`${game.label} has no turn fixtures`);
    test('each player receives only their own hand and a watcher receives neither hand nor the bag before or after a play', async () => {
      await using s = await openConformanceHarness();
      const deal = present(game.fixtures.knownDeal, 'known deal');
      const [first, second] = deal.hands ?? [];
      const opening = present(first?.white, 'first hand');
      const other = present(first?.black, 'opponent hand');
      const refilled = present(second?.white, 'refilled hand');
      const secrets = [opening, other, refilled, undrawnTiles(deal.hidden)];
      const { match, people } = await matched(s, game);
      const white = present(people[0], 'people[0]');
      const black = present(people[1], 'people[1]');
      await s.apply(signInWithGoogle, watcher);
      await s.apply(joinMultiplayerSpace, watcher, white);
      await checkWatcher(s, match, secrets);
      expect((await s.read(deviceRowsOf, white)).includes(opening)).toBe(true);
      expect(
        await command(s, white, {
          gameId: match.id,
          revision: 0,
          uci: present(game.fixtures.firstSideVictory[0], 'first move'),
          requestId: 'first-move',
        })
      ).toBe(true);
      const played = await agreed(
        s,
        people,
        (current) => current.revision === 1
      );
      await checkWatcher(s, played, secrets);
      const whiteRows = await s.read(deviceRowsOf, white);
      const blackRows = await s.read(deviceRowsOf, black);
      expect([whiteRows.includes(refilled), whiteRows.includes(other)]).toEqual(
        [true, false]
      );
      expect([blackRows.includes(refilled), blackRows.includes(other)]).toEqual(
        [false, true]
      );
      for (const rows of [whiteRows, blackRows])
        expect(rows.includes('"bag"')).toBe(false);
    }, 240_000);
  },
  ['dealt hands', 'two seats']
);
