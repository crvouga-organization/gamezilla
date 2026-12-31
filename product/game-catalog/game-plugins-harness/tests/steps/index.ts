import '@product/test-world-harness/platform';
import '@product/test-world-harness/sounds.steps';
import '@product/game-session-harness/puzzle-file.steps';
import '@product/game-matchmaking-harness/matched-game-app.steps';
import '@product/friends-harness/spaces.steps';
import '@product/friends-harness/space-offline.steps';
import '@product/friends-harness/space-idle.steps';
import '@product/friends-harness/space-device-control.steps';
import '@product/friends-harness/space-unreachable.steps';
import '@product/friends-harness/friends.steps';
import '@product/profile-harness/profile.steps';
import '@product/profile-harness/auth.steps';
import '@product/account-privacy-harness/privacy.steps';
import '@product/account-privacy-harness/exports.steps';
import { defineScenarioVariants } from '@platform/gherkin-shared/registry';
import { sharedSpecificationNeeds } from '@product/game-plugins-harness/shared-specifications';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { useHarnessWorld } from '@product/test-world-harness/spec-world';
import {
  CONFORMANCE_SYSTEM,
  conformanceVariants,
  declareRequiredGames,
} from '../conformance-world';
import { puzzleProgressBeforeDeletion } from './deleted-account-progress.steps';
import { gameSessionBeforeDeletion } from './game-session-privacy.steps';
import { deviceOffline, playsMatchedGames } from './matched-game-connection';

defineScenarioVariants((ctx) => conformanceVariants(ctx.featureUri));
declareRequiredGames();

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

useHarnessWorld({
  system: CONFORMANCE_SYSTEM,
  extend: (w) => ({
    beforeAccountDeletion: (actor: Actor) =>
      sharedSpecificationNeeds(w.ctx.featureUri).includes('puzzles')
        ? puzzleProgressBeforeDeletion(w, actor)
        : gameSessionBeforeDeletion(w, actor),
    beforePhoneOffline: async (actor: Actor) => {
      if (playsMatchedGames(w, actor)) await deviceOffline(w, actor);
    },
  }),
});
