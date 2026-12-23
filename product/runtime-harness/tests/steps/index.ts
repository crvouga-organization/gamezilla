import '@product/runtime-harness/game-journey.steps';
import '@product/runtime-harness/pong-journey.steps';
import '@product/runtime-harness/quoridor-journey.steps';
import '@product/account-privacy-harness/privacy.steps';

import '@product/app-harness/platform';
import '@product/friends-harness/friends.steps';
import '@product/profile-harness/profile.steps';
import '@product/runtime-harness/journeys.steps';

import { useHarnessWorld } from '@product/app-harness/spec-world';
import { APP_SYSTEM } from '@product/runtime-harness/app-composition';
import { harnessJourneyHost } from '@product/runtime-harness/journey-harness-host';
import { observeSolidDiagnostics } from '@platform/bun-test-solid-client/diagnostics';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

useHarnessWorld({
  system: APP_SYSTEM,
  observe: observeSolidDiagnostics,
  extend: (w) => ({ journey: harnessJourneyHost(w) }),
});
