import './model-examples.steps';
import './model-tour.steps';
import './model-administration.steps';
import './model-boards.steps';
import { harnessJourneyHost } from '@libs/runtime-harness-ts/journey-harness-host';
import './model-tools.steps';
import '@pkgs/bun-test-solid-client-ts/preload';
import { openHarness } from '@libs/harness-ts/open-harness';
import { useHarnessWorld } from '@libs/harness-ts/spec-world';
import { APP_COMPOSITION } from '@libs/runtime-harness-ts/app-composition';

const NOTEBOOK_ACTIONS = [
  saveNotebookQuestion,
  openNotebook,
  editNotebookQuestion,
];
const TOOLS_SYSTEM = defineProductSystem(
  {
    ...APP_COMPOSITION,
    name: 'developer-tools',
    actions: [
      ...(APP_COMPOSITION.actions ?? []),
      ...NOTEBOOK_ACTIONS,
      provideReleaseEvidence,
      runReleaseCheck,
      investigatePeople,
      saveCheckpoint,
      changeInvestigatedApp,
      checkpointOperation,
      provideWorldDevices,
      chooseWorldDevice,
    ],
  },
  {
    secretValues: {
      POPULATION_WORKER_TOKEN:
        'synthetic-population-spec-worker-token-0123456789abcdef',
    },
  }
);
export const openDeveloperHarness = (
  options?: Parameters<typeof openHarness>[1]
) => openHarness(TOOLS_SYSTEM, options);

useHarnessWorld(
  openDeveloperHarness,
  (w) => ({ journey: harnessJourneyHost(w) }),
  (ctx) => ctx.featureUri.startsWith('specs/developer-tools/')
);

import { defineProductSystem } from '@libs/harness-ts/define-product-system';
import './notebook.steps';
import {
  editNotebookQuestion,
  openNotebook,
  saveNotebookQuestion,
} from '@apps/harness-ts/developer-notebook';

import './release-check.steps';
import {
  provideReleaseEvidence,
  runReleaseCheck,
} from '@apps/harness-ts/developer-release';

import './checkpoints.steps';
import {
  changeInvestigatedApp,
  checkpointOperation,
  investigatePeople,
  saveCheckpoint,
} from '@apps/harness-ts/developer-checkpoints';

import './test-world-views.steps';
import {
  chooseWorldDevice,
  provideWorldDevices,
} from '@apps/harness-ts/developer-world-views';
