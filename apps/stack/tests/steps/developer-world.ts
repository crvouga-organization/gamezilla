import './model-examples.steps';
import './model-tour.steps';
import './model-administration.steps';
import './model-boards.steps';
import { harnessJourneyHost } from '@product/app-shell-harness/journey-harness-host';
import './model-tools.steps';
import '@platform/bun-test-solid-client/preload';
import { useHarnessWorld } from '@product/test-world-harness/spec-world';
import { APP_COMPOSITION } from '@product/app-shell-harness/app-composition';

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
  matches: (ctx) => ctx.featureUri.startsWith('product/developer-tools/specs/'),
});

import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import './notebook.steps';
import {
  editNotebookQuestion,
  openNotebook,
  saveNotebookQuestion,
} from '@apps/developer-console/developer-notebook';

import './release-check.steps';
import {
  provideReleaseEvidence,
  runReleaseCheck,
} from '@apps/developer-console/developer-release';

import './checkpoints.steps';
import {
  changeInvestigatedApp,
  checkpointOperation,
  investigatePeople,
  saveCheckpoint,
} from '@apps/developer-console/developer-checkpoints';

import './test-world-views.steps';
import {
  chooseWorldDevice,
  provideWorldDevices,
} from '@apps/developer-console/developer-world-views';
