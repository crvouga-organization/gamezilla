import '@libs/runtime-harness-ts/game-journey.steps';
import '@libs/runtime-harness-ts/pong-journey.steps';
import '@libs/runtime-harness-ts/quoridor-journey.steps';
import '@libs/account-privacy-harness-ts/privacy.steps';

import '@libs/harness-ts/platform';
import '@libs/friends-harness-ts/friends.steps';
import '@libs/profile-harness-ts/profile.steps';
import '@libs/runtime-harness-ts/journeys.steps';

import { useHarnessWorld } from '@libs/harness-ts/spec-world';
import { APP_SYSTEM } from '@libs/runtime-harness-ts/app-composition';
import { harnessJourneyHost } from '@libs/runtime-harness-ts/journey-harness-host';
import { observeSolidDiagnostics } from '@pkgs/bun-test-solid-client-ts/diagnostics';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

useHarnessWorld({
  system: APP_SYSTEM,
  observe: observeSolidDiagnostics,
  extend: (w) => ({ journey: harnessJourneyHost(w) }),
});
