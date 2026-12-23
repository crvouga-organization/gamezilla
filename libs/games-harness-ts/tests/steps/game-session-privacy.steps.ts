import { expect } from 'bun:test';
import { readExportedGameSessions } from '@libs/game-session-harness-ts/game-session-export';
import { recordedLine } from '@libs/game-session-harness-ts/played-rules';
import { Given, Then } from '@libs/harness-ts/define';
import type { HarnessWorld } from '@libs/harness-ts/spec-world';
import { recall, remember } from '@libs/harness-ts/spec-world';
import { openSpaceLink } from '@libs/spaces-harness-ts/space-actions';
import { activeSpaceVisible } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { seesNoGameSession, tryToWatch } from './game-session-access.steps';
import { current } from './game-session-set-up-world';
import {
  before,
  rememberGameSession,
  setupGameSession,
  spaceLinkOf,
  turnGameOf,
} from './game-world';

const DELETED_GAME = 'deleted-game-session-id';
const DELETED_LINK = 'deleted-game-session-link';

export async function gameSessionBeforeDeletion(
  w: HarnessWorld,
  actor: string
): Promise<void> {
  await setupGameSession(w, {
    host: actor,
    first: actor,
    second: 'open',
    ready: false,
    active: false,
  });
  await rememberGameSession(w);
  remember(w, DELETED_GAME, (await current(w)).id);
  remember(w, DELETED_LINK, await spaceLinkOf(w));
}

Given("Alice's deleted account had a game session", (w) => {
  expect(recall(w, DELETED_GAME)).toBeString();
  expect(recall(w, DELETED_LINK)).toBeString();
  return Promise.resolve();
});

Then("{actor}'s space has not stopped", async (w, actor: string) => {
  await w.s.apply(openSpaceLink, actor, await spaceLinkOf(w));
  expect(await w.s.read(activeSpaceVisible, actor)).toBe(true);
});
Then(
  "{actor} cannot see the deleted account's game session",
  async (w, actor: string) => {
    await tryToWatch(w, actor, String(recall(w, DELETED_LINK)));
    await seesNoGameSession(w, actor);
  }
);
Then(
  "{actor}'s personal-data export includes the game session's choices, moves and result",
  async (w, actor: string) => {
    const game = before(w).current;
    if (game === null) throw new Error('No game session was remembered');
    const exported = await w.s.read(readExportedGameSessions, actor);
    expect(exported).not.toBeNull();
    expect(
      exported?.some(
        (entry) =>
          entry.id === game.id &&
          entry.white === game.white &&
          entry.black === game.black &&
          entry.minutes === game.minutes &&
          entry.increment === game.increment &&
          entry.outcome === String(w.memo.get('game-session-resigned')) &&
          JSON.stringify(entry.moves) ===
            JSON.stringify(game.moves.map(({ uci, san }) => ({ uci, san })))
      )
    ).toBe(true);
    expect(game.moves.map((move) => move.uci)).toEqual(
      recordedLine(
        turnGameOf(w),
        turnGameOf(w).fixtures.firstSideVictory.slice(0, 1)
      )
    );
  }
);
Then(
  "{actor}'s personal-data export cannot include Alice's game session",
  async (w, actor: string) => {
    expect(await w.s.read(readExportedGameSessions, actor)).toEqual([]);
  }
);
