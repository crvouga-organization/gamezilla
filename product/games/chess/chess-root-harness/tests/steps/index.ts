import '@product/account-privacy-harness/privacy.steps';

import '@product/test-world-harness/platform';
import '@product/test-world-harness/sounds.steps';
import '@product/game-session-harness/puzzle-file.steps';
import '@product/game-matchmaking-harness/matched-game-app.steps';
import '@product/profile-harness/profile.steps';
import '@product/profile-harness/auth.steps';
import '@product/billing-harness/access.steps';
import '@product/friends-harness/friends.steps';
import '@product/friends-harness/spaces.steps';
import '@product/friends-harness/space-offline.steps';
import '@product/friends-harness/space-idle.steps';
import { heldMatchedGame } from '@product/game-matchmaking-harness/matched-game-world';
import { setPhoneOfflineHook } from '@product/test-world-harness/platform';
import { useHarnessWorld } from '@product/test-world-harness/spec-world';
import { CHESS_SPEC_SYSTEM } from '../open-chess-harness';

setPhoneOfflineHook(async (w, actor) => {
  const game = await w.s.read(heldMatchedGame, actor);
  if (game !== null) w.memo.set(`multiplayer:offline-board:${actor}`, game);
});

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

useHarnessWorld({
  system: CHESS_SPEC_SYSTEM,
  extend: (w) => ({
    beforePhoneOffline: (actor: Actor) => rememberOfflineBoard(w, actor),
  }),
});

import type { Actor } from '@product/test-world-harness/parameter-types';

import './multiplayer-game.steps';
import './multiplayer-accessibility.steps';
import { rememberOfflineBoard } from './multiplayer-connection';
