import './model-examples.steps';
import './model-tour.steps';
import './model-administration.steps';
import './model-boards.steps';
import { harnessJourneyHost } from '@product/runtime-harness/journey-harness-host';
import './model-tools.steps';
import '@platform/bun-test-solid-client/preload';
import { useHarnessWorld } from '@product/app-harness/spec-world';
import { APP_COMPOSITION } from '@product/runtime-harness/app-composition';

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

useHarnessWorld({
  system: TOOLS_SYSTEM,
  extend: (w) => ({ journey: harnessJourneyHost(w) }),
  matches: (ctx) => ctx.featureUri.startsWith('specs/developer-tools/'),
});

import { defineProductSystem } from '@product/app-harness/define-product-system';
import './notebook.steps';
import {
  editNotebookQuestion,
  openNotebook,
  saveNotebookQuestion,
} from '@apps/harness/developer-notebook';

import './release-check.steps';
import {
  provideReleaseEvidence,
  runReleaseCheck,
} from '@apps/harness/developer-release';

import './checkpoints.steps';
import {
  changeInvestigatedApp,
  checkpointOperation,
  investigatePeople,
  saveCheckpoint,
} from '@apps/harness/developer-checkpoints';

import './test-world-views.steps';
import {
  chooseWorldDevice,
  provideWorldDevices,
} from '@apps/harness/developer-world-views';
